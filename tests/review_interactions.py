"""Exercise review editing, preview linking, export and safe submission in a local browser."""

import json
import io
import os
import shutil
from copy import deepcopy

from openpyxl import load_workbook
from PIL import Image
from playwright.sync_api import expect, sync_playwright

from interactions import MARKDOWN_FIXTURE, assert_safe_markdown, local_server, page_image, source


HTML = """<!doctype html><meta charset="utf-8">
<adp-collaboration-review id="review" endpoint="/review-api"></adp-collaboration-review>
<script type="module" src="/collaboration-review.js"></script>"""


def scalar(name, value, state=0):
    return {
        "field_key": name, "field_name": name, "field_type": "string", "field_verify_state": state,
        "field_values": [{"field_value": value, "references": []}],
    }


def fixture():
    number = scalar("发票号码", "INV-001", 2)
    supplier = scalar("供应商", "原供应商")
    cell = scalar("商品", "橡皮")
    line_items = {
        "field_key": "商品清单", "field_name": "商品清单", "field_type": "table",
        "table_values": [[cell]], "columns": [cell],
    }
    empty_table = {
        "field_key": "优惠明细", "field_name": "优惠明细", "field_type": "table",
        "table_values": [], "columns": [scalar("优惠", "")],
    }
    fields = [number, supplier, line_items, empty_table]
    viewer_fields = [
        {"id": "invoice", "name": number["field_name"], "rows": [],
         "values": [{"id": "number-value", "text": "INV-001", "sources": [source(0)]}]},
        {"id": "supplier", "name": supplier["field_name"], "rows": [],
         "values": [{"id": "supplier-value", "text": "原供应商", "sources": [source(1)]}]},
        {"id": "items", "name": line_items["field_name"], "values": [], "rows": [
            {"id": "item-row", "cells": [{"id": "item-cell", "name": "商品", "rows": [], "values": [
                {"id": "item-value", "text": "橡皮", "sources": [source(2)]},
            ]}]},
        ]},
    ]
    return {
        "task": {
            "id": "sample-review", "task_state": 2, "file_name": "发票.png",
            "fields": fields, "collaboration_result": fields, "extraction_result": fields,
        },
        "viewer": {
            "schemaVersion": 1, "kind": "extract",
            "preview": {"url": "/fixture.png", "mime": "image/png", "name": "发票.png"},
            "pages": [{"page": 1, "width": 800, "height": 1200, "markdown": "", "blocks": []}],
            "fields": viewer_fields,
        },
    }


def placeholder_checks(page, base):
    page.route(base + "/", lambda route: route.fulfill(body=HTML, content_type="text/html"))
    page.route("**/fixture.png", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.goto(base)
    page.evaluate("() => customElements.whenDefined('adp-collaboration-review')")
    placeholder = page.locator("#placeholder")
    expect(placeholder).to_be_visible()
    expect(page.locator("#placeholder-title")).to_have_text("尚未加载审核任务")
    expect(page.locator("#review-header")).to_be_hidden()
    expect(page.locator("#workspace")).to_be_hidden()
    expect(page.locator("#placeholder-image")).to_have_js_property("complete", True)
    assert page.locator("#placeholder-image").evaluate("node => node.naturalWidth > 0")

    page.evaluate("""() => {
      window.pendingLoads = {};
      window.fetch = (url, options) => new Promise((resolve, reject) => {
        const id = new URL(url).pathname.split('/').pop();
        window.pendingLoads[id] = resolve;
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
      window.reviewLoad = id => { document.querySelector('#review').load(id).catch(() => {}); };
      window.resolveReview = (id, status, body) => window.pendingLoads[id](new Response(JSON.stringify(body), {
        status, headers: { 'Content-Type': 'application/json' },
      }));
    }""")
    page.evaluate("reviewLoad('bad')")
    expect(page.locator("#placeholder-title")).to_have_text("正在加载审核任务…")
    expect(page.locator("#placeholder-spinner")).to_be_visible()
    expect(page.locator("#workspace")).to_be_hidden()
    page.evaluate("resolveReview('bad', 404, {message:'任务不存在'})")
    expect(page.locator("#placeholder-title")).to_have_text("加载任务失败")
    expect(page.locator("#placeholder-description")).to_have_text("任务不存在")

    page.evaluate("data => document.getElementById('review').show(data)", fixture())
    page.evaluate("""() => {
      window.reviewErrors = [];
      document.getElementById('review').addEventListener('reviewerror', e => window.reviewErrors.push(e.detail));
    }""")
    expect(placeholder).to_be_hidden()
    expect(page.locator("#review-header")).to_be_visible()
    expect(page.locator("#workspace")).to_be_visible()
    field = page.get_by_role("textbox", name="发票号码 · 值 1")
    field.fill("未提交的编辑")
    page.evaluate("reviewLoad('old')")
    expect(page.locator("#workspace")).to_be_visible()
    expect(field).to_have_value("未提交的编辑")
    page.evaluate("reviewLoad('next')")
    page.evaluate("resolveReview('next', 404, {message:'无法加载新任务'})")
    expect(page.locator(".message.error")).to_have_text("无法加载新任务 当前仍显示任务 sample-review，未提交的修改已保留。")
    expect(field).to_have_value("未提交的编辑")
    assert page.evaluate("document.getElementById('review').getDraft().file_task_id") == "sample-review"
    assert page.evaluate("window.reviewErrors.at(-1).taskId") == "next"
    assert page.evaluate("window.reviewErrors.at(-1).message") == "无法加载新任务"
    expect(placeholder).to_be_hidden()
    expect(page.locator("#workspace")).to_be_visible()
    print("PASS initial, loading and error states preserve the current review draft")


def checks(page, base):
    data = fixture()
    data["task"]["extraction_result"] = deepcopy(data["task"]["extraction_result"])
    data["task"]["fields"][0]["field_values"][0]["field_value"] = "INV-SAVED"
    data["task"]["fields"][0]["field_values"][0].update(field_confidence=.8, calibrated_confidence=.98767)
    data["task"]["extraction_result"][0]["field_values"][0]["field_value_translation"] = "发票号"
    data["task"]["fields"][0]["field_verify_detail"] = {"matched_reason": "需核对发票号码"}
    submissions = []
    reading = {"fail": False}
    page.route(base + "/", lambda route: route.fulfill(body=HTML, content_type="text/html"))
    page.route("**/fixture.png", lambda route: route.fulfill(body=page_image(), content_type="image/png"))

    def result_route(route):
        if reading["fail"]:
            route.fulfill(status=502, json={"message": "Temporary read failure"})
            return
        route.fulfill(json=data)

    def submit_route(route):
        request = route.request
        assert request.method == "POST"
        submissions.append(request.post_data_json)
        route.fulfill(json={"code": "success", "data": {"file_status": 4}})

    page.route("**/sample-review", result_route)
    page.route("**/sample-review/result", submit_route)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(base)
    page.evaluate("async () => { await customElements.whenDefined('adp-collaboration-review'); await document.getElementById('review').load('sample-review'); }")

    marker = page.locator('.marker[data-source-id="source-0"]')
    expect(marker).to_be_visible()
    expect(page.locator("adp-document-viewer >> .result-panel")).to_be_hidden()
    approve = page.get_by_role("button", name="通过")
    expect(approve).to_be_disabled()
    first = page.locator(".field").nth(0)
    flag = first.get_by_role("button", name="待核验")
    expect(flag).to_have_attribute("data-state", "2")
    rule_tip = first.locator(".status-tooltip")
    expect(rule_tip).to_be_hidden()
    flag.hover()
    expect(rule_tip).to_be_visible()
    expect(rule_tip).to_have_text("需核对发票号码")
    expect(page.locator(".field").nth(1).get_by_role("button", name="未验证")).to_have_attribute("data-state", "0")
    field = page.get_by_role("textbox", name="发票号码 · 值 1")
    expect(field).to_have_value("INV-SAVED")
    expect(field).to_have_css("border-top-color", "rgba(0, 0, 0, 0)")
    expect(page.locator(".value .locate")).to_have_count(0)
    field.click()
    expect(marker).to_have_class("marker selected pulse")
    page.evaluate("() => document.querySelector('#review').shadowRoot.querySelector('#viewer').focusSource('source-1')")
    expect(page.locator('.marker[data-source-id="source-1"]')).to_have_class("marker selected pulse")
    expect(field).to_be_focused()
    field.click()
    expect(marker).to_have_class("marker selected pulse")
    field.hover()
    value_tip = first.locator(".value-tooltip")
    expect(value_tip).to_be_visible()
    expect(value_tip).to_contain_text("置信度 0.9876")
    expect(value_tip).to_contain_text("翻译 发票号")
    expect(page.locator(".field").nth(1).locator(".value-tooltip")).to_have_count(0)
    field.fill("INV-002")
    expect(marker).to_have_class("marker selected pulse")
    field.press("Tab")
    expect(first.get_by_role("button", name="已验证")).to_have_attribute("data-state", "1")
    expect(approve).to_be_enabled()
    page.locator('.marker[data-source-id="source-1"]').click()
    expect(page.locator('[data-result="supplier-value"]')).to_have_class("value selected")

    expect(first.get_by_role("button", name="原始抽取值")).to_have_count(0)
    first.get_by_role("button", name="增加值").click()
    second_value = page.get_by_role("textbox", name="发票号码 · 值 2")
    expect(second_value).to_be_focused()
    expect(first.locator(".value-index")).to_have_count(2)
    second_value.fill("备用")
    first.get_by_role("button", name="删除 发票号码 · 值 2").click()
    expect(second_value).to_have_count(0)
    first.get_by_role("button", name="将 发票号码 设为无结果").click()
    expect(field).to_have_value("")
    first.get_by_role("button", name="还原 发票号码 打开时的协同值").click()
    expect(field).to_have_value("INV-SAVED")
    expect(first.get_by_role("button", name="待核验")).to_have_attribute("data-state", "2")
    expect(approve).to_be_disabled()
    field.fill("INV-002")
    field.press("Tab")

    table = page.locator(".field").nth(2)
    table.get_by_role("textbox", name="商品 · 第 1 行").click()
    expect(page.locator('.marker[data-source-id="source-2"]')).to_have_class("marker selected pulse")
    page.locator('.marker[data-source-id="source-2"]').click()
    expect(table).to_have_class("field has-table selected")
    table.get_by_role("button", name="增加行").click()
    expect(table.get_by_role("textbox", name="商品 · 第 2 行")).to_be_focused()
    table.get_by_role("textbox", name="商品 · 第 2 行").fill("铅笔")
    row_delete = table.get_by_role("button", name="删除 商品清单 第 1 行")
    scroll_area = table.locator(":scope > .table-wrap")
    scroll_area.evaluate("node => { node.scrollLeft = 0; }")
    start = row_delete.bounding_box()
    assert scroll_area.evaluate("node => node.scrollWidth > node.clientWidth")
    scroll_area.evaluate("node => { node.scrollLeft = node.scrollWidth; }")
    end = row_delete.bounding_box()
    assert abs(start["x"] - end["x"]) <= 1
    row_delete.hover()
    expect(table.locator(":scope > .table-wrap tbody tr").first).to_have_css("background-color", "rgb(245, 245, 245)")
    row_delete.click()
    expect(table.get_by_role("textbox", name="商品 · 第 1 行")).to_have_value("铅笔")
    expect(table.get_by_role("button", name="已验证")).to_have_attribute("data-state", "1")
    empty_table = page.locator(".field").nth(3)
    empty_table.get_by_role("button", name="增加行").click()
    empty_table.get_by_role("textbox", name="优惠 · 第 1 行").fill("九折")
    empty_table.get_by_role("textbox", name="优惠 · 第 1 行").press("Tab")
    expect(approve).to_be_enabled()

    splitter = page.get_by_role("separator", name="调整原文与审核栏宽度")
    old_width = page.locator("#review-panel").bounding_box()["width"]
    splitter.press("ArrowLeft")
    assert page.locator("#review-panel").bounding_box()["width"] > old_width
    bounds = splitter.bounding_box()
    left = bounds["x"] + bounds["width"] / 2
    top = bounds["y"] + bounds["height"] / 2
    wider = page.locator("#review-panel").bounding_box()["width"]
    page.mouse.move(left, top)
    page.mouse.down()
    page.mouse.move(left + 48, top, steps=4)
    page.mouse.up()
    assert page.locator("#review-panel").bounding_box()["width"] < wider
    narrower = page.locator("#review-panel").bounding_box()["width"]
    bounds = splitter.bounding_box()
    left = bounds["x"] + bounds["width"] / 2
    cdp = page.context.new_cdp_session(page)
    cdp.send("Emulation.setTouchEmulationEnabled", {"enabled": True})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": left, "y": top}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": left - 48, "y": top}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    cdp.send("Emulation.setTouchEmulationEnabled", {"enabled": False})
    assert page.locator("#review-panel").bounding_box()["width"] > narrower

    page.get_by_text("导出", exact=True).click()
    with page.expect_download() as download:
        page.get_by_role("button", name="导出 JSON").click()
    assert json.loads(download.value.path().read_text(encoding="utf-8"))["fields"][0]["field_values"] == ["INV-002"]
    page.get_by_text("导出", exact=True).click()
    with page.expect_download() as download:
        page.get_by_role("button", name="导出 Markdown").click()
    assert "铅笔" in download.value.path().read_text(encoding="utf-8")

    supplier = page.get_by_role("textbox", name="供应商 · 值 1")
    supplier.fill("=SUM(1,2) & <")
    supplier.press("Tab")
    page.get_by_text("导出", exact=True).click()
    with page.expect_download() as download:
        page.get_by_role("button", name="导出 Excel").click()
    assert download.value.suggested_filename.endswith(".xlsx")
    with download.value.path().open("rb") as workbook_file:
        workbook = load_workbook(workbook_file)
        sheet = workbook["审核结果"]
        rows = list(sheet.values)
        assert rows[0][:3] == ("字段名称", "抽取结果", "协同结果")
        assert rows[1][:3] == ("发票号码", "INV-001", "INV-002")
        assert rows[2][:3] == ("供应商", "原供应商", "=SUM(1,2) & <")
        assert sheet["C3"].data_type == "s"
        table_index = next(index for index, row in enumerate(rows) if row[0] == "商品清单")
        assert rows[table_index + 2][:5] == ("行号", "商品", None, "行号", "商品")
        assert rows[table_index + 3][:5] == ("1", "橡皮", None, "1", "铅笔")
        empty_index = next(index for index, row in enumerate(rows) if row[0] == "优惠明细")
        assert rows[empty_index + 3][:5] == (None, None, None, "1", "九折")
        workbook.close()
    assert not submissions

    current = deepcopy(data["task"])
    reading["fail"] = True
    approve.click()
    expect(page.get_by_role("status").filter(has_text="暂时无法核对提交结果")).to_be_visible()
    assert len(submissions) == 1
    assert submissions[0]["file_task_id"] == "sample-review"
    assert submissions[0]["collaboration_result"][0]["field_values"] == ["INV-002"]
    assert submissions[0]["collaboration_result"][2]["table_values"][0][0]["field_values"][0]["field_value"] == "铅笔"
    current.update(task_state=4, fields=submissions[0]["collaboration_result"], output_result=submissions[0]["collaboration_result"])
    data["task"] = current
    reading["fail"] = False
    page.get_by_role("button", name="核对提交结果").click()
    expect(page.get_by_role("status").filter(has_text="保存结果已核对")).to_be_visible()
    expect(page.get_by_text("审核完成", exact=True)).to_be_visible()
    expect(page.get_by_role("textbox", name="发票号码 · 值 1")).to_have_attribute("readonly", "")
    assert len(submissions) == 1

    data.update(fixture())
    page.evaluate("document.getElementById('review').load('sample-review')")
    field.fill("将被保留的草稿")
    field.press("Tab")
    data["task"].update(task_state=4, output_result=data["task"]["fields"])
    approve.click()
    expect(page.get_by_role("status").filter(has_text="回查结果与草稿不一致")).to_be_visible()
    expect(field).to_have_value("将被保留的草稿")
    assert len(submissions) == 2
    assert not errors, errors
    print("PASS review preview links, editable values and tables, confirmation, exports, idempotent readback and mismatch handling")


def native_checks(page, base):
    data = fixture()
    task = data["task"]
    task["file_name"] = "发票.xlsx"
    task["document_preview"] = {"kind": "spreadsheet", "url": "/native-sheet", "name": task["file_name"]}
    task["fields"][0]["field_values"][0]["references"] = [{
        "source_location": {"type": "sheet_range", "sheet_index": 0, "sheet_name": "发票", "cell_range": "B2"},
    }]
    page.route(base + "/", lambda route: route.fulfill(body=HTML, content_type="text/html"))
    page.route("**/native-sheet", lambda route: route.fulfill(json={
        "sheets": [{"id": 0, "name": "发票", "size": [3, 3], "cells": [[1, 1, "INV-001"]]}],
    }))
    external_requests = []
    page.on("request", lambda request: external_requests.append(request.url)
            if "unexpected-test.invalid" in request.url else None)
    page.route("**/unexpected-test.invalid/**", lambda route: route.abort())
    page.route("**/native-markdown", lambda route: route.fulfill(body=MARKDOWN_FIXTURE, content_type="text/markdown"))
    page.goto(base)
    show = "(data) => document.getElementById('review').show(data)"
    page.evaluate("() => customElements.whenDefined('adp-collaboration-review').then(() => true)")
    page.evaluate(show, data)
    expect(page.locator("#viewer")).to_be_hidden()
    cell = page.locator('#native-preview td[data-range="1,1,1,1"]')
    expect(cell).to_contain_text("INV-001")
    page.get_by_role("textbox", name="发票号码 · 值 1").click()
    expect(cell).to_have_attribute("data-selected", "")
    cell.get_by_role("button").click()
    expect(page.locator('[data-result="number-value"]')).to_have_class("value selected")

    task["file_name"] = "发票.md"
    task["document_preview"] = {"kind": "markdown", "url": "/native-markdown", "name": task["file_name"]}
    page.evaluate(show, data)
    expect(page.get_by_role("heading", name="发票", exact=True)).to_be_visible()
    preview = page.locator("#native-preview .markdown")
    expect(preview.locator("table")).to_have_count(2)
    expect(preview.locator("table").first.locator("th").first).to_have_attribute("rowspan", "2")
    expect(preview.locator("table").first.locator("th").nth(1)).to_have_attribute("colspan", "2")
    expect(preview.locator("table").first.locator("tbody td").nth(1).locator("br")).to_have_count(1)
    expect(preview.locator("table").nth(1).locator("strong")).to_have_text("中文货物")
    html_cells = preview.locator("table").first.locator("tbody tr").first.locator("td")
    assert [html_cells.nth(i).evaluate("node => getComputedStyle(node).textAlign")
            for i in range(3)] == ["left", "center", "right"]
    gfm = preview.locator("table").nth(1)
    for row in (gfm.locator("thead tr"), gfm.locator("tbody tr")):
        assert [row.locator("th,td").nth(i).evaluate("node => getComputedStyle(node).textAlign")
                for i in range(3)] == ["left", "center", "right"]
    assert_safe_markdown(page, preview)
    assert not external_requests, external_requests
    expect(page.get_by_role("textbox", name="发票号码 · 值 1")).to_have_value("INV-001")
    # Markdown source previews share the same local-only image safety policy.
    page.unroute("**/native-markdown")
    image_markdown = ('![商品图片](/native-image?markdown=1)\n\n'
                      '<img src="/native-image?html=1" alt="商品图" '
                      'onerror="window.__markdownXss=8">\n\n'
                      '<img src="https://unexpected-test.invalid/review-tracker">')
    page.route("**/native-image*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.route("**/native-markdown", lambda route: route.fulfill(body=image_markdown, content_type="text/markdown"))
    page.evaluate(show, data)
    preview = page.locator("#native-preview .markdown")
    expect(preview.locator("img")).to_have_count(2)
    for image in preview.locator("img").all():
        expect(image).to_be_visible()
        expect(image).to_have_js_property("complete", True)
        assert image.evaluate("node => node.complete && node.naturalWidth > 0")
        assert image.get_attribute("onerror") is None
    assert not page.evaluate("window.__markdownXss")
    assert not external_requests, external_requests
    print("PASS review native spreadsheet preview and reverse linking, and Markdown preview")


def overlapping_sources_checks(page, base):
    # A real task can return the same table-wide region for every cell, with a
    # different source ID for each value. Keep this local and avoid submission.
    data = fixture()
    headers = [scalar("item_name", ""), scalar("quantity", "")]
    rows = [[scalar("item_name", "Pencil"), scalar("quantity", "2")],
            [scalar("item_name", "Notebook"), scalar("quantity", "3")]]
    table = {"field_key": "items", "field_name": "items", "field_type": "table",
             "table_values": rows, "columns": headers}
    inner = scalar("inner", "小区域")
    data["task"]["fields"] = [table, inner]
    data["task"]["collaboration_result"] = deepcopy(data["task"]["fields"])
    data["task"]["extraction_result"] = deepcopy(data["task"]["fields"])
    polygon = [[.12, .15], [.70, .15], [.70, .40], [.12, .40]]
    viewer_rows = []
    for r, row in enumerate(rows):
        cells = []
        for c, cell in enumerate(row):
            ident = f"table-{r}-{c}"
            cells.append({"id": ident, "name": cell["field_name"], "rows": [], "values": [{
                "id": ident + "-value", "text": cell["field_values"][0]["field_value"],
                "sources": [{"id": ident + "-source", "page": 1, "polygon": polygon}],
            }]})
        viewer_rows.append({"id": f"row-{r}", "cells": cells})
    data["viewer"]["fields"] = [
        {"id": "items", "name": "items", "values": [], "rows": viewer_rows},
        {"id": "inner", "name": "inner", "rows": [], "values": [{
            "id": "inner-value", "text": "小区域", "sources": [{"id": "inner-source", "page": 1,
            "polygon": [[.30, .22], [.40, .22], [.40, .26], [.30, .26]]}],
        }]},
    ]
    page.route(base + "/", lambda route: route.fulfill(body=HTML, content_type="text/html"))
    page.route("**/fixture.png", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.emulate_media(reduced_motion="reduce")
    page.goto(base)
    page.evaluate("() => customElements.whenDefined('adp-collaboration-review')")
    page.evaluate("data => document.getElementById('review').show(data)", data)

    def top_marker_at(x, y):
        return page.evaluate("""({x, y}) => {
          const viewer = document.querySelector('#review').shadowRoot.querySelector('#viewer');
          return viewer.shadowRoot.elementFromPoint(x, y)?.dataset.sourceId;
        }""", {"x": x, "y": y})

    for r in range(2):
        for c, name in enumerate(("item_name", "quantity")):
            page.get_by_role("textbox", name=f"{name} · 第 {r + 1} 行").click()
            marker = page.locator(f'.marker[data-source-id="table-{r}-{c}-source"]')
            expect(page.locator(f'.marker.selected[data-source-id="table-{r}-{c}-source"]')).to_have_count(1)
            box = marker.bounding_box()
            assert top_marker_at(box["x"] + 3, box["y"] + 3) == f"table-{r}-{c}-source"
            # The selected edge must actually be orange, not a blue marker
            # drawn on top of it. Sample a small neighborhood for antialiasing.
            shot = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
            x, y = round(box["x"]), round(box["y"])
            pixels = [shot.getpixel((px, py)) for px in range(x, x + 4) for py in range(y + 3, y + 8)]
            assert any(red > 200 and 60 < green < 190 and blue < 80 for red, green, blue in pixels), pixels

    # A smaller independent region inside the selected table remains clickable.
    inner_marker = page.locator('.marker[data-source-id="inner-source"]')
    box = inner_marker.bounding_box()
    assert top_marker_at(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2) == "inner-source"
    inner_marker.click()
    expect(page.locator('[data-result="inner-value"]')).to_have_class("value selected")
    print("PASS coincident table markers show selected orange and preserve smaller marker access")


def main():
    chrome = os.environ.get("ADP_TEST_BROWSER") or shutil.which("google-chrome") or shutil.which("chromium")
    if not chrome and os.name == "nt":
        chrome = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
    with local_server() as base, sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=chrome, headless=True)
        try:
            placeholder_checks(browser.new_page(viewport={"width": 1440, "height": 1000}), base)
            checks(browser.new_page(viewport={"width": 1440, "height": 1000}), base)
            native_checks(browser.new_page(viewport={"width": 1440, "height": 1000}), base)
            overlapping_sources_checks(browser.new_page(viewport={"width": 1440, "height": 1000}), base)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
