"""Exercise document viewer pane resizing and retained selection with Playwright."""

import os
import shutil

from playwright.sync_api import expect, sync_playwright

from interactions import TEST_HTML, local_server, page_image, ready_page, result


def run(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("**/splitter-test", lambda route: route.fulfill(body=TEST_HTML, content_type="text/html"))
    page.route("**/fixture.png*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.goto(page.base + "/splitter-test")
    page.wait_for_function("Boolean(customElements.get('adp-document-viewer'))")
    viewer = page.locator("adp-document-viewer")
    splitter = viewer.get_by_role("separator", name="调整原文与结果栏宽度")
    source = viewer.locator(".paper-panel")
    results = viewer.locator(".result-panel")
    expect(splitter).to_be_visible()
    original = source.bounding_box()["width"]
    splitter.press("ArrowRight")
    assert source.bounding_box()["width"] > original

    page.evaluate("data => document.getElementById('viewer').show(data)", result())
    ready_page(viewer, 1, "img")
    page.evaluate("window.scrollTo(0, 280)")
    before = source.bounding_box()["width"]
    bar = splitter.bounding_box()
    x, y = bar["x"] + bar["width"] / 2, bar["y"] + bar["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 90, y, steps=5)
    page.mouse.up()
    assert source.bounding_box()["width"] < before - 40
    assert results.bounding_box()["width"] > 0

    # Touch drag uses the same pointer interactions as mouse drag.
    bar = splitter.bounding_box()
    x, y = bar["x"] + bar["width"] / 2, bar["y"] + bar["height"] / 2
    before_touch = source.bounding_box()["width"]
    cdp = page.context.new_cdp_session(page)
    cdp.send("Emulation.setTouchEmulationEnabled", {"enabled": True})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x + 60, "y": y}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    cdp.send("Emulation.setTouchEmulationEnabled", {"enabled": False})
    assert source.bounding_box()["width"] > before_touch + 30

    # Extreme movements are clamped: neither pane should disappear or overflow.
    bar = splitter.bounding_box()
    x, y = bar["x"] + bar["width"] / 2, bar["y"] + bar["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(0, y, steps=5)
    page.mouse.up()
    assert source.bounding_box()["width"] >= 100
    assert results.bounding_box()["width"] >= 100
    splitter.press("End")
    assert source.bounding_box()["width"] >= 100
    assert results.bounding_box()["width"] >= 100
    assert viewer.evaluate("node => node.shadowRoot.querySelector('.layout').scrollWidth <= node.clientWidth + 1")

    # A resized host must re-clamp the panes, even if the browser is still wide.
    viewer.evaluate("node => node.style.width = '500px'")
    page.wait_for_function("""() => {
      const root = document.getElementById('viewer').shadowRoot;
      const a = root.querySelector('.paper-panel').offsetWidth;
      const b = root.querySelector('.result-panel').offsetWidth;
      return a > 190 && b > 190;
    }""")
    assert viewer.evaluate("node => node.shadowRoot.querySelector('.layout').scrollWidth <= node.clientWidth + 1")
    viewer.evaluate("node => node.style.removeProperty('width')")

    # Field-to-source selection still works at the newly selected width.
    viewer.locator('[data-result-id="value-0"]').click()
    expect(viewer.locator('.marker.selected[data-source-id="source-0"]')).to_have_count(1)

    viewer.evaluate("node => node.setAttribute('source-only', '')")
    expect(splitter).to_be_hidden()
    expect(results).to_be_hidden()
    viewer.evaluate("node => node.removeAttribute('source-only')")
    expect(splitter).to_be_visible()

    # At the existing narrow-screen breakpoint, panes stack and the splitter is hidden.
    page.set_viewport_size({"width": 650, "height": 1000})
    expect(splitter).to_be_hidden()
    expect(source).to_be_visible()
    expect(results).to_be_visible()
    assert source.bounding_box()["y"] < results.bounding_box()["y"]
    page.set_viewport_size({"width": 1440, "height": 1000})
    expect(splitter).to_be_visible()
    assert not errors, errors
    print("PASS viewer pane keyboard, mouse, touch, limits, source selection and responsive layouts")


def main():
    browser_path = os.environ.get("ADP_TEST_BROWSER") or shutil.which("google-chrome") or shutil.which("chromium")
    if not browser_path and os.name == "nt":
        browser_path = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
    with local_server() as base, sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=browser_path, headless=True)
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 1000})
            page.base = base
            run(page)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
