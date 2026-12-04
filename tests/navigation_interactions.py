"""Browser regression for document navigation on both SDK documentation pages."""

import importlib.util
import os
import shutil
import threading
from pathlib import Path
from types import SimpleNamespace

from playwright.sync_api import expect, sync_playwright

from interactions import page_image, result


def main():
    module_path = Path(__file__).resolve().parents[1] / "examples/python-html/server.py"
    spec = importlib.util.spec_from_file_location("adp_navigation_server", module_path)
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
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.route("**/fixture.png*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))

                def active(sidebar_id):
                    links = page.locator('.docs-nav a[aria-current="location"]')
                    expect(links).to_have_count(1)
                    expect(links).to_have_attribute("href", "#" + sidebar_id)

                page.goto(base + "/")
                expect(page.locator('.topnav a[href="#overview"]')).to_have_attribute("aria-current", "page")
                active("overview")
                front_sections = ["overview", "quick-start", "react-example", "vue-example", "components",
                                  "protocol", "playground", "document-demo", "review-demo"]
                for section in front_sections:
                    page.locator('.docs-nav a[href="#' + section + '"]').click()
                    active(section)
                    assert page.evaluate("location.hash") == "#" + section
                    experience = page.locator('.topbar-cta[href="#playground"]')
                    if section in {"playground", "document-demo", "review-demo"}:
                        expect(experience).to_have_attribute("aria-current", "location")
                    else:
                        expect(experience).not_to_have_attribute("aria-current", "location")
                current_color = page.locator('.docs-nav a[aria-current="location"]').evaluate(
                    "node => getComputedStyle(node).backgroundColor")
                other_color = page.locator('.docs-nav a[href="#overview"]').evaluate(
                    "node => getComputedStyle(node).backgroundColor")
                assert current_color != other_color
                page.goto(base + "/#vue-example")
                active("vue-example")
                expect(page.locator('.topbar-cta[href="#playground"]')).not_to_have_attribute("aria-current", "location")

                # Manual scrolling changes highlighting, even when the URL hash is unchanged.
                page.evaluate("window.scrollTo(0, document.querySelector('#react-example').offsetTop + 120)")
                active("react-example")
                assert page.evaluate("location.hash") == "#vue-example"
                page.locator('.docs-nav a[href="#quick-start"]').click()
                page.locator('.docs-nav a[href="#components"]').click()
                active("components")
                page.go_back()
                active("quick-start")
                page.go_forward()
                active("components")

                # Scrolling within a document viewport must not move document-level navigation.
                page.goto(base + "/#document-demo")
                active("document-demo")
                page.evaluate("data => document.getElementById('viewer').show(data)", result())
                viewer = page.locator("adp-document-viewer#viewer").first
                expect(viewer.locator("#paper img")).to_have_count(1)
                before = page.evaluate("window.scrollY")
                viewer.locator("#paper-scroll").evaluate("node => node.scrollTop = 250")
                page.wait_for_timeout(100)
                assert viewer.locator("#paper-scroll").evaluate("node => node.scrollTop") > 0
                assert page.evaluate("window.scrollY") == before
                active("document-demo")
                page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
                active("review-demo")

                page.goto(base + "/backend.html")
                for section in ("python-sdk", "java-sdk", "nodejs-sdk"):
                    page.locator('.topnav a[href="#' + section + '"]').click()
                    active(section)
                    expect(page.locator('.topnav a[aria-current="location"]')).to_have_count(1)
                    expect(page.locator('.topnav a[href="#' + section + '"]')).to_have_attribute("aria-current", "location")
                current_color = page.locator('.topnav a[aria-current="location"]').evaluate(
                    "node => getComputedStyle(node).backgroundColor")
                other_color = page.locator('.topnav a[href="#python-sdk"]').evaluate(
                    "node => getComputedStyle(node).backgroundColor")
                assert current_color != other_color
                page.goto(base + "/backend.html#java-sdk")
                active("java-sdk")
                page.evaluate("window.scrollTo(0, document.querySelector('#python-sdk').offsetTop + 200)")
                active("python-sdk")
                page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
                active("nodejs-sdk")

                page.set_viewport_size({"width": 390, "height": 844})
                page.goto(base + "/backend.html#java-sdk")
                expect(page.locator('.topnav a[href="#java-sdk"]')).to_have_attribute("aria-current", "location")
                page.locator('.topnav a[href="#nodejs-sdk"]').click()
                expect(page.locator('.topnav a[href="#nodejs-sdk"]')).to_have_attribute("aria-current", "location")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                assert not errors, errors
                print("PASS frontend and backend navigation highlighting across clicks, scroll, history and mobile")
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


if __name__ == "__main__":
    main()
