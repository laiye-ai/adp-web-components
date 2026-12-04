"""Exercise the single-endpoint review protocol without contacting ADP."""

import os
import shutil
from copy import deepcopy

from playwright.sync_api import expect, sync_playwright

from interactions import local_server, page_image
from review_interactions import fixture


HTML = '''<!doctype html><meta charset="utf-8">
<adp-collaboration-review id="review" endpoint="/sdk" transport="sdk"></adp-collaboration-review>
<script type="module" src="/collaboration-review.js"></script>'''


def main():
    browser_path = os.environ.get("ADP_TEST_BROWSER") or shutil.which("google-chrome") or shutil.which("chromium")
    if not browser_path and os.name == "nt":
        browser_path = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
    with local_server() as base, sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=browser_path, headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        data = fixture()
        requests = []
        state = {"submit": None, "fail_read": False}
        page.route(base + "/", lambda route: route.fulfill(body=HTML, content_type="text/html"))
        page.route("**/fixture.png", lambda route: route.fulfill(body=page_image(), content_type="image/png"))

        def sdk(route):
            assert route.request.method == "POST"
            body = route.request.post_data_json
            requests.append(deepcopy(body))
            assert body["version"] == 1
            assert body["ref"] == {"kind": "collaboration", "id": "sample-review"}
            if body["action"] == "review.get":
                if state["fail_read"]:
                    route.fulfill(status=502, json={"error": {"message": "temporary"}})
                else:
                    route.fulfill(json=data)
            elif body["action"] == "review.submit":
                state["submit"] = deepcopy(body["result"])
                state["fail_read"] = True
                route.fulfill(json={"code": "success", "data": {"file_status": 4}})
            else:
                raise AssertionError(body["action"])

        page.route("**/sdk", sdk)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base)
        page.evaluate("async () => { await customElements.whenDefined('adp-collaboration-review'); await document.getElementById('review').load('sample-review'); }")
        assert [entry["action"] for entry in requests] == ["review.get"]
        field = page.get_by_role("textbox", name="发票号码 · 值 1")
        field.fill("INV-002")
        expect(page.locator('.marker[data-source-id="source-0"]')).to_have_class("marker selected pulse")
        field.press("Tab")
        page.get_by_role("button", name="通过").click()
        expect(page.get_by_role("status").filter(has_text="暂时无法核对提交结果")).to_be_visible()
        assert state["submit"]["file_task_id"] == "sample-review"
        assert state["submit"]["collaboration_result"][0]["field_values"] == ["INV-002"]
        assert [entry["action"] for entry in requests] == ["review.get", "review.submit", "review.get"]

        data["task"].update(task_state=4, fields=state["submit"]["collaboration_result"],
                            output_result=state["submit"]["collaboration_result"])
        state["fail_read"] = False
        page.get_by_role("button", name="核对提交结果").click()
        expect(page.get_by_role("status").filter(has_text="保存结果已核对")).to_be_visible()
        expect(page.get_by_role("textbox", name="发票号码 · 值 1")).to_have_attribute("readonly", "")
        assert [entry["action"] for entry in requests] == ["review.get", "review.submit", "review.get", "review.get"]
        assert not errors, errors
        print("PASS SDK review load, source linking, one submission and readback retry")
        browser.close()


if __name__ == "__main__":
    main()
