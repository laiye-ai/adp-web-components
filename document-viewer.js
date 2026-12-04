import { renderMarkdown, renderDocumentImage } from "./markdown.js";

/*
 * Zoom and empty-state glyphs from @arco-design/web-react.
 *
 * MIT License
 *
 * Copyright (c) 2021 Bytedance, Inc. and its affiliates.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

const template = document.createElement("template");
template.innerHTML = `
  <link rel="stylesheet" href="VIEWER_CSS">
  <section class="layout" data-state="empty" aria-label="文档查看">
    <span id="processing-announcement" class="visually-hidden" role="status" aria-live="polite"></span>
    <section id="source-panel" class="paper-panel" part="source-panel" aria-label="原文">
      <div id="processing-overlay" class="processing-overlay" part="processing-overlay" role="status" aria-live="polite" hidden>
        <svg class="processing-spinner" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
          <path d="M42 24c0 9.941-8.059 18-18 18S6 33.941 6 24 14.059 6 24 6"/>
        </svg>
        <span id="processing-message">正在处理文档…</span>
      </div>
      <div id="paper-scroll" part="source-viewport" tabindex="0" aria-label="页面预览">
        <div id="paper"></div>
        <button type="button" id="empty-upload" class="empty-upload" part="upload-area">
          <svg width="40" height="35" viewBox="0 0 40 35" fill="none" aria-hidden="true" focusable="false">
            <path d="M4.95681 3.79166C3.22295 3.79166 1.81738 5.0322 1.81738 6.56249V29.8958C1.81738 30.625 2.47846 30.9874 3.222 30.9874L7.43544 30.9859V30.9896H33.0464C33.6371 30.9896 34.1457 30.6216 34.2616 30.1103L37.5662 15.527C37.639 15.2057 37.5448 14.8725 37.3094 14.6191C37.074 14.3657 36.7223 14.2187 36.351 14.2187H34.1204V10.9375C34.1204 9.40718 32.7148 8.16666 30.981 8.16666H20.5243L16.8394 4.26391C16.5568 3.96467 16.1383 3.79166 15.6969 3.79166H4.95681ZM4.79157 6.56249C4.79157 6.48195 4.86555 6.41666 4.95681 6.41666H15.0004L18.6853 10.3194C18.9679 10.6186 19.3864 10.7917 19.8278 10.7917H30.981C31.0722 10.7917 31.1462 10.8569 31.1462 10.9375V14H7.4353C6.75292 14 6.1581 14.4099 5.9926 14.9942L4.79157 19.2342V6.56249Z" fill="#6D788F"/>
          </svg>
          <span class="empty-upload-label">拖拽或点击上传文档</span>
          <span id="upload-hint" class="empty-upload-hint" aria-live="polite"></span>
        </button>
        <p id="message" role="status" hidden></p>
      </div>
      <header id="source-toolbar" class="toolbar source-toolbar" part="toolbar">
        <slot name="toolbar">
        <h2 class="source-heading">原文</h2>
        <span id="source-filename" class="source-filename"></span>
        <div class="controls" part="controls">
          <button type="button" id="previous" part="button previous-button" aria-label="上一页">‹</button>
          <span id="page" part="page-indicator" aria-live="polite">—</span>
          <span class="source-pagination">
            <input id="source-page" type="number" min="1" inputmode="numeric" aria-label="跳转到页码">
            <span id="source-page-count" aria-hidden="true"></span>
          </span>
          <button type="button" id="next" part="button next-button" aria-label="下一页">›</button>
          <span class="separator" aria-hidden="true"></span>
          <button type="button" id="zoom-out" part="button zoom-out-button" aria-label="缩小">
            <span class="control-text">−</span>
            <svg class="source-control-icon" viewBox="0 0 48 48" fill="none" stroke="currentColor"
              stroke-width="4" aria-hidden="true" focusable="false">
              <path d="M32.607 32.607A14.953 14.953 0 0 0 37 22c0-8.284-6.716-15-15-15-8.284 0-15 6.716-15 15 0 8.284 6.716 15 15 15 4.142 0 7.892-1.679 10.607-4.393Zm0 0L41.5 41.5M29 22H15"/>
            </svg>
          </button>
          <button type="button" id="zoom-reset" part="button zoom-reset-button" aria-label="重置缩放">100%</button>
          <button type="button" id="zoom-in" part="button zoom-in-button" aria-label="放大">
            <span class="control-text">+</span>
            <svg class="source-control-icon" viewBox="0 0 48 48" fill="none" stroke="currentColor"
              stroke-width="4" aria-hidden="true" focusable="false">
              <path d="M32.607 32.607A14.953 14.953 0 0 0 37 22c0-8.284-6.716-15-15-15-8.284 0-15 6.716-15 15 0 8.284 6.716 15 15 15 4.142 0 7.892-1.679 10.607-4.393Zm0 0L41.5 41.5M29 22H15m7 7V15"/>
            </svg>
          </button>
          <button type="button" id="zoom-fit" part="button fit-width-button" aria-label="适应宽度" title="适应宽度（0）">
            <span class="control-text">适宽</span>
            <svg class="source-control-icon" viewBox="0 0 17 16" width="17" height="16" fill="none"
              aria-hidden="true" focusable="false">
              <path d="M2.49995 1.19995C2.94178 1.19995 3.29995 1.55812 3.29995 1.99995V14C3.29995 14.4418 2.94178 14.8 2.49995 14.8C2.05812 14.8 1.69995 14.4418 1.69995 14V1.99995C1.69995 1.55812 2.05812 1.19995 2.49995 1.19995ZM14.5 1.19995C14.9418 1.19995 15.3 1.55812 15.3 1.99995V14C15.3 14.4418 14.9418 14.8 14.5 14.8C14.0581 14.8 13.7 14.4418 13.7 14V1.99995C13.7 1.55812 14.0581 1.19995 14.5 1.19995ZM6.7323 5.7676C7.04472 6.08002 7.04472 6.58655 6.7323 6.89897L6.43132 7.19995H10.5686L10.2676 6.89897C9.95518 6.58655 9.95518 6.08002 10.2676 5.7676C10.58 5.45518 11.0866 5.45518 11.399 5.7676L13.0656 7.43427C13.3781 7.74669 13.3781 8.25322 13.0656 8.56564L11.399 10.2323C11.0866 10.5447 10.58 10.5447 10.2676 10.2323C9.95518 9.91988 9.95518 9.41335 10.2676 9.10093L10.5686 8.79995H6.43132L6.7323 9.10093C7.04472 9.41335 7.04472 9.91988 6.7323 10.2323C6.41988 10.5447 5.91335 10.5447 5.60093 10.2323L3.93427 8.56564C3.78424 8.41561 3.69995 8.21212 3.69995 7.99995C3.69995 7.78778 3.78424 7.58429 3.93427 7.43427L5.60093 5.7676C5.91335 5.45518 6.41988 5.45518 6.7323 5.7676Z" fill="#6D788F"/>
            </svg>
          </button>
        </div>
        </slot>
      </header>
    </section>
    <div id="splitter" class="splitter" part="splitter" role="separator" aria-label="调整原文与结果栏宽度"
      aria-controls="source-panel" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100"
      aria-valuenow="58" tabindex="0"></div>
    <section id="result-panel" class="result-panel" part="result-panel" aria-label="识别结果">
      <header class="toolbar">
        <h2 id="result-title">识别结果</h2>
        <slot name="actions"></slot>
      </header>
      <p id="selection-status" aria-live="polite"></p>
      <p id="processing-result-message" class="processing-result-message" hidden></p>
      <div id="result-empty" class="result-empty" role="status">
        <svg width="40" height="40" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="4" aria-hidden="true" focusable="false">
          <path d="M24 5v6m7 1 4-4m-18 4-4-4m28.5 22H28s-1 3-4 3-4-3-4-3H6.5M40 41H8a2 2 0 0 1-2-2v-8.46a2 2 0 0 1 .272-1.007l6.15-10.54A2 2 0 0 1 14.148 18H33.85a2 2 0 0 1 1.728.992l6.149 10.541A2 2 0 0 1 42 30.541V39a2 2 0 0 1-2 2Z"/>
        </svg>
        <span id="result-empty-text">请先上传文档</span>
      </div>
      <div id="result" part="result-viewport"></div>
    </section>
  </section>
`;
template.content.querySelector("link").href = new URL("./viewer.css", import.meta.url).href;
// Resolve the tile as a module asset so bundlers retain it alongside the stylesheet.
template.content.querySelector("#paper-scroll").style.setProperty(
  "--adp-canvas-grid-image", `url("${new URL("./assets/canvas-grid.png", import.meta.url).href}")`,
);

const sameOrigin = (value) => {
  const url = new URL(value, location.href);
  if (url.origin !== location.origin) throw new Error("查看组件需要同源地址。");
  return url;
};

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

const pdfLibraries = new Map();
export function loadBrowserPdf(baseUrl = new URL("./node_modules/pdfjs-dist/", import.meta.url)) {
  const base = sameOrigin(baseUrl);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  if (pdfLibraries.has(base.href)) return pdfLibraries.get(base.href);
  const library = import(new URL("build/pdf.mjs", base)).then((pdf) => {
    pdf.GlobalWorkerOptions.workerSrc = new URL("build/pdf.worker.mjs", base).href;
    return {
      getDocument(url) {
        return pdf.getDocument({
          url, isEvalSupported: false,
          cMapUrl: new URL("cmaps/", base).href, cMapPacked: true,
          standardFontDataUrl: new URL("standard_fonts/", base).href,
          wasmUrl: new URL("wasm/", base).href,
        });
      },
    };
  });
  pdfLibraries.set(base.href, library);
  library.catch(() => pdfLibraries.delete(base.href));
  return library;
}

export class AdpDocumentViewer extends HTMLElement {
  static observedAttributes = ["upload-hint", "empty-result-title"];

  constructor() {
    super();
    this.attachShadow({ mode: "open" }).append(template.content.cloneNode(true));
    this.page = 1;
    this.zoom = 1;
    this.pages = [];
    this.targets = [];
    this.documentVersion = 0;
    this.renderVersion = 0;
    this.selectionVersion = 0;
    this.renderedPage = null;
    this.zoomTarget = 1;
    this.loading = false;
    this.processing = false;
    this.processingPreviousResult = null;
    this.pageViews = new Map();
    this.renderQueue = [];
    this.renderingPages = 0;
    this.ui = Object.fromEntries([
      "previous", "next", "page", "zoom-in", "zoom-out", "zoom-reset", "zoom-fit", "paper-scroll",
      "paper", "result", "result-title", "message", "selection-status", "source-toolbar", "source-filename",
      "source-page", "source-page-count", "empty-upload", "upload-hint", "result-empty", "result-empty-text",
      "processing-overlay", "processing-message", "processing-result-message", "processing-announcement",
      "source-panel", "result-panel", "splitter",
    ].map((id) => [id, this.shadowRoot.getElementById(id)]));
    this.ui.previous.addEventListener("click", () => this.previousPage());
    this.ui.next.addEventListener("click", () => this.nextPage());
    const sourcePage = this.ui["source-page"];
    sourcePage.addEventListener("change", () => {
      const page = sourcePage.valueAsNumber;
      if (page !== this.page && this.pages.includes(page)) void this.goToPage(page);
      else sourcePage.value = this.pages.includes(this.page) ? String(this.page) : "";
    });
    sourcePage.addEventListener("keydown", (event) => {
      if (event.key === "Enter") sourcePage.blur();
    });
    this.ui["zoom-in"].addEventListener("click", () => this.zoomIn());
    this.ui["zoom-out"].addEventListener("click", () => this.zoomOut());
    this.ui["zoom-reset"].addEventListener("click", () => this.resetZoom());
    this.ui["zoom-fit"].addEventListener("click", () => this.fitWidth());
    this.bindSplitter();
    const upload = this.ui["empty-upload"];
    upload.addEventListener("click", () => {
      this.dispatchEvent(new CustomEvent("uploadrequest", { bubbles: true, composed: true }));
    });
    upload.addEventListener("dragover", event => {
      if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      upload.classList.add("dragging");
    });
    upload.addEventListener("dragleave", event => {
      if (!event.relatedTarget || !upload.contains(event.relatedTarget)) upload.classList.remove("dragging");
    });
    upload.addEventListener("drop", event => {
      event.preventDefault();
      upload.classList.remove("dragging");
      const files = Array.from(event.dataTransfer?.files || []);
      if (files.length) this.dispatchEvent(new CustomEvent("filesdrop", { detail: { files }, bubbles: true, composed: true }));
    });
    this.ui["paper-scroll"].title = "滚轮上下浏览，Ctrl / ⌘ + 滚轮缩放，拖动平移";
    this.ui["zoom-in"].title = "放大（+）";
    this.ui["zoom-out"].title = "缩小（−）";
    this.ui["zoom-reset"].title = "恢复适应宽度（0）";
    const viewport = this.ui["paper-scroll"];
    viewport.addEventListener("wheel", (event) => this.onWheel(event), { passive: false });
    viewport.addEventListener("pointerdown", (event) => this.startPan(event));
    viewport.addEventListener("pointermove", (event) => this.movePan(event));
    viewport.addEventListener("pointerup", (event) => this.endPan(event));
    viewport.addEventListener("pointercancel", (event) => this.endPan(event));
    viewport.addEventListener("lostpointercapture", (event) => this.endPan(event));
    viewport.addEventListener("keydown", (event) => this.onKeydown(event));
    viewport.addEventListener("scroll", () => {
      if (this.scrollFrame) return;
      this.scrollFrame = requestAnimationFrame(() => {
        this.scrollFrame = null;
        this.updateCurrentPage();
      });
    }, { passive: true });
    viewport.addEventListener("click", (event) => {
      if (!this.suppressPanClick || event.detail === 0) return;
      this.suppressPanClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    this.updateToolbar();
  }

  attributeChangedCallback(name, _previous, value) {
    if (name === "upload-hint") this.ui["upload-hint"].textContent = value || "";
    if (name === "empty-result-title" && this.shadowRoot.querySelector(".layout").dataset.state === "empty") {
      this.ui["result-title"].textContent = value || "识别结果";
    }
  }

  setViewState(state) {
    this.shadowRoot.querySelector(".layout").dataset.state = state;
    this.ui.message.hidden = state !== "loading" && state !== "error";
    this.ui["result-empty"].hidden = state === "ready";
    this.ui["result-empty-text"].textContent = state === "loading" ? "正在读取结果…" :
      state === "error" ? "读取失败，请重试" : "请先上传文档";
    this.syncProcessingResultMessage();
  }

  syncProcessingResultMessage() {
    const resultMessage = this.ui["processing-result-message"];
    resultMessage.hidden = !this.processing;
    resultMessage.textContent = this.lastResult && this.lastResult === this.processingPreviousResult ?
      "正在处理，暂时显示上次结果。" : "正在处理文档…";
  }

  /** Show host-managed document processing without clearing the current view. */
  setProcessing(active, message = "正在处理文档…") {
    if (active && !this.processing) this.processingPreviousResult = this.lastResult;
    else if (!active) this.processingPreviousResult = null;
    this.processing = Boolean(active);
    const overlay = this.ui["processing-overlay"];
    overlay.hidden = !this.processing;
    this.ui["processing-message"].textContent = String(message || "正在处理文档…");
    this.ui["processing-announcement"].textContent = this.processing ? this.ui["processing-message"].textContent : "";
    const panel = this.shadowRoot.querySelector(".paper-panel");
    panel.setAttribute("aria-busy", String(this.processing));
    this.ui["paper-scroll"].inert = this.processing;
    this.ui["source-toolbar"].inert = this.processing;
    this.ui.result.inert = this.processing;
    this.syncProcessingResultMessage();
    if (this.processing) {
      this.selectionVersion += 1;
      this.cancelInteractions();
    }
    this.shadowRoot.querySelector(".layout").toggleAttribute("data-processing", this.processing);
    this.updateToolbar();
  }

  connectedCallback() {
    this.resizeObserver = new ResizeObserver(() => {
      const source = this.ui["source-panel"].offsetWidth;
      const result = this.ui["result-panel"].offsetWidth;
      const minimum = Math.min(280, (source + result) * .43);
      if (this.ui.splitter.offsetWidth && (source + 1 < minimum || result + 1 < minimum)) this.resizeSource(source);
      else this.syncSplitter();
      if (!this.canZoom()) return;
      this.applyZoom(this.zoom);
    });
    this.resizeObserver.observe(this.ui["paper-scroll"]);
    this.resizeObserver.observe(this.shadowRoot.querySelector(".layout"));
    if (this.lastResult && !this.pageViews.size) void this.show(this.lastResult);
  }

  disconnectedCallback() {
    this.request?.abort();
    this.loadingPdf?.destroy().catch(() => {});
    this.pdf = null;
    this.cancelInteractions();
    this.resizeObserver?.disconnect();
    this.clearPages();
    this.documentVersion += 1;
    this.renderVersion += 1;
    this.selectionVersion += 1;
    this.renderedPage = null;
  }

  bindSplitter() {
    const splitter = this.ui.splitter;
    splitter.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      splitter.focus({ preventScroll: true });
      splitter.setPointerCapture(event.pointerId);
      splitter.dataset.dragging = "";
      event.preventDefault();
    });
    splitter.addEventListener("pointermove", event => {
      if (!splitter.hasPointerCapture(event.pointerId)) return;
      this.resizeSource(event.clientX - this.ui["source-panel"].getBoundingClientRect().left - splitter.offsetWidth / 2);
    });
    splitter.addEventListener("lostpointercapture", () => { delete splitter.dataset.dragging; });
    splitter.addEventListener("keydown", event => {
      const source = this.ui["source-panel"].offsetWidth;
      const widths = { ArrowLeft: source - 24, ArrowRight: source + 24, Home: 0, End: Infinity };
      if (!Object.hasOwn(widths, event.key)) return;
      event.preventDefault();
      this.resizeSource(widths[event.key]);
    });
  }

  resizeSource(requested) {
    const source = this.ui["source-panel"].offsetWidth;
    const result = this.ui["result-panel"].offsetWidth;
    const divider = this.ui.splitter.offsetWidth;
    if (!source || !result || !divider) return;
    const total = source + result;
    const minimum = Math.min(280, total * .43);
    const width = Math.min(total - minimum, Math.max(minimum, requested));
    const percent = (total - width) / (total + divider) * 100;
    this.shadowRoot.querySelector(".layout").style.setProperty("--result-pane-width", percent + "%");
    this.syncSplitter();
  }

  syncSplitter() {
    const source = this.ui["source-panel"].offsetWidth;
    const result = this.ui["result-panel"].offsetWidth;
    if (source && result && this.ui.splitter.offsetWidth) {
      const total = source + result;
      const minimum = Math.min(280, total * .43);
      const minPercent = Math.round(minimum * 100 / total);
      this.ui.splitter.setAttribute("aria-valuemin", String(minPercent));
      this.ui.splitter.setAttribute("aria-valuemax", String(100 - minPercent));
      this.ui.splitter.setAttribute("aria-valuenow", String(Math.round(source * 100 / total)));
    }
  }

  async load(ref) {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    const previousResult = this.lastResult;
    if (previousResult) {
      this.loading = true;
      this.ui.message.hidden = true;
      this.ui.message.classList.remove("retained-error");
      this.updateToolbar();
    } else {
      this.reset({ loading: true });
      this.ui.message.textContent = "正在读取结果…";
    }
    try {
      const endpoint = sameOrigin(this.getAttribute("endpoint") || "/adp-sdk");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        signal: request.signal,
        body: JSON.stringify({ version: 1, action: "viewer.result", ref }),
      });
      const result = await response.json();
      if (!response.ok || result.error) {
        throw new Error(result.error?.message || result.message || "读取结果失败（" + response.status + "）");
      }
      if (!request.signal.aborted) await this.show(result.data ?? result);
    } catch (error) {
      if (request.signal.aborted) return;
      if (!previousResult || this.lastResult !== previousResult) {
        this.ui.message.textContent = error.message || "读取结果失败。";
        this.setViewState("error");
      } else if (!this.processing) {
        this.ui.message.textContent = (error.message || "读取结果失败。") + " 当前仍显示上次结果。";
        this.ui.message.classList.add("retained-error");
        this.ui.message.hidden = false;
      }
      this.dispatchEvent(new CustomEvent("viewererror", { detail: error }));
      throw error;
    } finally {
      if (this.request === request) {
        this.loading = false;
        this.updateToolbar();
      }
    }
  }

  reset({ loading = false } = {}) {
    this.cancelInteractions();
    this.clearPages();
    this.loadingPdf?.destroy().catch(() => {});
    this.loadingPdf = null;
    this.pdf = null;
    this.preview = null;
    this.lastResult = null;
    this.page = 1;
    this.pages = [];
    this.pageData = [];
    this.targets = [];
    this.active = null;
    this.zoom = 1;
    this.zoomTarget = 1;
    this.loading = loading;
    this.renderedPage = null;
    this.documentVersion += 1;
    this.renderVersion += 1;
    this.selectionVersion += 1;
    this.ui["result-title"].textContent = this.getAttribute("empty-result-title") || "识别结果";
    this.ui["selection-status"].textContent = "";
    this.ui.result.replaceChildren();
    this.ui.paper.replaceChildren();
    this.ui.paper.style.width = "";
    this.ui.paper.classList.remove("page-enter");
    this.ui["paper-scroll"].classList.remove("is-pan-ready");
    this.ui["paper-scroll"].scrollTo({ left: 0, top: 0, behavior: "instant" });
    this.ui.result.scrollTo({ left: 0, top: 0, behavior: "instant" });
    this.ui.message.classList.remove("retained-error");
    this.ui.message.textContent = loading ? "正在读取结果…" : "";
    this.setViewState(loading ? "loading" : "empty");
    this.updateToolbar();
  }

  async show(result) {
    this.reset({ loading: true });
    this.lastResult = result;
    this.syncProcessingResultMessage();
    const revision = this.documentVersion;
    try {
      this.shadowRoot.querySelector(".layout").dataset.kind = result.kind === "parse" ? "parse" : "extract";
      this.preview = result.preview?.url ? { ...result.preview, url: sameOrigin(result.preview.url).href } : null;
      this.pageData = Array.isArray(result.pages) ? result.pages : [];
      if (result.kind === "parse") this.drawParsed();
      else this.drawExtracted(result.fields ?? []);
      this.pages = [...new Set([
        1,
        ...this.pageData.map((page) => Number(page.page)),
        ...this.targets.flatMap((target) => target.sources.map((source) => Number(source.page))),
      ])].filter((page) => Number.isInteger(page) && page > 0).sort((a, b) => a - b);
      const hasPageImages = this.pageData.length > 0 && this.pageData.every(page =>
        page.preview?.url && page.preview.mime?.startsWith("image/"));
      if (this.preview?.mime === "application/pdf" && !hasPageImages) {
        try {
          const pdf = await (this.pdfLoader ? this.pdfLoader() : loadBrowserPdf(this.getAttribute("pdf-base") || undefined));
          if (revision !== this.documentVersion) return;
          this.loadingPdf = pdf.getDocument(this.preview.url);
          const document = await this.loadingPdf.promise;
          if (revision !== this.documentVersion) return;
          this.pdf = document;
          this.pages = Array.from({ length: this.pdf.numPages }, (_, index) => index + 1);
          const firstPage = await this.pdf.getPage(1);
          if (revision !== this.documentVersion) return;
          const size = firstPage.getViewport({ scale: 1 });
          this.defaultPageRatio = size.width / size.height;
        } catch {
          if (revision !== this.documentVersion) return;
        }
      }
      if (revision !== this.documentVersion) return;
      this.mountPages();
      await this.drawPage();
    } catch (error) {
      if (revision === this.documentVersion) {
        this.ui.message.textContent = error.message || "读取结果失败。";
        this.setViewState("error");
      }
      throw error;
    } finally {
      if (revision === this.documentVersion) {
        this.loading = false;
        this.updateToolbar();
      }
    }
  }

  registerTarget(display, id, sources) {
    if (!Array.isArray(sources) || !sources.length) return;
    const target = { id, sources, display, index: -1 };
    this.targets.push(target);
    display.tabIndex = 0;
    display.classList.add("locatable");
    const select = () => this.select(target, (target.index + 1) % sources.length, false);
    display.addEventListener("click", (event) => {
      if (!event.target.closest("a, button")) select();
    });
    display.addEventListener("keydown", (event) => {
      if (event.target !== display || !["Enter", " "].includes(event.key)) return;
      event.preventDefault();
      select();
    });
    display.dataset.resultId = id;
    display.title = sources.length > 1 ? "点击查看原文，再次点击切换来源" : "点击查看对应原文";
  }

  drawParsed() {
    this.ui["result-title"].textContent = "Markdown";
    for (const page of this.pageData) {
      const group = element("section", undefined, "result-group");
      group.append(element("h3", "第 " + page.page + " 页"));
      for (const block of page.blocks ?? []) {
        const article = element("article", undefined, "result-item");
        article.setAttribute("part", "result-item markdown-block");
        if (block.kind === "image") {
          article.classList.add("picture-block");
          if (block.layoutLabel === "header_image" || block.layoutLabel === "footer_image") article.classList.add("compact-picture");
          article.append(renderDocumentImage(block.image?.url, block.image?.alt));
        } else article.append(renderMarkdown(block.markdown, { imageMap: page.imageMap }));
        this.registerTarget(article, block.id, block.sources);
        group.append(article);
      }
      if (!page.blocks?.length) group.append(renderMarkdown(page.markdown, { imageMap: page.imageMap }));
      else if (page.markdown) {
        const full = element("details", undefined, "full-page");
        full.append(element("summary", "查看本页完整 Markdown"), renderMarkdown(page.markdown, { imageMap: page.imageMap }));
        group.append(full);
      }
      this.ui.result.append(group);
    }
    if (!this.pageData.length) this.ui.result.append(element("p", "没有可显示的解析文本。", "empty"));
  }

  drawExtracted(fields) {
    this.ui["result-title"].textContent = "抽取结果";
    for (const field of fields) {
      const group = element("section", undefined, "result-group field");
      const heading = element("h3", field.name);
      heading.setAttribute("part", "field-heading");
      group.append(heading);
      const firstTarget = this.targets.length;
      this.appendValues(group, field.values);
      if (field.rows?.length) this.appendRows(group, field.rows);
      if (!field.values?.length && !field.rows?.length) group.append(element("p", "—", "empty"));
      const fieldTargets = this.targets.slice(firstTarget);
      if (fieldTargets.length) {
        heading.classList.add("field-heading");
        heading.tabIndex = 0;
        heading.title = "点击查看该字段的原文";
        const select = () => {
          const target = fieldTargets.includes(this.active?.target) ? this.active.target : fieldTargets[0];
          void this.select(target, (target.index + 1) % target.sources.length, false);
        };
        heading.addEventListener("click", select);
        heading.addEventListener("keydown", event => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          select();
        });
      }
      this.ui.result.append(group);
    }
    if (!fields.length) this.ui.result.append(element("p", "没有可显示的抽取字段。", "empty"));
  }

  appendValues(container, values = []) {
    for (const value of values) {
      const display = element("div", value.text === "" || value.text == null ? "—" : value.text, "result-item extracted-value");
      display.setAttribute("part", "result-item field-value");
      this.registerTarget(display, value.id, value.sources);
      container.append(display);
    }
  }

  appendRows(container, rows) {
    const labels = [...new Set(rows.flatMap((row) => row.cells.map((cell) => cell.name)))];
    const table = element("table");
    const header = table.createTHead().insertRow();
    labels.forEach((label) => header.append(element("th", label)));
    const body = table.createTBody();
    for (const row of rows) {
      const line = body.insertRow();
      for (const label of labels) {
        const cell = row.cells.find((candidate) => candidate.name === label);
        this.appendValues(line.insertCell(), cell?.values);
      }
    }
    const wrap = element("div", undefined, "table-wrap");
    wrap.append(table);
    container.append(wrap);
  }

  updateToolbar() {
    const index = this.pages.indexOf(this.page);
    this.ui.previous.disabled = this.processing || index <= 0;
    this.ui.next.disabled = this.processing || index < 0 || index >= this.pages.length - 1;
    this.ui.page.textContent = this.pages.length ? "第 " + this.page + " 页" : "—";
    const filename = this.preview?.name || "";
    const sourceFilename = this.ui["source-filename"];
    if (sourceFilename.textContent !== filename) {
      sourceFilename.textContent = filename;
      sourceFilename.title = filename;
    }
    const sourcePage = this.ui["source-page"];
    if (index < 0 || this.shadowRoot.activeElement !== sourcePage) {
      sourcePage.value = index < 0 ? "" : String(this.page);
    }
    sourcePage.max = String(this.pages.at(-1) ?? 1);
    sourcePage.disabled = this.processing || index < 0;
    this.ui["source-page-count"].textContent = "/  " + this.pages.length;
    const canZoom = !this.processing && this.canZoom();
    this.ui["zoom-in"].disabled = !canZoom || this.zoomTarget >= MAX_ZOOM;
    this.ui["zoom-out"].disabled = !canZoom || this.zoomTarget <= MIN_ZOOM;
    this.ui["zoom-reset"].disabled = !canZoom;
    this.ui["zoom-fit"].disabled = !canZoom;
    this.ui["zoom-reset"].textContent = Math.round(this.zoom * 100) + "%";
    const state = this.getState();
    const signature = JSON.stringify(state);
    if (signature !== this.stateSignature) {
      this.stateSignature = signature;
      this.dispatchEvent(new CustomEvent("viewchange", { detail: state, bubbles: true, composed: true }));
    }
  }

  getState() {
    const index = this.pages.indexOf(this.page);
    return {
      page: index >= 0 ? this.page : null,
      pageCount: this.pages.length, pages: [...this.pages],
      zoom: this.zoom, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM,
      canPrevious: !this.processing && index > 0,
      canNext: !this.processing && index >= 0 && index < this.pages.length - 1,
      canZoom: !this.processing && this.canZoom(), loading: this.loading || this.processing,
    };
  }

  previousPage() { return this.navigate(-1); }

  nextPage() { return this.navigate(1); }

  navigate(change) {
    const nextPage = this.pages[this.pages.indexOf(this.page) + change];
    return this.goToPage(nextPage);
  }

  async goToPage(pageNumber) {
    if (this.processing || !Number.isInteger(pageNumber) || !this.pages.includes(pageNumber)) return false;
    this.cancelInteractions();
    this.selectionVersion += 1;
    const revision = this.documentVersion;
    this.page = pageNumber;
    this.scrollTargetPage = pageNumber;
    this.updateToolbar();
    this.scrollToPage(pageNumber);
    await this.drawPage();
    return revision === this.documentVersion;
  }

  canZoom() {
    return this.pageViews.size > 0 && Boolean(this.pdf ||
      [...this.pageViews.values()].some(view => view.preview?.mime.startsWith("image/")));
  }

  reduceMotion() {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  availableWidth() {
    const viewport = this.ui["paper-scroll"];
    const style = getComputedStyle(viewport);
    return Math.max(1, viewport.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
  }

  cancelInteractions() {
    cancelAnimationFrame(this.zoomFrame);
    this.zoomFrame = null;
    this.zoomTarget = this.zoom;
    this.endPan();
    clearTimeout(this.panClickTimer);
    this.suppressPanClick = false;
  }

  pageAtY(y) {
    let nearest = null;
    let distance = Infinity;
    for (const view of this.pageViews.values()) {
      const rect = view.node.getBoundingClientRect();
      const gap = y < rect.top ? rect.top - y : Math.max(0, y - rect.bottom);
      if (gap < distance) {
        nearest = view;
        distance = gap;
      }
      if (gap === 0) break;
    }
    return nearest;
  }

  applyZoom(zoom, anchor) {
    const viewport = this.ui["paper-scroll"];
    const bounds = viewport.getBoundingClientRect();
    const point = anchor ?? {
      x: bounds.left + viewport.clientWidth / 2,
      y: bounds.top + viewport.clientHeight / 2,
    };
    const anchorPage = this.pageViews.get(point.page) ?? this.pageAtY(point.y);
    const before = (anchorPage?.node ?? this.ui.paper).getBoundingClientRect();
    const x = point.relativeX ?? (before.width ? (point.x - before.left) / before.width : 0.5);
    const y = point.relativeY ?? (before.height ? (point.y - before.top) / before.height : 0);
    this.zoom = zoom;
    this.ui.paper.style.width = this.availableWidth() * zoom + "px";
    const after = (anchorPage?.node ?? this.ui.paper).getBoundingClientRect();
    viewport.scrollLeft += after.left + x * after.width - point.x;
    viewport.scrollTop += after.top + y * after.height - point.y;
    this.updateToolbar();
    viewport.classList.toggle("is-pan-ready", this.canZoom() &&
      (viewport.scrollWidth > viewport.clientWidth || viewport.scrollHeight > viewport.clientHeight));
  }

  setZoom(zoom, anchor) {
    if (this.processing || !this.canZoom() || !Number.isFinite(zoom)) return false;
    cancelAnimationFrame(this.zoomFrame);
    const viewport = this.ui["paper-scroll"];
    viewport.scrollTo({ left: viewport.scrollLeft, top: viewport.scrollTop, behavior: "instant" });
    const bounds = viewport.getBoundingClientRect();
    const point = anchor ?? { x: bounds.left + viewport.clientWidth / 2, y: bounds.top + viewport.clientHeight / 2 };
    const anchorPage = this.pageAtY(point.y);
    const rect = (anchorPage?.node ?? this.ui.paper).getBoundingClientRect();
    const fixedAnchor = {
      ...point, page: anchorPage?.number,
      relativeX: rect.width ? (point.x - rect.left) / rect.width : 0.5,
      relativeY: rect.height ? (point.y - rect.top) / rect.height : 0,
    };
    this.zoomTarget = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    if (this.reduceMotion()) {
      this.applyZoom(this.zoomTarget, fixedAnchor);
      return true;
    }
    const startZoom = this.zoom;
    const targetZoom = this.zoomTarget;
    const start = performance.now();
    const frame = (now) => {
      const progress = Math.min(1, (now - start) / 140);
      const ease = 1 - (1 - progress) ** 3;
      this.applyZoom(startZoom + (targetZoom - startZoom) * ease, fixedAnchor);
      this.zoomFrame = progress < 1 ? requestAnimationFrame(frame) : null;
    };
    this.zoomFrame = requestAnimationFrame(frame);
    return true;
  }

  zoomIn() { return this.setZoom(this.zoomTarget + 0.25); }

  zoomOut() { return this.setZoom(this.zoomTarget - 0.25); }

  resetZoom() { return this.fitWidth(); }

  fitWidth() { return this.setZoom(1); }

  onWheel(event) {
    if ((!event.ctrlKey && !event.metaKey) || !this.canZoom() || !event.deltaY) return;
    event.preventDefault();
    this.endPan();
    const units = event.deltaMode === 1 ? 16 :
      event.deltaMode === 2 ? this.ui["paper-scroll"].clientHeight : 1;
    const delta = Math.min(160, Math.max(-160, event.deltaY * units));
    const sensitivity = event.deltaMode === 0 && Math.abs(event.deltaY) < 12 ? 0.008 : 0.0025;
    const multiplier = Math.exp(-delta * sensitivity);
    this.setZoom(this.zoomTarget * multiplier, { x: event.clientX, y: event.clientY });
  }

  startPan(event) {
    if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch" ||
      !this.canZoom() || event.target.closest("a, input, iframe, button:not(.marker)")) return;
    this.cancelInteractions();
    const viewport = this.ui["paper-scroll"];
    viewport.scrollTo({ left: viewport.scrollLeft, top: viewport.scrollTop, behavior: "instant" });
    this.pan = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      left: viewport.scrollLeft, top: viewport.scrollTop, dragged: false,
    };
  }

  movePan(event) {
    if (!this.pan || this.pan.id !== event.pointerId) return;
    const dx = event.clientX - this.pan.x;
    const dy = event.clientY - this.pan.y;
    const viewport = this.ui["paper-scroll"];
    if (!this.pan.dragged && Math.hypot(dx, dy) >= 4) {
      this.pan.dragged = true;
      this.suppressPanClick = true;
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add("is-panning");
    }
    if (!this.pan.dragged) return;
    event.preventDefault();
    viewport.scrollLeft = this.pan.left - dx;
    viewport.scrollTop = this.pan.top - dy;
  }

  endPan(event) {
    if (!this.pan || (event && this.pan.id !== event.pointerId)) return;
    const pointer = this.pan;
    this.pan = null;
    const viewport = this.ui["paper-scroll"];
    viewport.classList.remove("is-panning");
    if (viewport.hasPointerCapture(pointer.id)) viewport.releasePointerCapture(pointer.id);
    if (pointer.dragged) {
      clearTimeout(this.panClickTimer);
      this.panClickTimer = setTimeout(() => { this.suppressPanClick = false; }, 0);
    }
  }

  onKeydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") this.setZoom(this.zoomTarget + 0.25);
    else if (event.key === "-") this.setZoom(this.zoomTarget - 0.25);
    else if (event.key === "0") this.setZoom(1);
    else if (event.key === "PageDown") this.navigate(1);
    else if (event.key === "PageUp") this.navigate(-1);
    else return;
    event.preventDefault();
  }

  scrollToElement(viewport, target) {
    const outer = viewport.getBoundingClientRect();
    const inner = target.getBoundingClientRect();
    const padding = 28;
    if (inner.top >= outer.top + padding && inner.bottom <= outer.top + viewport.clientHeight - padding &&
      inner.left >= outer.left + padding && inner.right <= outer.left + viewport.clientWidth - padding) return;
    const top = viewport.scrollTop + inner.top - outer.top - (viewport.clientHeight - inner.height) / 2;
    const left = viewport.scrollLeft + inner.left - outer.left - (viewport.clientWidth - inner.width) / 2;
    viewport.scrollTo({ left, top, behavior: this.reduceMotion() ? "instant" : "smooth" });
  }

  pulse(target) {
    if (!target || this.reduceMotion()) return;
    target.classList.remove("pulse");
    void target.offsetWidth;
    target.classList.add("pulse");
  }

  drawPage() {
    return this.ensurePage(this.page, true);
  }

  clearPages() {
    this.pageObserver?.disconnect();
    cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = null;
    clearTimeout(this.navigationTimer);
    this.scrollTargetPage = null;
    for (const view of this.pageViews.values()) {
      view.renderTask?.cancel();
      view.resolve?.(false);
    }
    this.pageViews.clear();
    this.renderQueue = [];
    this.renderingPages = 0;
    this.defaultPageRatio = null;
  }

  pagePreview(pageNumber) {
    const page = this.pageData.find(item => Number(item.page) === pageNumber);
    if (page?.preview?.url) {
      return { ...page.preview, url: sameOrigin(page.preview.url).href };
    }
    if (this.preview?.mime === "application/pdf" || pageNumber === 1) return this.preview;
    return null;
  }

  placeholder(view, message = "正在加载第 " + view.number + " 页…") {
    const node = element("p", message, "page-placeholder");
    view.node.replaceChildren(node);
  }

  mountPages() {
    this.ui.paper.style.width = this.availableWidth() * this.zoom + "px";
    this.setViewState("ready");
    this.pageObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) void this.ensurePage(Number(entry.target.dataset.page));
      }
    }, { root: this.ui["paper-scroll"], rootMargin: this.ui["paper-scroll"].clientHeight + "px 0px" });
    for (const pageNumber of this.pages) {
      const data = this.pageData.find(item => Number(item.page) === pageNumber);
      const node = element("section", undefined, "document-page");
      node.dataset.page = pageNumber;
      node.setAttribute("aria-label", "原文第 " + pageNumber + " 页");
      const ratio = data?.width > 0 && data?.height > 0 ? data.width / data.height :
        (this.defaultPageRatio || 1 / Math.SQRT2);
      node.style.aspectRatio = String(ratio);
      const view = { number: pageNumber, node, state: "idle", preview: this.pagePreview(pageNumber) };
      this.pageViews.set(pageNumber, view);
      this.placeholder(view);
      this.ui.paper.append(node);
      this.pageObserver.observe(node);
    }
    this.ui.paper.classList.add("page-enter");
    this.updateToolbar();
  }

  ensurePage(pageNumber, priority = false) {
    const view = this.pageViews.get(pageNumber);
    if (!view) return Promise.resolve(false);
    if (view.state === "ready" || view.state === "unavailable") return Promise.resolve(true);
    if (!view.promise) {
      view.state = "queued";
      view.promise = new Promise(resolve => { view.resolve = resolve; });
      this.renderQueue.push(view);
    }
    if (priority) {
      this.renderQueue = [view, ...this.renderQueue.filter(candidate => candidate !== view)];
    }
    const promise = view.promise;
    this.pumpPages();
    return promise;
  }

  pumpPages() {
    const revision = this.documentVersion;
    while (this.renderingPages < 2 && this.renderQueue.length) {
      const view = this.renderQueue.shift();
      if (view.state !== "queued") continue;
      view.state = "loading";
      this.renderingPages += 1;
      void this.renderPage(view, revision).finally(() => {
        if (revision !== this.documentVersion) return;
        view.resolve?.(view.state === "ready");
        view.resolve = null;
        view.promise = null;
        this.renderingPages -= 1;
        this.updateCurrentPage();
        this.trimPages();
        this.pumpPages();
      });
    }
  }

  resizePage(view, ratio) {
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    const viewport = this.ui["paper-scroll"];
    const bounds = viewport.getBoundingClientRect();
    const anchorPage = this.pageAtY(bounds.top + viewport.clientHeight / 2);
    const top = anchorPage?.node.getBoundingClientRect().top;
    view.node.style.aspectRatio = String(ratio);
    if (top !== undefined) viewport.scrollTop += anchorPage.node.getBoundingClientRect().top - top;
  }

  async renderPage(view, revision) {
    const current = () => revision === this.documentVersion && this.pageViews.get(view.number) === view;
    try {
      if (this.pdf && view.preview?.mime === "application/pdf") {
        const page = await this.pdf.getPage(view.number);
        if (!current()) return;
        const viewport = page.getViewport({ scale: 1.7 });
        this.resizePage(view, viewport.width / viewport.height);
        const canvas = element("canvas");
        canvas.setAttribute("aria-label", "原文第 " + view.number + " 页");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const renderTask = page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport });
        view.renderTask = renderTask;
        await renderTask.promise;
        view.renderTask = null;
        if (!current()) return;
        view.node.replaceChildren(canvas);
      } else if (view.preview?.mime === "application/pdf") {
        const frame = element("iframe", undefined, "embedded-pdf");
        const url = sameOrigin(view.preview.url);
        const fragment = new URLSearchParams(url.hash.slice(1));
        fragment.set("page", String(view.number));
        url.hash = fragment.toString();
        frame.src = url.href;
        frame.title = "原文第 " + view.number + " 页";
        view.node.replaceChildren(frame);
      } else if (view.preview?.mime.startsWith("image/")) {
        const image = element("img");
        image.draggable = false;
        image.alt = view.preview.name || "原文第 " + view.number + " 页";
        image.src = view.preview.url;
        await image.decode();
        if (!current()) return;
        this.resizePage(view, image.naturalWidth / image.naturalHeight);
        view.node.replaceChildren(image);
      } else {
        view.state = "unavailable";
        this.placeholder(view, "第 " + view.number + " 页暂时没有可用的预览。");
        return;
      }
      view.state = "ready";
      this.drawMarkers(view);
      this.ui["paper-scroll"].classList.toggle("is-pan-ready", this.canZoom());
    } catch {
      if (!current()) return;
      view.state = "error";
      this.placeholder(view, "第 " + view.number + " 页预览加载失败。");
    }
  }

  updateCurrentPage() {
    const viewport = this.ui["paper-scroll"];
    const box = viewport.getBoundingClientRect();
    const visible = this.pageAtY(box.top + viewport.clientHeight / 2);
    if (!visible) return;
    this.page = visible.number;
    this.renderedPage = visible.state === "ready" ? visible.number : null;
    this.updateToolbar();
  }

  scrollToPage(pageNumber) {
    const view = this.pageViews.get(pageNumber);
    if (!view) return;
    const viewport = this.ui["paper-scroll"];
    const outer = viewport.getBoundingClientRect();
    const inner = view.node.getBoundingClientRect();
    const paddingTop = parseFloat(getComputedStyle(viewport).paddingTop) || 0;
    viewport.scrollTo({
      top: viewport.scrollTop + inner.top - outer.top - paddingTop,
      behavior: this.reduceMotion() ? "instant" : "smooth",
    });
    clearTimeout(this.navigationTimer);
    this.navigationTimer = setTimeout(() => { this.scrollTargetPage = null; this.trimPages(); }, 900);
  }

  trimPages() {
    const ready = [...this.pageViews.values()].filter(view => view.state === "ready");
    if (ready.length <= 8) return;
    const bounds = this.ui["paper-scroll"].getBoundingClientRect();
    ready.sort((a, b) => Math.abs(b.number - this.page) - Math.abs(a.number - this.page));
    let count = ready.length;
    for (const view of ready) {
      if (count <= 8) break;
      const box = view.node.getBoundingClientRect();
      if (view.number === this.scrollTargetPage || box.bottom >= bounds.top - bounds.height &&
        box.top <= bounds.bottom + bounds.height) continue;
      view.state = "idle";
      this.placeholder(view);
      count -= 1;
    }
  }

  polygon(source, pageNumber = Number(source.page)) {
    if (Array.isArray(source.polygon)) {
      const points = source.polygon.map((point) => Array.isArray(point) ? point : [point?.x, point?.y]);
      if (points.length >= 3 && points.every((point) => point.length === 2 &&
        point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1))) return points;
    }
    if (source.coordinateSpace !== "pixels" || !Array.isArray(source.points)) return null;
    const page = this.pageData.find((item) => Number(item.page) === pageNumber);
    const pageWidth = Number(page?.width);
    const pageHeight = Number(page?.height);
    if (!pageWidth || !pageHeight) return null;
    const points = source.points.map((point) => Array.isArray(point) && point.length === 2 ?
      [point[0] / pageWidth, point[1] / pageHeight] : [NaN, NaN]);
    return points.length >= 3 && points.every((point) => point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) ? points : null;
  }

  drawMarkers(view) {
    view.node.querySelector(".overlay")?.remove();
    const overlay = element("div", undefined, "overlay");
    for (const target of this.targets) {
      target.sources.forEach((source, index) => {
        if (Number(source.page) !== view.number) return;
        const points = this.polygon(source, view.number);
        if (!points) return;
        const xs = points.map(([x]) => x);
        const ys = points.map(([, y]) => y);
        const left = Math.min(...xs);
        const top = Math.min(...ys);
        const markerWidth = Math.max(...xs) - left;
        const markerHeight = Math.max(...ys) - top;
        if (markerWidth <= 0 || markerHeight <= 0) return;
        const marker = element("button", undefined, "marker");
        marker.setAttribute("part", "marker");
        marker.type = "button";
        marker.setAttribute("aria-label", "查看第 " + view.number + " 页对应的识别结果");
        marker.style.left = left * 100 + "%";
        marker.style.top = top * 100 + "%";
        marker.style.width = markerWidth * 100 + "%";
        marker.style.height = markerHeight * 100 + "%";
        // Smaller regions remain clickable above larger ones; for equal-sized
        // overlapping regions, the selected outline must be drawn on top.
        marker.dataset.baseZIndex = String(Math.round((1 - markerWidth * markerHeight) * 1000) * 2);
        const coords = points.map(([x, y]) => (x - left) / markerWidth * 100 + "% " + (y - top) / markerHeight * 100 + "%");
        marker.style.clipPath = "polygon(" + coords.join(",") + ")";
        const selected = this.active?.target === target && this.active.index === index;
        marker.classList.toggle("selected", selected);
        marker.style.zIndex = String(Number(marker.dataset.baseZIndex) + Number(selected));
        marker.dataset.sourceId = source.id;
        marker.addEventListener("click", () => this.select(target, index, true));
        overlay.append(marker);
      });
    }
    view.node.append(overlay);
  }

  async select(target, index, fromMarker) {
    const source = target.sources[index];
    if (!source) return false;
    this.cancelInteractions();
    const revision = ++this.selectionVersion;
    this.active?.target.display.classList.remove("selected");
    this.active = { target, index };
    target.index = index;
    target.display.classList.add("selected");
    const page = Number(source.page);
    if (!this.pages.includes(page)) return false;
    this.page = page;
    this.scrollTargetPage = page;
    this.ui["selection-status"].textContent = "第 " + page + " 页 · 来源 " + (index + 1) + "/" + target.sources.length;
    if (fromMarker && !this.hasAttribute("source-only")) {
      this.scrollToElement(this.ui.result, target.display);
      target.display.focus({ preventScroll: true });
    }
    await this.ensurePage(page, true);
    if (revision !== this.selectionVersion) return false;
    for (const marker of this.ui.paper.querySelectorAll(".marker")) {
      const selected = marker.dataset.sourceId === source.id;
      marker.classList.toggle("selected", selected);
      marker.style.zIndex = String(Number(marker.dataset.baseZIndex) + Number(selected));
      marker.classList.remove("pulse");
    }
    const marker = this.pageViews.get(page)?.node.querySelector(".marker.selected");
    if (!fromMarker) {
      if (marker) this.scrollToElement(this.ui["paper-scroll"], marker);
      else this.scrollToPage(page);
    }
    this.pulse(marker);
    this.pulse(target.display);
    this.dispatchEvent(new CustomEvent("selectionchange", {
      detail: { resultId: target.id, sourceId: source.id, page }, bubbles: true, composed: true,
    }));
    return true;
  }

  async focusSource(sourceId) {
    if (this.processing) return false;
    for (const target of this.targets) {
      const index = target.sources.findIndex((source) => source.id === sourceId);
      if (index >= 0) return this.select(target, index, false);
    }
    return false;
  }
}

if (!customElements.get("adp-document-viewer")) {
  customElements.define("adp-document-viewer", AdpDocumentViewer);
}
