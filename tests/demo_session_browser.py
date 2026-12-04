"""Check the demo's session UI against its real local session endpoint."""

import importlib.util
import os
import shutil
import threading
from pathlib import Path
from types import SimpleNamespace

from playwright.sync_api import expect, sync_playwright

from interactions import page_image, result
from review_interactions import fixture


def main():
    module_path = Path(__file__).resolve().parents[1] / "examples/python-html/server.py"
    spec = importlib.util.spec_from_file_location("adp_demo_browser_server", module_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    server = module.DemoServer(0, host="127.0.0.1", client_factory=lambda key: SimpleNamespace(_key=key))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}"
    browser_path = os.environ.get("ADP_TEST_BROWSER") or shutil.which("google-chrome") or shutil.which("chromium")
    if not browser_path and os.name == "nt":
        browser_path = "C:/Program Files/Google/Chrome/Application/chrome.exe"
    try:
        with sync_playwright() as runtime:
            browser = runtime.chromium.launch(executable_path=browser_path, headless=True)
            try:
                first = browser.new_context(viewport={"width": 1440, "height": 1000})
                second = browser.new_context()
                for context in (first, second):
                    context.route("**/api/apps", lambda route: route.fulfill(
                        status=200, content_type="application/json", body='{"apps":[],"parseApps":[]}'))
                    context.route("**/fixture.png", lambda route: route.fulfill(
                        body=page_image(), content_type="image/png"))
                page = first.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(base)
                expect(page.locator("#api-key-status")).to_contain_text("请先填写")
                page.locator("#api-key").fill("test-key-one")
                page.locator("#save-api-key").click()
                expect(page.locator("#api-key-status")).to_contain_text("已设置")
                expect(page.locator("#api-key")).to_have_value("")
                assert page.request.get(base + "/api/session").json() == {"configured": True}
                other = second.new_page()
                other.goto(base)
                expect(other.locator("#api-key-status")).to_contain_text("请先填写")
                assert other.request.get(base + "/api/session").json() == {"configured": False}

                # Switching keys clears both document and review data from the page.
                page.evaluate("data => document.getElementById('viewer').show(data)", result())
                page.evaluate("data => document.getElementById('review').show(data)", fixture())
                expect(page.locator("adp-document-viewer#viewer").first.locator('[data-result-id="value-0"]')).to_be_visible()
                expect(page.locator("#review #workspace")).to_be_visible()
                # A previous session's slower application request must not repaint the new session.
                page.evaluate("""() => {
                  const original = window.fetch;
                  let hold = true;
                  window.fetch = (input, options) => {
                    if (hold && input === '/api/apps') {
                      hold = false;
                      return new Promise(resolve => window.releaseOldApps = () => resolve(new Response(
                        JSON.stringify({apps:[{id:'old-app',name:'old-session-app'}],parseApps:[]}),
                        {status:200,headers:{'Content-Type':'application/json'}})));
                    }
                    return original(input, options);
                  };
                }""")
                expect(page.locator("#refresh")).to_be_enabled()
                page.locator("#refresh").click()
                page.wait_for_function("typeof window.releaseOldApps === 'function'")
                page.locator("#api-key").fill("test-key-two")
                page.locator("#save-api-key").click()
                expect(page.locator("#api-key-status")).to_contain_text("已设置")
                page.evaluate("window.releaseOldApps()")
                expect(page.locator("#app-status")).to_contain_text("会话已切换")
                expect(page.get_by_text("old-session-app")).to_have_count(0)
                expect(page.locator("adp-document-viewer#viewer").first.locator('[data-result-id="value-0"]')).to_have_count(0)
                expect(page.locator("#review #workspace")).to_be_hidden()
                page.reload()
                expect(page.locator("#api-key-status")).to_contain_text("已设置")
                page.locator("#clear-api-key").click()
                expect(page.locator("#api-key-status")).to_contain_text("已清除")
                assert page.request.get(base + "/api/session").json() == {"configured": False}
                assert not errors, errors
                print("PASS session input, isolation, switching, page reset, reload and clear")
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


if __name__ == "__main__":
    main()
