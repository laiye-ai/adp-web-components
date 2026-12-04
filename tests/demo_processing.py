"""Exercise the example's processing overlay without making an ADP request."""

import os
import shutil
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from interactions import FRONTEND, local_server, page_image, result


def main():
    browser_path = os.environ.get("ADP_TEST_BROWSER") or shutil.which("google-chrome") or shutil.which("chromium")
    if not browser_path and os.name == "nt":
        browser_path = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
    with local_server() as base, sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=browser_path, headless=True)
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 1000})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.route("**/demo.js", lambda route: route.fulfill(
                path=str(FRONTEND / "examples/python-html/demo.js"), content_type="text/javascript"))
            page.route("**/demo.css", lambda route: route.fulfill(
                path=str(FRONTEND / "examples/python-html/demo.css"), content_type="text/css"))

            def component_file(route):
                name = urlsplit(route.request.url).path.removeprefix("/adp-web-components/")
                target = (FRONTEND / name).resolve()
                if not target.is_relative_to(FRONTEND.resolve()) or not target.is_file():
                    route.abort()
                    return
                mime = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
                        ".png": "image/png"}.get(target.suffix, "application/octet-stream")
                route.fulfill(path=str(target), content_type=mime)

            page.route("**/adp-web-components/**", component_file)
            page.route("**/fixture.png", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
            page.add_init_script("""(() => {
              const RealReader = window.FileReader;
              window.FileReader = class extends RealReader {
                readAsDataURL(file) { window.releaseReader = () => super.readAsDataURL(file); }
              };
              const realFetch = window.fetch;
              window.processingRequests = 0;
              window.fetch = (input, options) => {
                const path = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href).pathname;
                if (path === '/api/session') return Promise.resolve(new Response(JSON.stringify({configured:true}), {
                  status:200, headers:{'Content-Type':'application/json'}
                }));
                if (path === '/api/apps') return Promise.resolve(new Response(JSON.stringify({
                  apps: [{id:'app-fixture', name:'示例应用'}], parseApps: []
                }), {status:200, headers:{'Content-Type':'application/json'}}));
                if (path === '/api/extract' || path === '/api/parse') {
                  window.processingRequests++;
                  return new Promise((resolve, reject) => {
                    window.releaseProcess = () => resolve(new Response(JSON.stringify({
                      ref:{kind:path.endsWith('parse')?'parse':'extract', id:'fixture'}, result:{}
                    }), {status:200, headers:{'Content-Type':'application/json'}}));
                    window.rejectProcess = () => reject(new Error('模拟处理失败'));
                  });
                }
                if (path === '/adp-sdk') return new Promise(resolve => {
                  window.releaseViewer = () => resolve(new Response(JSON.stringify(window.viewerFixture), {
                    status:200, headers:{'Content-Type':'application/json'}
                  }));
                  window.rejectViewer = () => resolve(new Response(JSON.stringify({error:{message:'模拟查看失败'}}), {
                    status:502, headers:{'Content-Type':'application/json'}
                  }));
                });
                return realFetch(input, options);
              };
            })();""")
            page.goto(base + "/examples/python-html/index.html")
            page.evaluate("data => window.viewerFixture = data", result())
            page.locator("#tab-extract").click()
            page.locator("#extract-app").select_option("app-fixture")
            page.locator("#document-file").set_input_files({"name": "sample.png", "mimeType": "image/png",
                                                              "buffer": page_image()})
            viewer = page.locator("adp-document-viewer#viewer").first
            overlay = viewer.locator("#processing-overlay")
            page.locator("#run").click()
            expect(overlay).to_be_visible()
            expect(overlay).to_contain_text("高速抽取")
            expect(page.locator("#document-file")).to_be_disabled()
            expect(page.locator("#tab-parse")).to_be_disabled()
            expect(page.locator("#extract-app")).to_be_disabled()
            assert page.evaluate("window.processingRequests") == 0
            # Ignore a duplicate submit even when one is dispatched programmatically.
            page.evaluate("document.querySelector('#process-document').dispatchEvent(new Event('submit', {bubbles:true, cancelable:true}))")
            page.evaluate("window.releaseReader()")
            page.wait_for_function("typeof window.releaseProcess === 'function'")
            assert page.evaluate("window.processingRequests") == 1
            expect(overlay).to_be_visible()
            page.evaluate("window.releaseProcess()")
            page.wait_for_function("typeof window.releaseViewer === 'function'")
            expect(overlay).to_be_visible()
            page.evaluate("window.releaseViewer()")
            expect(overlay).to_be_hidden()
            expect(page.locator("#run")).to_be_enabled()
            expect(page.locator("#document-file")).to_be_enabled()
            expect(viewer.get_by_text("字段 0", exact=True)).to_be_visible()

            # A failed processing request closes the overlay and leaves the prior result.
            page.evaluate("window.releaseProcess = window.releaseViewer = window.releaseReader = undefined")
            page.locator("#run").click()
            expect(overlay).to_be_visible()
            expect(viewer.get_by_text("字段 0", exact=True)).to_be_visible()
            page.evaluate("window.releaseReader()")
            page.wait_for_function("typeof window.rejectProcess === 'function' && window.processingRequests === 2")
            page.evaluate("window.rejectProcess()")
            expect(overlay).to_be_hidden()
            expect(page.locator("#job-status")).to_have_text("模拟处理失败")
            expect(viewer.get_by_text("字段 0", exact=True)).to_be_visible()
            expect(page.locator("#run")).to_be_enabled()

            # Parsing uses the same processing lifecycle; a failed viewer
            # request must leave the previous document available to the user.
            page.evaluate("window.releaseProcess = window.releaseViewer = window.releaseReader = undefined")
            page.locator("#tab-parse").click()
            page.locator("#run").click()
            expect(overlay).to_be_visible()
            expect(overlay).to_contain_text("解析")
            expect(page.locator("#parse-mode")).to_be_disabled()
            page.evaluate("window.releaseReader()")
            page.wait_for_function("typeof window.releaseProcess === 'function' && window.processingRequests === 3")
            page.evaluate("window.releaseProcess()")
            page.wait_for_function("typeof window.releaseViewer === 'function'")
            expect(overlay).to_be_visible()
            page.evaluate("window.rejectViewer()")
            expect(overlay).to_be_hidden()
            expect(page.locator("#job-status")).to_have_text("模拟查看失败")
            expect(viewer.get_by_text("字段 0", exact=True)).to_be_visible()
            expect(page.locator("#parse-mode")).to_be_enabled()
            assert not errors, errors
            print("PASS demo processing overlay across file read, request, viewer load, and failure")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
