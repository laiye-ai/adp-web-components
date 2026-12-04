"""Exercise image isolation, bounded reads, and cleanup in a real browser."""

import os
import shutil

from playwright.sync_api import expect, sync_playwright

from interactions import TEST_HTML, local_server, page_image, result, source


def checks(page, base):
    unexpected = []
    approved_requests = []
    page.on("request", lambda request: unexpected.append(request.url)
            if "unexpected-test.invalid" in request.url else None)
    page.on("request", lambda request: approved_requests.append(request.url)
            if "/good-image" in request.url else None)
    page.route("**/security-test", lambda route: route.fulfill(body=TEST_HTML, content_type="text/html"))
    page.route("**/fixture.png*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.route("**/good-image*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.route("**/redirect-image*", lambda route: route.fulfill(status=302,
               headers={"Location": "https://unexpected-test.invalid/image"}, body=""))
    page.route("**/svg-image*", lambda route: route.fulfill(
        body='<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        content_type="image/png"))
    page.goto(base + "/security-test")
    page.wait_for_function("Boolean(customElements.get('adp-document-viewer'))")
    page.evaluate("""() => {
      window.__made = []; window.__revoked = [];
      const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = blob => {
        const url = create(blob); window.__made.push(url);
        if (window.__removeOnBlob) queueMicrotask(() => {
          document.querySelector('#viewer').shadowRoot.querySelector('[data-result-id="remove"]')?.remove();
        });
        return url;
      };
      URL.revokeObjectURL = url => { window.__revoked.push(url); return revoke(url); };
      const original = window.fetch.bind(window);
      window.fetch = (input, options = {}) => {
        const path = new URL(input, location.href).pathname;
        if (path === '/oversize-image') {
          return Promise.resolve(new Response(new ReadableStream({
            pull(c) { c.enqueue(new Uint8Array(1024 * 1024)); },
            cancel() { window.__oversizeCancelled = true; }
          }), { status: 200 }));
        }
        if (path === '/pending-image') {
          window.__pending = true;
          return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => {
            window.__aborted = true; reject(new DOMException('aborted', 'AbortError'));
          }, { once: true }));
        }
        if (path === '/pending-folded') {
          window.__foldedPending = (window.__foldedPending || 0) + 1;
          return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => {
            window.__foldedAborted = (window.__foldedAborted || 0) + 1;
            reject(new DOMException('aborted', 'AbortError'));
          }, { once: true }));
        }
        return original(input, options);
      };
    }""")
    data = result("parse")
    remote = "https://adp.example/file/approved"
    data["pages"][0]["imageMap"] = {remote: "/good-image", "https://adp.example/file/forged": "https://unexpected-test.invalid/no"}
    data["pages"][0]["markdown"] = f'完整结果\n\n![全文图片]({remote})\n\n![慢图](/pending-folded)\n\n![无映射](https://unexpected-test.invalid/no-map)'
    data["pages"][0]["blocks"] = [
        {"id": "mapped", "markdown": f"![授权图片]({remote})", "sources": [source(0)]},
        {"id": "raw", "markdown": remote, "sources": [source(1)]},
        {"id": "forged", "markdown": "![禁止](https://adp.example/file/forged)", "sources": [source(2)]},
        {"id": "missing", "kind": "image", "sources": [source(3)]},
        {"id": "redirect", "kind": "image", "image": {"url": "/redirect-image"}, "sources": [source(4)]},
        {"id": "svg", "kind": "image", "image": {"url": "/svg-image"}, "sources": [source(5)]},
        {"id": "oversize", "kind": "image", "image": {"url": "/oversize-image"}, "sources": [source(6)]},
        {"id": "pending", "kind": "image", "image": {"url": "/pending-image"}, "sources": [source(7)]},
    ]
    page.evaluate("data => document.getElementById('viewer').show(data)", data)
    viewer = page.locator("#viewer")
    image = viewer.locator('[data-result-id="mapped"] img')
    expect(image).to_have_js_property("complete", True)
    page.wait_for_function("document.querySelector('#viewer').shadowRoot.querySelector('[data-result-id=mapped] img').naturalWidth > 0")
    page.wait_for_function("window.__made.length === 1 && window.__revoked.includes(window.__made[0])")
    assert len(approved_requests) == 1, approved_requests
    assert page.evaluate("window.__foldedPending || 0") == 0
    viewer.get_by_text("查看本页完整 Markdown").click()
    full = viewer.locator(".full-page")
    expect(full.locator("img")).to_have_count(2)
    page.wait_for_function("document.querySelector('#viewer').shadowRoot.querySelector('.full-page img').naturalWidth > 0")
    page.wait_for_function("window.__made.length === 2 && window.__made.every(url => window.__revoked.includes(url))")
    assert len(approved_requests) == 2, approved_requests
    page.wait_for_function("window.__foldedPending === 1")
    viewer.get_by_text("查看本页完整 Markdown").click()
    page.wait_for_function("window.__foldedAborted === 1")
    expect(viewer.locator('[data-result-id="raw"] a')).to_have_attribute("href", remote)
    expect(viewer.locator('[data-result-id="raw"] img')).to_have_count(0)
    expect(viewer.locator('[data-result-id="forged"] img')).to_have_count(0)
    for name in ("missing", "redirect", "svg", "oversize"):
        expect(viewer.locator(f'[data-result-id="{name}"] .markdown-image-unavailable')).to_be_visible()
    assert page.evaluate("window.__oversizeCancelled === true")
    page.wait_for_function("window.__pending === true")
    viewer.locator('[data-result-id="pending"]').evaluate("node => node.remove()")
    page.wait_for_function("window.__aborted === true")

    # Removing a view between Blob creation and image load must still revoke it.
    page.evaluate("window.__removeOnBlob = true")
    data["pages"][0]["imageMap"] = {}
    data["pages"][0]["markdown"] = ""
    data["pages"][0]["blocks"] = [
        {"id": "remove", "kind": "image", "image": {"url": "/good-image?remove"}, "sources": [source(0)]}
    ]
    page.evaluate("data => document.getElementById('viewer').show(data)", data)
    page.wait_for_function("window.__made.length === 3 && window.__revoked.includes(window.__made[2])")
    assert not unexpected, unexpected
    print("PASS Markdown image mappings, redirects, raster validation, size limits and cleanup")


def main():
    executable = os.environ.get("ADP_TEST_BROWSER") or shutil.which("google-chrome") or shutil.which("chromium")
    if not executable and os.name == "nt":
        executable = "C:/Program Files/Google/Chrome/Application/chrome.exe"
    with local_server() as base, sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=executable, headless=True)
        try:
            checks(browser.new_page(viewport={"width": 1440, "height": 1000}), base)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
