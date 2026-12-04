"""Run native viewer interactions against local fixtures with Playwright."""

import json
import os
import shutil
import struct
import threading
import zlib
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


FRONTEND = Path(__file__).resolve().parents[1]


def page_image():
    def chunk(kind, content):
        checksum = zlib.crc32(kind + content) & 0xFFFFFFFF
        return struct.pack("!I", len(content)) + kind + content + struct.pack("!I", checksum)

    width, height = 800, 1200
    rows = b"".join(b"\0" + bytes((245, 248, 250)) * width for _ in range(height))
    header = struct.pack("!2I5B", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


class QuietFiles(SimpleHTTPRequestHandler):
    # Windows MIME registries may otherwise serve ES modules as text/plain.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript"}

    def log_message(self, *_):
        pass


@contextmanager
def local_server(directory=FRONTEND):
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietFiles, directory=str(directory)))
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


def source(index):
    top = 0.08 + (index % 10) * 0.08
    return {"id": f"source-{index}", "page": 1,
            "polygon": [[0.18, top], [0.55, top], [0.55, top + 0.03], [0.18, top + 0.03]]}


def result(kind="extract"):
    fields = [{"id": f"field-{index}", "name": f"字段 {index}",
               "values": [{"id": f"value-{index}", "text": f"000{index}", "sources": [source(index)]}],
               "rows": []} for index in range(18)]
    blocks = [{"id": f"block-{index}", "markdown": f"## 文档段落 {index}\n\n这段内容对应原始文档的区域。",
               "sources": [source(index)]} for index in range(18)]
    return {"schemaVersion": 1, "kind": kind,
            "preview": {"url": "/fixture.png", "mime": "image/png", "name": "fixture.png"},
            "pages": [{"page": 1, "width": 800, "height": 1200, "markdown": "", "blocks": blocks}],
            "fields": fields}


TEST_HTML = """<!doctype html><html><meta charset="utf-8">
<style>body{margin:0;background:#f6f8fa}header{height:360px}footer{height:800px}
adp-document-viewer{width:1100px;max-width:100%;margin:auto;--adp-viewer-height:520px}</style>
<header></header><adp-document-viewer id="viewer"></adp-document-viewer><footer></footer>
<script type="module" src="/document-viewer.js"></script></html>"""


# ADP parse blocks can contain HTML tables inside Markdown, not just GFM pipes.
HTML_TABLE = ('<table><thead><tr><th rowspan="2">序号<br>L-S</th><th colspan="2">商品信息</th>'
              '<th rowspan="2">单位<br>Unit</th><th rowspan="2">单价<br>Unit Price</th>'
              '<th rowspan="2">交货地点<br>Ship to</th></tr><tr><th>型号<br>Description</th>'
              '<th>数量<br>Qty.</th></tr></thead><tbody><tr><td>1</td>'
              '<td align="center" onmouseover="window.__markdownXss=1">电阻<br>RES<sup>2</sup><sub>n</sub></td><td align="right">4000</td>'
              '<td>PCS</td><td>0.07000</td><td>华三物流中心</td></tr><tr>'
              '<td colspan="2">合计</td><td>4000</td><td>PCS</td><td>280</td><td>HONGKONG</td>'
              '</tr></tbody></table>')
PIPE_TABLE = "| 代码 | 描述 | 金额 |\n| :--- | :---: | ---: |\n| A-1 | **中文货物** | 42 |"
RICH_MARKDOWN = "## 发票\n\n**加粗**、*强调* 和 `行内代码`\n\n- 第一项\n- 第二项"
UNTRUSTED_MARKDOWN = """<script>window.__markdownXss=1</script>
<svg onload="window.__markdownXss=2"><circle></circle></svg>
<img src="https://unexpected-test.invalid/tracker" onerror="window.__markdownXss=3">
<iframe src="https://unexpected-test.invalid/frame"></iframe>
<style>@import url('https://unexpected-test.invalid/style');</style>
<link rel="stylesheet" href="https://unexpected-test.invalid/linked-style">
<video poster="https://unexpected-test.invalid/poster"></video>
<a href="jav&#x61;script:window.__markdownXss=4" onclick="window.__markdownXss=5">危险链接</a>

![图片](https://unexpected-test.invalid/markdown-image)
"""
MARKDOWN_FIXTURE = "\n\n".join([RICH_MARKDOWN, HTML_TABLE, PIPE_TABLE, UNTRUSTED_MARKDOWN])


def assert_safe_markdown(page, root):
    assert not page.evaluate("window.__markdownXss")
    expect(root.locator("script, svg, iframe, img, style, link, video")).to_have_count(0)
    assert root.evaluate("""root => [...root.querySelectorAll('*')].every(el =>
      [...el.attributes].every(attr => !/^on/i.test(attr.name) &&
        !(['href','src','xlink:href'].includes(attr.name.toLowerCase()) &&
          /^\\s*javascript:/i.test(attr.value))))""")


def settle_zoom(page):
    page.wait_for_function("!document.getElementById('viewer').zoomFrame")


def ready_page(viewer, number, media="canvas"):
    content = viewer.locator(f'.document-page[data-page="{number}"] {media}')
    expect(content).to_be_visible()
    return content


def zoom_about_pointer(page, viewer, number=1):
    viewport = viewer.locator("#paper-scroll")
    bounds = viewport.bounding_box()
    x, y = bounds["x"] + bounds["width"] * 0.48, bounds["y"] + 180
    before = page.evaluate("""({x,y,number}) => {
      const view = document.getElementById('viewer');
      const rect = view.ui.paper.querySelector(`.document-page[data-page="${number}"]`).getBoundingClientRect();
      return {x:(x-rect.left)/rect.width,y:(y-rect.top)/rect.height,scroll:window.scrollY,zoom:view.zoom};
    }""", {"x": x, "y": y, "number": number})
    page.mouse.move(x, y)
    page.keyboard.down("Control")
    try:
        page.mouse.wheel(0, -180)
    finally:
        page.keyboard.up("Control")
    page.wait_for_function("(before) => document.getElementById('viewer').zoom > before", arg=before["zoom"])
    settle_zoom(page)
    anchor = page.evaluate("""({px,py,x,y,number}) => {
      const view=document.getElementById('viewer');
      const rect=view.ui.paper.querySelector(`.document-page[data-page="${number}"]`).getBoundingClientRect();
      return {dx:Math.abs(rect.left+px*rect.width-x),dy:Math.abs(rect.top+py*rect.height-y),
              scroll:window.scrollY,zoom:view.zoom};
    }""", {"px": before["x"], "py": before["y"], "x": x, "y": y, "number": number})
    assert anchor["dx"] < 4 and anchor["dy"] < 4, anchor
    assert anchor["scroll"] == before["scroll"]


def checks(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("**/interaction-test", lambda route: route.fulfill(body=TEST_HTML, content_type="text/html"))
    page.route("**/fixture.png*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.goto(page.base + "/interaction-test")
    page.wait_for_function("Boolean(customElements.get('adp-document-viewer'))")
    viewer = page.locator("adp-document-viewer")
    toolbar = viewer.locator("#source-toolbar")
    expect(viewer.locator("#message")).to_be_hidden()
    expect(viewer.get_by_role("button", name="拖拽或点击上传文档")).to_be_visible()
    expect(viewer.get_by_text("请先上传文档")).to_be_visible()
    expect(toolbar).to_be_hidden()
    expect(viewer.locator("#source-page")).to_be_disabled()
    assert toolbar.evaluate("node => node.previousElementSibling.id") == "paper-scroll"
    assert viewer.locator("#paper-scroll").evaluate("node => getComputedStyle(node).backgroundImage") == "none"
    expect(viewer.locator(".result-panel")).to_be_visible()
    page.evaluate("(data) => document.getElementById('viewer').show(data)", result())
    page.evaluate("window.scrollTo(0, 280)")
    viewer = page.locator("adp-document-viewer")
    ready_page(viewer, 1, "img")
    expect(viewer.locator("#empty-upload")).to_be_hidden()
    expect(viewer.locator("#result-empty")).to_be_hidden()
    expect(toolbar).to_be_visible()
    expect(viewer.locator(".paper-panel")).to_have_css("padding-top", "20px")
    expect(viewer.locator("#paper-scroll")).to_have_css("border-top-left-radius", "16px")
    expect(viewer.locator("#paper-scroll")).to_have_css("border-bottom-left-radius", "0px")
    expect(toolbar).to_have_css("border-bottom-left-radius", "16px")
    expect(toolbar).to_have_css("border-top-left-radius", "0px")
    expect(viewer.locator("#paper-scroll")).to_have_css("background-size", "17px 17px")
    expect(viewer.locator("#paper-scroll")).to_have_css("background-repeat", "repeat")
    page.evaluate("document.getElementById('viewer').style.setProperty('--adp-canvas-background', '#123456')")
    expect(viewer.locator("#paper-scroll")).to_have_css("background-color", "rgb(18, 52, 86)")
    page.evaluate("document.getElementById('viewer').style.removeProperty('--adp-canvas-background')")
    assert toolbar.evaluate("node => getComputedStyle(node).backgroundColor") == "rgb(242, 243, 245)"
    assert "assets/canvas-grid.png" in viewer.locator("#paper-scroll").evaluate("node => getComputedStyle(node).backgroundImage")
    expect(viewer.locator("#source-filename")).to_have_text("fixture.png")
    assert "rgb(14, 94, 243)" in viewer.locator(".marker").first.evaluate("node => getComputedStyle(node).boxShadow")
    page.wait_for_timeout(220)

    # An ordinary wheel scrolls the document pane without changing the zoom.
    viewport = viewer.locator("#paper-scroll")
    bounds = viewport.bounding_box()
    x, y = bounds["x"] + bounds["width"] * 0.48, bounds["y"] + 180
    outer_scroll = page.evaluate("window.scrollY")
    zoom = page.evaluate("document.getElementById('viewer').zoom")
    page.mouse.move(x, y)
    page.mouse.wheel(0, 180)
    page.wait_for_function("document.getElementById('viewer').ui['paper-scroll'].scrollTop > 40")
    assert page.evaluate("document.getElementById('viewer').zoom") == zoom
    assert page.evaluate("window.scrollY") == outer_scroll
    page.wait_for_timeout(300)
    viewport.evaluate("node => node.scrollTo({top:0,left:0,behavior:'instant'})")
    zoom_about_pointer(page, viewer)
    print("PASS ordinary wheel scroll and Ctrl-wheel anchored zoom preserve host scroll")

    # Dragging a source moves the canvas and does not accidentally select a field.
    page.evaluate("""() => {
      const v=document.getElementById('viewer');
      v.ui['paper-scroll'].scrollTo({left:90,top:180,behavior:'instant'});
      window.sourceSelections=0;v.addEventListener('selectionchange',()=>window.sourceSelections++);
    }""")
    box = viewer.locator(".marker").nth(2).bounding_box()
    px, py = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    top_before = viewport.evaluate("(node) => node.scrollTop")
    page.mouse.move(px, py)
    page.mouse.down()
    page.mouse.move(px - 60, py - 55, steps=8)
    page.mouse.up()
    page.wait_for_timeout(30)
    assert viewport.evaluate("(node) => node.scrollTop") > top_before + 35
    assert page.evaluate("window.sourceSelections") == 0
    assert not viewport.evaluate("(node) => node.classList.contains('is-panning')")
    print("PASS dragging over a marker pans without selecting its field")

    # Selecting a field must reuse the original image and only scroll its own pane.
    page.evaluate("""() => {
      const v=document.getElementById('viewer');window.originalImage=v.ui.paper.querySelector('img');
      v.ui.result.scrollTo({top:0,behavior:'instant'});
    }""")
    outer_scroll = page.evaluate("window.scrollY")
    expect(viewer.locator(".locate")).to_have_count(0)
    expect(viewer.get_by_role("button", name="定位原文", exact=True)).to_have_count(0)
    viewer.locator(".field-heading").first.click()
    expect(viewer.locator(".marker.selected")).to_have_attribute("data-source-id", "source-0")
    viewer.locator(".locatable").first.click()
    expect(viewer.locator(".marker.selected")).to_have_count(1)
    assert page.evaluate("window.originalImage===document.getElementById('viewer').ui.paper.querySelector('img')")
    page.evaluate("document.getElementById('viewer').focusSource('source-17')")
    marker = viewer.locator(".marker.selected")
    expect(marker).to_have_attribute("data-source-id", "source-17")
    page.wait_for_timeout(500)
    marker.click()
    expect(viewer.locator(".result-item.selected")).to_contain_text("00017")
    page.wait_for_timeout(500)
    assert viewer.locator("#result").evaluate("(node) => node.scrollTop") > 0
    assert page.evaluate("window.scrollY") == outer_scroll
    assert page.evaluate("window.originalImage===document.getElementById('viewer').ui.paper.querySelector('img')")
    print("PASS bidirectional selection reuses the image and scrolls only the matching pane")

    # Result-panel wheel does not zoom the canvas.
    zoom = page.evaluate("document.getElementById('viewer').zoom")
    panel = viewer.locator("#result").bounding_box()
    page.mouse.move(panel["x"] + panel["width"] / 2, panel["y"] + 100)
    page.mouse.wheel(0, -300)
    page.wait_for_timeout(180)
    assert page.evaluate("document.getElementById('viewer').zoom") == zoom
    assert page.evaluate("window.scrollY") == outer_scroll

    page.emulate_media(reduced_motion="reduce")
    viewport.focus()
    page.keyboard.press("0")
    expect(viewer.locator("#zoom-reset")).to_have_text("100%")
    page.keyboard.press("+")
    expect(viewer.locator("#zoom-reset")).to_have_text("125%")
    page.evaluate("document.getElementById('viewer').setZoom(20)")
    expect(viewer.locator("#zoom-reset")).to_have_text("400%")
    page.evaluate("document.getElementById('viewer').setZoom(0.01)")
    expect(viewer.locator("#zoom-reset")).to_have_text("25%")
    assert viewer.locator("#paper").evaluate("(node) => getComputedStyle(node).animationName") == "none"
    viewer.locator("#zoom-fit").click()
    expect(viewer.locator("#zoom-reset")).to_have_text("100%")
    print("PASS independent scrolling, keyboard, zoom bounds and reduced motion")

    # Replacing the result clears old navigation and selection state.
    page.evaluate("(data) => document.getElementById('viewer').show(data)", result("parse"))
    expect(viewer.locator("#result-title")).to_have_text("Markdown")
    expect(viewer.locator(".paper-panel")).to_have_css("padding-top", "12px")
    page.set_viewport_size({"width": 900, "height": 1000})
    expect(viewer.locator(".paper-panel")).to_have_css("padding-top", "8px")
    page.set_viewport_size({"width": 1440, "height": 1000})
    viewer.locator(".locatable").first.click()
    expect(viewer.locator(".result-item.selected")).to_have_count(1)
    page.evaluate("""() => {
      const v=document.getElementById('viewer');v.remove();document.body.insertBefore(v,document.querySelector('footer'));
    }""")
    ready_page(viewer, 1, "img")
    expect(viewer.locator("#zoom-in")).to_be_enabled()
    assert not errors, errors
    print("PASS Markdown linking and reconnect cleanup")

    # Slow PDF page rendering cannot overwrite a newer selection.
    data = result()
    data["preview"] = {"url": "/fixture.pdf", "mime": "application/pdf", "name": "fixture.pdf"}
    data["fields"][1]["values"][0]["sources"][0]["page"] = 2
    page.evaluate("""() => {
      const v=document.getElementById('viewer');
      v.pdfLoader=async()=>({getDocument:()=>({
        destroy:async()=>{},
        promise:Promise.resolve({numPages:3,getPage:async(number)=>{
          if(number===2)await new Promise(resolve=>setTimeout(resolve,180));
          return {getViewport:()=>({width:800,height:1200}),
            render:({canvasContext})=>{
              let timer,rejectRender;
              const promise=new Promise((resolve,reject)=>{
                rejectRender=reject;timer=setTimeout(()=>{
                  canvasContext.fillStyle='#fff';canvasContext.fillRect(0,0,800,1200);resolve();
                },20);
              });
              return {promise,cancel:()=>{clearTimeout(timer);rejectRender(new Error('cancelled'));}};
            }};
        }})
      })});
    }""")
    page.evaluate("(data) => document.getElementById('viewer').show(data)", data)
    expect(viewer.locator(".document-page")).to_have_count(3)
    assert viewer.locator(".document-page").evaluate_all("nodes => nodes.map(node => node.dataset.page)") == ["1", "2", "3"]
    ready_page(viewer, 1)
    page.evaluate("""() => {
      window.pdfSelections=[];
      const v=document.getElementById('viewer');window.originalCanvas=v.ui.paper.querySelector('canvas');
      v.addEventListener('selectionchange',event=>window.pdfSelections.push(event.detail.sourceId));
    }""")
    viewer.locator(".locatable").first.click()
    assert page.evaluate("window.originalCanvas===document.getElementById('viewer').ui.paper.querySelector('canvas')")
    page.evaluate("""async() => {
      const v=document.getElementById('viewer');
      await Promise.all([v.focusSource('source-1'),v.focusSource('source-0')]);
    }""")
    expect(viewer.locator("#page")).to_have_text("第 1 页")
    expect(viewer.locator('.document-page[data-page="1"] .marker.selected')).to_have_attribute("data-source-id", "source-0")
    assert page.evaluate("window.pdfSelections") == ["source-0", "source-0"]
    page.evaluate("document.getElementById('viewer').navigate(1)")
    ready_page(viewer, 2)
    page.wait_for_function("document.getElementById('viewer').page===2")
    page.evaluate("""() => {
      const v=document.getElementById('viewer');
      window.secondCanvas=v.ui.paper.querySelector('.document-page[data-page="2"] canvas');
      const wrapper=v.ui.paper.querySelector('.document-page[data-page="2"]');
      const viewport=v.ui['paper-scroll'];
      viewport.scrollTo({top:wrapper.offsetTop+100,left:0,behavior:'instant'});
    }""")
    page.wait_for_function("document.getElementById('viewer').page===2")
    zoom_about_pointer(page, viewer, 2)
    page.evaluate("document.getElementById('viewer').navigate(-1)")
    page.wait_for_function("document.getElementById('viewer').page===1")
    assert page.evaluate("window.originalCanvas===document.getElementById('viewer').ui.paper.querySelector('.document-page[data-page=\"1\"] canvas')")
    page.evaluate("document.getElementById('viewer').navigate(1)")
    page.wait_for_function("document.getElementById('viewer').page===2")
    assert page.evaluate("window.secondCanvas===document.getElementById('viewer').ui.paper.querySelector('.document-page[data-page=\"2\"] canvas')")
    page.evaluate("""() => {
      const v=document.getElementById('viewer'), viewport=v.ui['paper-scroll'];
      viewport.scrollTo({top:viewport.scrollHeight,left:0,behavior:'instant'});
    }""")
    ready_page(viewer, 3)
    page.wait_for_function("document.getElementById('viewer').page===3")
    assert not errors, errors
    print("PASS continuous PDF order, scroll page tracking, second-page zoom, canvas reuse and selection races")

    # Multi-image results use each page's own asset and preserve its ordering.
    data = result("parse")
    data["preview"] = {"url": "/fixture.pdf", "mime": "application/pdf", "name": "source.pdf"}
    data["pages"][0]["preview"] = {"url": "/fixture.png?page=1", "mime": "image/png", "name": "page-1.png"}
    data["pages"].append({"page": 2, "width": 800, "height": 1200,
        "preview": {"url": "/fixture.png?page=2", "mime": "image/png", "name": "page-2.png"},
        "markdown": "第二页", "blocks": []})
    page.evaluate("""(data) => {
      const viewer = document.getElementById('viewer');
      viewer.pdfLoader = () => { throw new Error('Matching page images should load without a PDF renderer'); };
      return viewer.show(data);
    }""", data)
    expect(viewer.locator(".document-page")).to_have_count(2)
    ready_page(viewer, 1, "img")
    page.evaluate("document.getElementById('viewer').navigate(1)")
    second_image = ready_page(viewer, 2, "img")
    expect(second_image).to_have_attribute("src", page.base + "/fixture.png?page=2")
    page.wait_for_function("document.getElementById('viewer').page===2")
    assert not errors, errors
    print("PASS continuous image pages load their own preview assets")

    # Integrators can control the viewer without reaching into the shadow DOM.
    page.evaluate("""() => {
      const v=document.getElementById('viewer');
      window.viewerStates=[];
      v.addEventListener('viewchange',event=>window.viewerStates.push(event.detail));
    }""")
    assert page.evaluate("document.getElementById('viewer').goToPage(1)") is True
    page.wait_for_function("document.getElementById('viewer').getState().page===1")
    state = page.evaluate("document.getElementById('viewer').getState()")
    assert state == {"page": 1, "pageCount": 2, "pages": [1, 2], "zoom": 1,
                     "minZoom": 0.25, "maxZoom": 4, "canPrevious": False,
                     "canNext": True, "canZoom": True, "loading": False}, state
    assert page.evaluate("document.getElementById('viewer').previousPage()") is False
    assert page.evaluate("document.getElementById('viewer').goToPage(0)") is False
    assert page.evaluate("document.getElementById('viewer').goToPage(99)") is False
    assert page.evaluate("document.getElementById('viewer').nextPage()") is True
    page.wait_for_function("document.getElementById('viewer').getState().page===2")
    assert page.evaluate("document.getElementById('viewer').nextPage()") is False
    assert page.evaluate("document.getElementById('viewer').previousPage()") is True
    page.wait_for_function("document.getElementById('viewer').getState().page===1")
    page.evaluate("document.getElementById('viewer').setZoom(1.75)")
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().zoom") == 1.75
    page.evaluate("document.getElementById('viewer').zoomIn()")
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().zoom") == 2
    page.evaluate("document.getElementById('viewer').zoomOut()")
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().zoom") == 1.75
    page.evaluate("document.getElementById('viewer').fitWidth()")
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().zoom") == 1
    page.evaluate("document.getElementById('viewer').zoomIn()")
    settle_zoom(page)
    page.evaluate("document.getElementById('viewer').resetZoom()")
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().zoom") == 1
    page.evaluate("""() => {
      const v=document.getElementById('viewer');
      const snapshot=v.getState();snapshot.pages.push(99);
      window.stateEventCount=window.viewerStates.length;
      v.setZoom(v.getState().zoom);
    }""")
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().pages") == [1, 2]
    assert page.evaluate("window.viewerStates.length===window.stateEventCount")
    assert page.evaluate("window.viewerStates.some(state=>state.page===2)")
    assert page.evaluate("window.viewerStates.some(state=>state.zoom===2)")
    print("PASS public navigation, zoom, immutable state snapshots and state-change events")

    # Runtime CSS variables style both ordinary regions and the selected result.
    page.mouse.move(0, 0)
    page.evaluate("""() => {
      const v=document.getElementById('viewer');
      v.style.setProperty('--adp-marker-fill','rgba(210,30,60,0.35)');
      v.style.setProperty('--adp-marker-selected-fill','rgba(90,40,180,0.55)');
      v.style.setProperty('--adp-result-selected-background','rgb(240,225,250)');
      const style=document.createElement('style');
      style.textContent='adp-document-viewer::part(previous-button){border-radius:19px}';
      document.head.append(style);
    }""")
    marker = viewer.locator(".marker").first
    assert marker.evaluate("node=>getComputedStyle(node).backgroundColor") == "rgba(210, 30, 60, 0.35)"
    assert "marker" in marker.get_attribute("part").split()
    assert viewer.locator("#previous").evaluate("node=>getComputedStyle(node).borderRadius") == "19px"
    page.evaluate("document.getElementById('viewer').focusSource('source-0')")
    selected_marker = viewer.locator(".marker.selected")
    expect(selected_marker).to_have_count(1)
    assert selected_marker.evaluate("node=>getComputedStyle(node).backgroundColor") == "rgba(90, 40, 180, 0.55)"
    assert viewer.locator(".result-item.selected").evaluate("node=>getComputedStyle(node).backgroundColor") == "rgb(240, 225, 250)"
    print("PASS runtime theme variables and shadow parts style regions and controls")

    # A host-supplied toolbar stays synchronized using only the public contract.
    page.evaluate("""() => {
      const v=document.getElementById('viewer');
      const toolbar=document.createElement('div');toolbar.slot='toolbar';toolbar.id='customer-toolbar';
      toolbar.innerHTML='<button type="button" data-action="previous">客户上一页</button>'+
        '<span data-page></span><button type="button" data-action="next">客户下一页</button>'+
        '<button type="button" data-action="fit">客户适宽</button>';
      toolbar.querySelector('[data-action=previous]').addEventListener('click',()=>v.previousPage());
      toolbar.querySelector('[data-action=next]').addEventListener('click',()=>v.nextPage());
      toolbar.querySelector('[data-action=fit]').addEventListener('click',()=>v.fitWidth());
      const update=state=>{
        toolbar.querySelector('[data-page]').textContent=state.page+'/'+state.pageCount;
        toolbar.querySelector('[data-action=previous]').disabled=!state.canPrevious;
        toolbar.querySelector('[data-action=next]').disabled=!state.canNext;
      };
      v.addEventListener('viewchange',event=>update(event.detail));
      update(v.getState());v.append(toolbar);
    }""")
    expect(viewer.locator("#next")).to_be_hidden()
    expect(viewer.get_by_role("button", name="客户上一页", exact=True)).to_be_disabled()
    viewer.get_by_role("button", name="客户下一页", exact=True).click()
    expect(viewer.locator("#customer-toolbar [data-page]")).to_have_text("2/2")
    expect(viewer.get_by_role("button", name="客户下一页", exact=True)).to_be_disabled()
    viewer.get_by_role("button", name="客户上一页", exact=True).click()
    expect(viewer.locator("#customer-toolbar [data-page]")).to_have_text("1/2")
    page.evaluate("document.getElementById('viewer').setZoom(2)")
    settle_zoom(page)
    viewer.get_by_role("button", name="客户适宽", exact=True).click()
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().zoom") == 1
    page.evaluate("document.getElementById('viewer').setAttribute('hide-toolbar','')")
    expect(viewer.get_by_role("button", name="客户适宽", exact=True)).to_be_hidden()
    expect(viewer.locator("#paper-scroll")).to_have_css("border-bottom-left-radius", "16px")
    ready_page(viewer, 1, "img")
    expect(viewer.locator("#result-title")).to_be_visible()
    page.evaluate("""() => {
      const v=document.getElementById('viewer');v.removeAttribute('hide-toolbar');
      v.querySelector('#customer-toolbar').remove();
    }""")
    expect(viewer.locator("#next")).to_be_visible()
    print("PASS custom toolbar buttons, boundary states and toolbar visibility")

    # Loading is observable so a host's buttons can display their own busy state.
    page.route("**/custom-viewer-result", lambda route: route.fulfill(
        body=json.dumps(data), content_type="application/json"))
    page.evaluate("""async () => {
      const v=document.getElementById('viewer');window.viewerStates=[];
      v.setAttribute('endpoint','/custom-viewer-result');
      await v.load({kind:'parse',id:'fixture-result'});
    }""")
    ready_page(viewer, 1, "img")
    assert page.evaluate("window.viewerStates.some(state=>state.loading===true)")
    assert page.evaluate("document.getElementById('viewer').getState().loading") is False
    assert not errors, errors
    print("PASS public loading state during a host-managed result request")


def empty_state_checks(page):
    page.route("**/empty-state-test", lambda route: route.fulfill(body=TEST_HTML, content_type="text/html"))
    page.route("**/fixture.png*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.goto(page.base + "/empty-state-test")
    page.wait_for_function("Boolean(customElements.get('adp-document-viewer'))")
    viewer = page.locator("adp-document-viewer")
    upload = viewer.locator("#empty-upload")
    page.evaluate("""() => {
      const v = document.getElementById('viewer');
      window.uploadEvents = [];
      v.addEventListener('uploadrequest', e => window.uploadEvents.push({type: e.type, bubbles: e.bubbles, composed: e.composed}));
      v.addEventListener('filesdrop', e => window.uploadEvents.push({type: e.type, files: e.detail.files.map(f => f.name)}));
      v.setAttribute('upload-hint', '支持 PDF，最大 25 MiB');
      v.setAttribute('empty-result-title', '解析结果');
    }""")
    expect(viewer.locator("#upload-hint")).to_have_text("支持 PDF，最大 25 MiB")
    expect(viewer.locator("#result-title")).to_have_text("解析结果")
    page.evaluate("document.getElementById('viewer').setProcessing(true, '正在高速抽取…')")
    expect(viewer.locator('#processing-overlay')).to_be_visible()
    expect(viewer.locator('#processing-message')).to_have_text('正在高速抽取…')
    expect(viewer.locator('.paper-panel')).to_have_attribute('aria-busy', 'true')
    expect(viewer.locator('.empty-upload-label')).to_have_css('visibility', 'hidden')
    assert page.evaluate("document.getElementById('viewer').getState().loading") is True
    assert upload.evaluate('node => node.closest("#paper-scroll").inert') is True
    page.evaluate("document.getElementById('viewer').setProcessing(false)")
    expect(viewer.locator('#processing-overlay')).to_be_hidden()
    assert page.evaluate("document.getElementById('viewer').getState().loading") is False
    upload.click()
    upload.focus()
    upload.press("Enter")
    upload.press("Space")
    page.evaluate("""() => {
      const node = document.getElementById('viewer').shadowRoot.getElementById('empty-upload');
      const transfer = new DataTransfer();
      transfer.items.add(new File(['sample'], 'sample.pdf', {type: 'application/pdf'}));
      node.dispatchEvent(new DragEvent('dragover', {bubbles:true, cancelable:true, dataTransfer:transfer}));
      node.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer:transfer}));
    }""")
    assert page.evaluate("window.uploadEvents") == [
        {"type": "uploadrequest", "bubbles": True, "composed": True},
        {"type": "uploadrequest", "bubbles": True, "composed": True},
        {"type": "uploadrequest", "bubbles": True, "composed": True},
        {"type": "filesdrop", "files": ["sample.pdf"]},
    ]
    page.evaluate("document.getElementById('viewer').setProcessing(true, '正在高速抽取…')")
    page.evaluate("""data => {
      const v = document.getElementById('viewer');
      window.originalFetch = window.fetch;
      window.fetch = () => new Promise(resolve => { window.resolveLoad = () => resolve({ok:true,json:async()=>data}); });
      window.pendingLoad = v.load({id:'example'});
    }""", result())
    expect(viewer.locator("#message")).to_have_text("正在读取结果…")
    expect(viewer.locator("#result-empty-text")).to_have_text("正在读取结果…")
    expect(upload).to_be_hidden()
    page.evaluate("async () => { window.resolveLoad(); await window.pendingLoad; window.fetch = window.originalFetch; }")
    ready_page(viewer, 1, "img")
    expect(viewer.locator('#processing-overlay')).to_be_visible()
    assert page.evaluate("document.getElementById('viewer').getState().loading") is True
    page.evaluate("document.getElementById('viewer').setProcessing(false)")
    expect(viewer.locator('#processing-overlay')).to_be_hidden()
    assert page.evaluate("document.getElementById('viewer').getState().loading") is False
    expect(viewer.locator("#source-toolbar")).to_be_visible()
    page.evaluate("document.getElementById('viewer').setProcessing(true)")
    expect(viewer.locator('#processing-result-message')).to_have_text('正在处理，暂时显示上次结果。')
    assert viewer.locator('#result').evaluate('node => node.inert') is True
    expect(viewer.locator('#paper img')).to_be_visible()
    assert page.evaluate("document.getElementById('viewer').getState().canZoom") is False
    assert page.evaluate("document.getElementById('viewer').zoomIn()") is False
    assert page.evaluate("document.getElementById('viewer').goToPage(1)") is False
    assert page.evaluate("document.getElementById('viewer').focusSource('source-0')") is False
    page.evaluate("document.getElementById('viewer').reset({loading:true})")
    expect(viewer.locator('#processing-result-message')).to_have_text('正在处理文档…')
    page.evaluate("document.getElementById('viewer').setProcessing(false)")
    assert viewer.locator('#result').evaluate('node => node.inert') is False
    page.evaluate("document.getElementById('viewer').reset()")
    expect(upload).to_be_visible()
    expect(viewer.locator("#result-title")).to_have_text("解析结果")
    expect(viewer.locator("#result-empty-text")).to_have_text("请先上传文档")
    page.evaluate("async () => { try { await document.getElementById('viewer').show({preview:{url:'https://example.com/doc.pdf'}}); } catch {} }")
    expect(viewer.locator("#message")).to_contain_text("同源")
    expect(viewer.locator("#result-empty-text")).to_have_text("读取失败，请重试")
    expect(upload).to_be_visible()
    upload.click()
    assert page.evaluate("window.uploadEvents.at(-1).type") == "uploadrequest"
    print("PASS upload empty state, keyboard, file drop, hint, loading, reset and error")


def retained_result_checks(page):
    page.route('**/retained-result-test', lambda route: route.fulfill(body=TEST_HTML, content_type='text/html'))
    page.route('**/fixture.png*', lambda route: route.fulfill(body=page_image(), content_type='image/png'))
    page.goto(page.base + '/retained-result-test')
    page.wait_for_function("Boolean(customElements.get('adp-document-viewer'))")
    viewer = page.locator('adp-document-viewer')
    page.evaluate("data => document.getElementById('viewer').show(data)", result())
    ready_page(viewer, 1, 'img')
    page.evaluate("""() => {
      const v = document.getElementById('viewer');
      window.originalImage = v.ui.paper.querySelector('img');
      window.originalFetch = window.fetch;
      window.fetch = () => Promise.resolve({ok:false, status:503, json:async()=>({error:{message:'读取失败'}})});
      window.viewerErrors = [];
      v.addEventListener('viewererror', e => window.viewerErrors.push(e.detail.message));
    }""")
    page.evaluate("""async () => {
      const v=document.getElementById('viewer');
      try { await v.load({id:'failed'}); } catch (e) { window.loadError=e.message; }
    }""")
    assert page.evaluate("window.loadError") == '读取失败'
    assert page.evaluate("window.viewerErrors") == ['读取失败']
    assert page.evaluate("window.originalImage===document.getElementById('viewer').ui.paper.querySelector('img')")
    expect(viewer.locator('#message')).to_contain_text('当前仍显示上次结果')
    assert page.evaluate("document.getElementById('viewer').getState().loading") is False

    page.evaluate("""data => {
      const v=document.getElementById('viewer');
      window.fetch = () => new Promise(resolve => { window.finishLoad = () => resolve({ok:true,json:async()=>data}); });
      window.newLoad = v.load({id:'success'});
    }""", result('parse'))
    expect(viewer.locator('#message')).to_be_hidden()
    assert page.evaluate("window.originalImage===document.getElementById('viewer').ui.paper.querySelector('img')")
    assert page.evaluate("document.getElementById('viewer').getState().loading") is True
    page.evaluate("async () => { window.finishLoad(); await window.newLoad; window.fetch=window.originalFetch; }")
    expect(viewer.locator('#result-title')).to_have_text('Markdown')
    assert page.evaluate("document.getElementById('viewer').getState().loading") is False
    page.evaluate("""data => {
      const v = document.getElementById('viewer');
      window.fetch = (url, options) => new Promise((resolve, reject) => {
        const id = JSON.parse(options.body).ref.id;
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        if (id === 'fast') window.finishFast = () => resolve({ok:true,json:async()=>data});
      });
      window.slowLoad = v.load({id:'slow'});
      window.fastLoad = v.load({id:'fast'});
    }""", result())
    assert page.evaluate("document.getElementById('viewer').getState().loading") is True
    page.evaluate("async () => { window.finishFast(); await window.fastLoad; await window.slowLoad; window.fetch=window.originalFetch; }")
    expect(viewer.locator('#result-title')).to_have_text('抽取结果')
    assert page.evaluate("document.getElementById('viewer').getState().loading") is False
    print('PASS viewer load retains previous result on failure, replacement and request races')


def source_only_layout(page):
    page.route("**/source-only-test", lambda route: route.fulfill(
        body=TEST_HTML.replace('id="viewer"', 'id="viewer" source-only'), content_type="text/html"))
    page.route("**/fixture.png*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.goto(page.base + "/source-only-test")
    page.wait_for_function("Boolean(customElements.get('adp-document-viewer'))")
    viewer = page.locator("adp-document-viewer")
    toolbar = viewer.locator("#source-toolbar")
    viewport = viewer.locator("#paper-scroll")
    page_input = viewer.locator("#source-page")
    expect(viewer.locator("#message")).to_be_hidden()
    expect(viewer.locator("#empty-upload")).to_be_hidden()
    expect(toolbar).to_be_hidden()
    expect(page_input).to_be_disabled()
    assert toolbar.evaluate("node => node.previousElementSibling.id") == "paper-scroll"

    data = result()
    data["pages"] = [
        {"page": number, "width": 800, "height": 1200,
         "preview": {"url": f"/fixture.png?page={number}", "mime": "image/png"},
         "markdown": "", "blocks": []}
        for number in (1, 2)
    ]
    page.evaluate("data => document.getElementById('viewer').show(data)", data)
    ready_page(viewer, 1, "img")
    expect(toolbar).to_be_visible()
    assert toolbar.evaluate("node => getComputedStyle(node).backgroundColor") == "rgb(242, 243, 245)"
    assert "assets/canvas-grid.png" in viewport.evaluate("node => getComputedStyle(node).backgroundImage")
    expect(viewer.locator("#source-filename")).to_have_text("fixture.png")
    expect(viewer.locator("#source-page-count")).to_have_text("/ 2")
    expect(viewer.get_by_role("button", name="上一页", exact=True)).to_be_disabled()
    expect(page_input).to_have_value("1")
    expect(viewer.locator(".paper-panel")).to_have_css("padding-top", "0px")
    expect(viewer.locator("#paper-scroll")).to_have_css("border-top-left-radius", "16px")
    expect(toolbar).to_have_css("border-bottom-left-radius", "16px")
    marker = viewer.locator(".marker").first
    assert "rgb(14, 94, 243)" in marker.evaluate("node => getComputedStyle(node).boxShadow")
    page.evaluate("document.getElementById('viewer').focusSource('source-0')")
    selected = viewer.locator(".marker.selected")
    expect(selected).to_have_count(1)
    assert "rgb(255, 125, 0)" in selected.evaluate("node => getComputedStyle(node).boxShadow")

    page_input.fill("2")
    page_input.press("Enter")
    ready_page(viewer, 2, "img")
    expect(page_input).to_have_value("2")
    expect(viewer.get_by_role("button", name="下一页", exact=True)).to_be_disabled()
    viewer.get_by_role("button", name="上一页", exact=True).click()
    expect(page_input).to_have_value("1")
    viewer.get_by_role("button", name="放大", exact=True).click()
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().zoom") == 1.25
    viewer.get_by_role("button", name="适应宽度", exact=True).click()
    settle_zoom(page)
    assert page.evaluate("document.getElementById('viewer').getState().zoom") == 1

    page.set_viewport_size({"width": 360, "height": 800})
    assert toolbar.evaluate("node => node.scrollWidth <= node.clientWidth")
    expect(viewer.get_by_role("button", name="适应宽度", exact=True)).to_be_visible()
    page.evaluate("document.getElementById('viewer').removeAttribute('source-only')")
    expect(viewer.locator(".paper-panel")).to_have_css("padding-top", "8px")
    assert toolbar.evaluate("node => node.previousElementSibling.id") == "paper-scroll"
    expect(viewer.locator(".result-panel")).to_be_visible()
    expect(page_input).to_be_visible()
    expect(viewer.locator("#zoom-reset")).to_be_hidden()
    assert toolbar.evaluate("node => getComputedStyle(node).backgroundColor") == "rgb(242, 243, 245)"
    assert "assets/canvas-grid.png" in viewport.evaluate("node => getComputedStyle(node).backgroundImage")
    assert "rgb(255, 125, 0)" in viewer.locator(".marker.selected").evaluate("node => getComputedStyle(node).boxShadow")
    print("PASS shared footer, pagination, zoom, markers, responsive layout and source-only toggle")


def markdown_render_checks(page):
    errors, external_requests = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: external_requests.append(request.url)
            if "unexpected-test.invalid" in request.url else None)
    page.route("**/unexpected-test.invalid/**", lambda route: route.abort())
    page.route("**/markdown-check", lambda route: route.fulfill(body=TEST_HTML, content_type="text/html"))
    page.route("**/fixture.png*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.goto(page.base + "/markdown-check")
    page.wait_for_function("Boolean(customElements.get('adp-document-viewer'))")
    data = result("parse")
    data["pages"][0]["blocks"] = [
        {"id": "html-table-block", "markdown": HTML_TABLE, "sources": [source(0)]},
        {"id": "gfm-table-block", "markdown": PIPE_TABLE, "sources": [source(1)]},
        {"id": "rich-block", "markdown": RICH_MARKDOWN, "sources": [source(2)]},
        {"id": "unsafe-block", "markdown": UNTRUSTED_MARKDOWN, "sources": [source(3)]},
    ]
    page.evaluate("""async data => {
      const viewer=document.getElementById('viewer');
      viewer.style.width='720px';
      await viewer.show(data);
    }""", data)
    viewer = page.locator("adp-document-viewer")
    ready_page(viewer, 1, "img")
    html_block = viewer.locator('[data-result-id="html-table-block"]')
    table = html_block.locator("table")
    expect(table).to_have_count(1)
    expect(table.locator("thead tr")).to_have_count(2)
    expect(table.locator("tbody tr")).to_have_count(2)
    expect(table.locator("th").first).to_have_attribute("rowspan", "2")
    expect(table.locator("th").nth(1)).to_have_attribute("colspan", "2")
    expect(table.locator("th").first.locator("br")).to_have_count(1)
    expect(table.locator("tbody td").nth(1)).to_contain_text("电阻")
    expect(table.locator("tbody td").nth(1).locator("br")).to_have_count(1)
    expect(table.locator("tbody td").nth(1).locator("sup")).to_have_text("2")
    expect(table.locator("tbody td").nth(1).locator("sub")).to_have_text("n")
    assert [table.locator("tbody tr").first.locator("td").nth(i).evaluate(
        "node => getComputedStyle(node).textAlign") for i in range(3)] == ["left", "center", "right"]
    expect(table.locator("tbody td[colspan='2']")).to_have_text("合计")
    region = html_block.locator('.markdown-table-scroll')
    expect(region).to_have_attribute("role", "region")
    expect(region).to_have_attribute("tabindex", "0")
    assert region.evaluate("node => getComputedStyle(node).overflowX") in ("auto", "scroll")
    assert region.evaluate("node => node.scrollWidth > node.clientWidth")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    region.focus()
    region.press("ArrowRight")
    page.wait_for_timeout(250)
    assert region.evaluate("node => node.scrollLeft > 0")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    region.evaluate("node => { node.scrollLeft = 0; }")
    table.locator("tbody td").first.click()
    expect(viewer.locator('.marker.selected[data-source-id="source-0"]')).to_have_count(1)
    viewer.locator('.marker[data-source-id="source-1"]').click()
    expect(viewer.locator('[data-result-id="gfm-table-block"].selected')).to_have_count(1)
    gfm = viewer.locator('[data-result-id="gfm-table-block"] table')
    expect(gfm.locator("thead th")).to_have_count(3)
    for row in (gfm.locator("thead tr"), gfm.locator("tbody tr")):
        assert [row.locator("th,td").nth(i).evaluate("node => getComputedStyle(node).textAlign")
                for i in range(3)] == ["left", "center", "right"]
    expect(gfm.locator("tbody td").nth(1).locator("strong")).to_have_text("中文货物")
    rich = viewer.locator('[data-result-id="rich-block"]')
    expect(rich.locator("strong")).to_have_text("加粗")
    expect(rich.locator("em")).to_have_text("强调")
    expect(rich.locator("code")).to_have_text("行内代码")
    expect(rich.locator("li")).to_have_count(2)
    assert_safe_markdown(page, viewer.locator("#result"))
    assert not errors, errors
    assert not external_requests, external_requests
    print("PASS HTML and GFM Markdown tables, rich text, safe content and bidirectional linking")


def markdown_image_checks(page):
    errors, external_requests, local_images = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: external_requests.append(request.url)
            if "unexpected-test.invalid" in request.url else None)
    page.on("request", lambda request: local_images.append(request.url)
            if "/picture-one" in request.url or "/embedded-image" in request.url else None)
    page.route("**/unexpected-test.invalid/**", lambda route: route.abort())
    page.route("**/markdown-image-check", lambda route: route.fulfill(body=TEST_HTML, content_type="text/html"))
    page.route("**/fixture.png*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.route("**/picture-one*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.route("**/embedded-image*", lambda route: route.fulfill(body=page_image(), content_type="image/png"))
    page.route("**/missing-image*", lambda route: route.fulfill(status=404, body="missing"))
    page.goto(page.base + "/markdown-image-check")
    page.wait_for_function("Boolean(customElements.get('adp-document-viewer'))")
    data = result("parse")
    data["pages"][0]["blocks"] = [
        {"id": "picture", "kind": "image", "image": {"url": "/picture-one", "alt": "图片"},
         "markdown": "https://adp.example/file/source", "sources": [source(0)]},
        {"id": "plain-link", "markdown": "https://example.com/file/123", "sources": [source(1)]},
        {"id": "markdown-image", "markdown": "![商品图片](/embedded-image?format=markdown)", "sources": [source(2)]},
        {"id": "html-image", "markdown": '<img src="/embedded-image?format=html" alt="商品图" '
         'onerror="window.__markdownXss=1">', "sources": [source(3)]},
        {"id": "broken-image", "kind": "image", "image": {"url": "/missing-image", "alt": "图片"},
         "sources": [source(4)]},
        {"id": "external-picture", "kind": "image", "image": {"url": "https://unexpected-test.invalid/picture"},
         "sources": [source(5)]},
        {"id": "unsafe-image", "markdown": '<img src="https://unexpected-test.invalid/tracker" '
         'onerror="window.__markdownXss=2"><img src="javascript:window.__markdownXss=3">'
         '<script>window.__markdownXss=4</script>', "sources": [source(6)]},
    ]
    page.evaluate("data => document.getElementById('viewer').show(data)", data)
    viewer = page.locator("adp-document-viewer")
    ready_page(viewer, 1, "img")
    picture_block = viewer.locator('[data-result-id="picture"]')
    picture = picture_block.locator("img")
    expect(picture).to_have_count(1)
    expect(picture).to_be_visible()
    expect(picture).to_have_js_property("complete", True)
    assert picture.evaluate("node => node.complete && node.naturalWidth > 0")
    picture.click()
    expect(viewer.locator('.marker.selected[data-source-id="source-0"]')).to_have_count(1)
    viewer.locator('.marker[data-source-id="source-2"]').click()
    expect(viewer.locator('[data-result-id="markdown-image"].selected')).to_have_count(1)
    plain = viewer.locator('[data-result-id="plain-link"]')
    expect(plain.locator("a")).to_have_attribute("href", "https://example.com/file/123")
    expect(plain.locator("img")).to_have_count(0)
    for block_id in ("markdown-image", "html-image"):
        image = viewer.locator(f'[data-result-id="{block_id}"] img')
        expect(image).to_be_visible()
        expect(image).to_have_js_property("complete", True)
        assert image.evaluate("node => node.complete && node.naturalWidth > 0")
        assert image.get_attribute("onerror") is None
    broken = viewer.locator('[data-result-id="broken-image"]')
    expect(broken.locator(".markdown-image-unavailable")).to_be_visible()
    expect(viewer.locator('[data-result-id="external-picture"] img')).to_have_count(0)
    assert not page.evaluate("window.__markdownXss")
    assert not errors, errors
    assert not external_requests, external_requests
    assert any("/picture-one" in url for url in local_images)
    assert sum("/embedded-image" in url for url in local_images) >= 2
    print("PASS picture blocks, Markdown/HTML images, safe URLs and bidirectional linking")


def main():
    browser_path = os.environ.get("ADP_TEST_BROWSER")
    if not browser_path:
        browser_path = shutil.which("google-chrome") or shutil.which("chromium")
    if not browser_path and os.name == "nt":
        browser_path = r"C:/Program Files/Google/Chrome/Application/chrome.exe"
    with local_server() as base, sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=browser_path, headless=True)
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 1000})
            page.base = base
            checks(page)
            empty_state_checks(page)
            retained_result_checks(page)
            source_only_layout(page)
            markdown_render_checks(page)
            markdown_image_checks(page)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
