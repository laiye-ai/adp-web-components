import { createReviewWorkbook } from "./export-review-xlsx.js";

const states = {
  1: "等待中", 2: "待处理", 3: "自动通过", 4: "审核完成", 5: "处理失败", 6: "已取消",
};
const previewTypes = new Set(["application/pdf", "image/png", "image/jpeg"]);
let nextValueId = 0;
const template = document.createElement("template");
template.innerHTML = `
  <link rel="stylesheet">
  <section class="review" aria-label="人机协同审核">
    <header id="review-header" class="review-header" hidden>
      <div class="review-heading">
        <slot name="back"></slot>
        <h2 id="document-name">协同审核</h2>
        <span id="state" class="state" hidden></span>
      </div>
      <div class="review-actions">
        <slot name="navigation"></slot>
        <button id="submit" class="primary" type="button" disabled><span id="submit-label">通过</span></button>
        <slot name="actions"></slot>
        <details id="export" class="export" hidden>
          <summary>导出</summary>
          <div class="export-menu">
            <button id="export-xlsx" type="button">导出 Excel</button>
            <button id="export-json" type="button">导出 JSON</button>
            <button id="export-markdown" type="button">导出 Markdown</button>
          </div>
        </details>
      </div>
    </header>
    <p id="message" class="message" role="status" hidden></p>
    <section id="placeholder" class="review-placeholder" role="status" aria-live="polite">
      <img id="placeholder-image" class="placeholder-image" alt="">
      <svg id="placeholder-spinner" class="placeholder-spinner" viewBox="0 0 48 48" aria-hidden="true" hidden>
        <path d="M42 24c0 9.941-8.059 18-18 18S6 33.941 6 24 14.059 6 24 6"/>
      </svg>
      <h2 id="placeholder-title">尚未加载审核任务</h2>
      <p id="placeholder-description">加载协同任务后，可以查看原文与审核字段。</p>
    </section>
    <div id="workspace" class="workspace" hidden>
      <section id="preview-panel" class="preview-panel" aria-label="原文预览">
        <adp-document-viewer id="viewer" source-only hidden></adp-document-viewer>
        <div id="native-preview" hidden></div>
        <p id="preview-empty" class="empty">请先加载一条协同任务。</p>
      </section>
      <div id="splitter" class="splitter" role="separator" aria-label="调整原文与审核栏宽度"
        aria-controls="preview-panel" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100"
        aria-valuenow="60" tabindex="0"></div>
      <section id="review-panel" class="review-panel" aria-label="审核字段">
        <p id="progress" class="visually-hidden" aria-live="polite"></p>
        <div id="fields" class="fields">
          <p class="empty">加载任务后可以查看待核验字段。</p>
        </div>
      </section>
    </div>
  </section>
`;
template.content.querySelector("link").href = new URL("./collaboration-review.css", import.meta.url).href;

const list = value => Array.isArray(value) ? value : [];
const text = value => String(value ?? "");

function create(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function button(label, action, { className, disabled, description } = {}) {
  const node = create("button", label, className);
  node.type = "button";
  node.disabled = Boolean(disabled);
  if (description) node.setAttribute("aria-label", description);
  if (action) node.addEventListener("click", action);
  return node;
}

/*
 * Arco Design icon paths, MIT License.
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
const iconPaths = {
  plus: "M32 24h-8m-8 0h8m0 0v8m0-8v-8m18 8c0 9.941-8.059 18-18 18S6 33.941 6 24 14.059 6 24 6s18 8.059 18 18Z",
  minus: "M32 24H16m26 0c0 9.941-8.059 18-18 18S6 33.941 6 24 14.059 6 24 6s18 8.059 18 18Z",
  reset: "M38.837 18C36.463 12.136 30.715 8 24 8 15.163 8 8 15.163 8 24s7.163 16 16 16c7.455 0 13.72-5.1 15.496-12M40 8v10H30",
  empty: "M14 14.5c-2.69 2-5.415 5.33-8 9.5 5.373 8.667 11.373 13 18 13 3.325 0 6.491-1.09 9.5-3.271M17.463 12.5C19 11 21.75 11 24 11c6.627 0 12.627 4.333 18 13-1.766 2.848-3.599 5.228-5.5 7.14M29 24a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM6.852 7.103l34.294 34.294",
  trash: "M5 11h5.5m0 0v29a1 1 0 0 0 1 1h25a1 1 0 0 0 1-1V11m-27 0H16m21.5 0H43m-5.5 0H32m-16 0V7h16v4m-16 0h16M20 18v15m8-15v15",
  check: "M24 44c11.046 0 20-8.954 20-20S35.046 4 24 4 4 12.954 4 24s8.954 20 20 20Zm10.207-24.379a1 1 0 0 0 0-1.414l-1.414-1.414a1 1 0 0 0-1.414 0L22 26.172l-4.878-4.88a1 1 0 0 0-1.415 0l-1.414 1.415a1 1 0 0 0 0 1.414l7 7a1 1 0 0 0 1.414 0l11.5-11.5Z",
  alert: "M24 44c11.046 0 20-8.954 20-20S35.046 4 24 4 4 12.954 4 24s8.954 20 20 20Zm-2-11a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v2Zm4-18a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1V15Z",
  approve: "m15 22 7 7 11.5-11.5M42 24c0 9.941-8.059 18-18 18S6 33.941 6 24 14.059 6 24 6s18 8.059 18 18Z",
  download: "m33.072 22.071-9.07 9.071-9.072-9.07M24 5v26m16 4v6H8v-6",
  // The waiting status uses the same clock asset as the ADP review page.
  clock: "M1 7.91111C1 4.09422 4.0942 1 7.9111 1C11.728 1 14.8222 4.09422 14.8222 7.91111C14.8222 11.728 11.728 14.8222 7.9111 14.8222C4.09421 14.8222 1 11.728 1 7.91111ZM8.63092 4.36247C8.63097 3.92064 8.27283 3.56243 7.831 3.56238C7.38918 3.56233 7.03097 3.92046 7.03092 4.36229L7.03052 8.03189C7.03049 8.24409 7.11478 8.44761 7.26483 8.59766L9.8556 11.1884C10.168 11.5009 10.6746 11.5009 10.987 11.1884C11.2994 10.876 11.2994 10.3695 10.987 10.0571L8.63055 7.70064L8.63092 4.36247Z",
};

function drawIcon(node, name) {
  node.setAttribute("class", "icon icon-" + name);
  node.setAttribute("viewBox", name === "clock" ? "0 0 16 16" : "0 0 48 48");
  node.firstElementChild.setAttribute("d", iconPaths[name]);
}

function glyph(name) {
  const namespace = "http://www.w3.org/2000/svg";
  const node = document.createElementNS(namespace, "svg");
  node.setAttribute("aria-hidden", "true");
  node.setAttribute("focusable", "false");
  node.append(document.createElementNS(namespace, "path"));
  drawIcon(node, name);
  return node;
}

function iconButton(label, icon, action, { className = "", disabled, description = label } = {}) {
  const node = button("", action, { className: "icon-button " + className, disabled, description });
  node.title = label;
  node.append(glyph(icon));
  return node;
}

function taskState(task) {
  return Number(task?.task_state);
}

function matchField(fields, field) {
  if (!field) return undefined;
  const byKey = field.field_key && fields.find(item => item.field_key === field.field_key);
  if (byKey) return byKey;
  const byName = fields.filter(item => item.field_name === field.field_name);
  return byName.length === 1 ? byName[0] : undefined;
}

function rawValues(field) {
  const value = field?.field_values ?? field?.field_value;
  return Array.isArray(value) ? value.filter(item => !Array.isArray(item)) : value == null ? [] : [value];
}

function rawRows(field) {
  if (Array.isArray(field?.table_values)) return field.table_values;
  return list(field?.field_values).filter(Array.isArray);
}

function valueDraft(item, preview) {
  const raw = item && typeof item === "object" ? item : { field_value: item };
  return {
    raw,
    text: text(raw.field_value),
    resultId: preview?.id || "review-value-" + nextValueId++,
    sources: list(preview?.sources),
    sourceIndex: -1,
  };
}

function valuesDraft(raw, preview, original) {
  const extractionValues = rawValues(original);
  return rawValues(raw).map((item, index) => ({
    ...valueDraft(item, preview?.values?.[index]),
    originalTranslation: extractionValues[index]?.field_value_translation,
  }));
}

function rowsDraft(raw, preview, original) {
  const extractionRows = rawRows(original);
  return rawRows(raw).map((row, rowIndex) => list(row).map((cell, cellIndex) => ({
    raw: cell,
    values: valuesDraft(cell, preview?.rows?.[rowIndex]?.cells?.[cellIndex],
      matchField(list(extractionRows[rowIndex]), cell)),
  })));
}

function tableColumns(config, ...tables) {
  const columns = new Map();
  const actual = tables.flat(2).map(cell => cell.raw);
  for (const column of [...list(config), ...actual]) {
    const key = column.field_key || column.field_name;
    if (key && !columns.has(key)) columns.set(key, column);
  }
  return [...columns.values()];
}

function buildFields(task, viewer) {
  const review = list(task.collaboration_result);
  const extraction = list(task.extraction_result);
  const output = list(task.output_result);
  const pending = taskState(task) === 2;
  const visible = Array.isArray(task.fields) ? task.fields :
    !pending && output.length ? output : review.length ? review : extraction;
  return visible.map((raw, index) => {
    const preview = Array.isArray(task.fields) ? viewer.fields?.[index] :
      list(viewer.fields).find(item => item.id === raw.field_key || item.name === raw.field_name);
    const reviewField = matchField(review, raw);
    const machine = matchField(extraction, raw) || raw;
    const table = raw.field_type === "table" || rawRows(raw).length > 0 || list(raw.columns).length > 0;
    const values = valuesDraft(raw, preview, machine);
    const rows = rowsDraft(raw, preview, machine);
    const originalValues = valuesDraft(machine, preview);
    const originalRows = rowsDraft(machine, preview);
    const submitName = reviewField?.field_name;
    const verification = Number(reviewField?.field_verify_state) || 0;
    return {
      key: String(index), name: raw.field_name || raw.field_key || "未命名字段",
      submitName, type: table ? "table" : reviewField?.field_type || raw.field_type || "string",
      editable: pending && Boolean(submitName) && review.filter(item => item.field_name === submitName).length === 1,
      confirmed: verification !== 2, verification, initialVerification: verification,
      reason: reviewField?.field_verify_detail?.matched_reason,
      values, rows, originalValues, originalRows, columns: tableColumns(raw.columns, rows, originalRows),
      initialValues: structuredClone(values), initialRows: structuredClone(rows),
      savedValueCount: rawValues(reviewField).length, savedRowCount: rawRows(reviewField).length,
    };
  });
}

function cellPayload(cell) {
  return {
    ...cell.raw,
    field_values: cell.values.map(value => ({
      ...value.raw, field_value: value.text, references: list(value.raw.references),
    })),
  };
}

function fieldPayload(field) {
  const entry = { field_name: field.submitName, field_type: field.type };
  if (field.type === "table") entry.table_values = field.rows.map(row => row.map(cellPayload));
  else entry.field_values = field.values.map(value => value.text);
  return entry;
}

function fieldValues(field) {
  return field.type === "table" ? field.rows.flat().flatMap(cell => cell.values) : field.values;
}

function valueDescription(value) {
  const confidence = value.raw.calibrated_confidence ?? value.raw.field_confidence;
  const translation = value.raw.field_value_translation || value.originalTranslation;
  if (!Number.isFinite(confidence) && !translation) return "";
  const lines = [];
  if (Number.isFinite(confidence)) lines.push("置信度 " + (Math.floor(confidence * 10_000) / 10_000).toFixed(4));
  if (value.text) lines.push(value.text);
  if (translation) lines.push("翻译 " + translation);
  return lines.join("\n");
}

function comparable(field, table) {
  if (!table) return rawValues(field).map(item => valueDraft(item).text);
  return rawRows(field).map(row => list(row).map(cell => [
    cell.field_key || cell.field_name, rawValues(cell).map(item => valueDraft(item).text),
  ]));
}

function mismatches(task, payload) {
  const output = list(task.output_result);
  const fallback = list(task.collaboration_result);
  return payload.collaboration_result.filter(expected => {
    const actual = matchField(output, expected) || matchField(fallback, expected);
    const table = expected.field_type === "table";
    return !actual || JSON.stringify(comparable(actual, table)) !== JSON.stringify(comparable(expected, table));
  }).map(field => field.field_name);
}

function markdownText(value) {
  return text(value).replace(/[\\`*_{}\[\]#|]/g, "\\$&").replace(/[<>]/g, char =>
    char === "<" ? "&lt;" : "&gt;").replace(/\r?\n/g, " ");
}

function asMarkdown(title, fields) {
  const lines = ["# " + markdownText(title)];
  for (const field of fields) {
    lines.push("", "## " + markdownText(field.name), "");
    if (field.type !== "table") {
      lines.push(...(field.values.length ? field.values.map(value => "- " + (markdownText(value.text) || "—")) : ["—"]));
      continue;
    }
    if (!field.rows.length) {
      lines.push("—");
      continue;
    }
    lines.push("| " + field.columns.map(column => markdownText(column.field_name || column.field_key)).join(" | ") + " |");
    lines.push("| " + field.columns.map(() => "---").join(" | ") + " |");
    for (const row of field.rows) {
      const cells = field.columns.map(column => {
        const found = matchField(row.map(item => item.raw), column);
        const cell = row.find(item => item.raw === found);
        return cell?.values.map(value => markdownText(value.text)).join(" / ") || "—";
      });
      lines.push("| " + cells.join(" | ") + " |");
    }
  }
  return lines.join("\n") + "\n";
}

async function responseData(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data !== "object" ||
      ("code" in data && data.code !== "success" && data.code !== 200)) {
    const error = new Error(data?.error?.message || data?.message || "请求失败（HTTP " + response.status + "）。");
    error.rejected = response.ok && Boolean(data) || response.status >= 400 && response.status < 500;
    throw error;
  }
  return data.task ? data : data.data ?? data;
}

export class AdpCollaborationReview extends HTMLElement {
  #ui;
  #task = null;
  #fields = [];
  #state = null;
  #loadRequest = null;
  #busy = false;
  #loadedFromEndpoint = false;
  #pending = null;
  #activeValue = null;
  #nativeKind = null;
  #nativePreview = null;
  #matchesSpreadsheetSelection = null;
  #panelResize;

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.append(template.content.cloneNode(true));
    this.#ui = Object.fromEntries(
      ["viewer", "native-preview", "fields", "progress", "preview-empty", "document-name", "state", "message", "submit", "submit-label",
        "review-header", "placeholder", "placeholder-image", "placeholder-spinner", "placeholder-title", "placeholder-description",
        "export", "export-xlsx", "export-json", "export-markdown", "workspace", "preview-panel", "review-panel", "splitter"]
        .map(id => [id, root.getElementById(id)]),
    );
    this.#ui["placeholder-image"].src = new URL("./assets/review-empty.png", import.meta.url).href;
    this.#ui.submit.addEventListener("click", () => { void this.submit(); });
    this.#ui.submit.prepend(glyph("approve"));
    this.#ui.export.querySelector("summary").prepend(glyph("download"));
    this.#ui.viewer.addEventListener("selectionchange", event => this.#selectFromPreview(event.detail));
    this.#ui["native-preview"].addEventListener("adpreviewselection", event => {
      const value = this.#fields.flatMap(fieldValues).find(item =>
        this.#matchesSpreadsheetSelection?.(item.raw.references, event.detail));
      if (value) this.#selectFromPreview({ resultId: value.resultId });
    });
    this.#ui["export-xlsx"].addEventListener("click", () => this.exportResult("xlsx"));
    this.#ui["export-json"].addEventListener("click", () => this.exportResult("json"));
    this.#ui["export-markdown"].addEventListener("click", () => this.exportResult("markdown"));
    this.#bindSplitter();
  }

  connectedCallback() {
    this.#panelResize = new ResizeObserver(() => this.#syncSplitter());
    this.#panelResize.observe(this.#ui.workspace);
  }

  disconnectedCallback() {
    this.#loadRequest?.abort();
    this.#nativePreview?.clear();
    this.#panelResize?.disconnect();
  }

  #bindSplitter() {
    const splitter = this.#ui.splitter;
    splitter.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      splitter.focus({ preventScroll: true });
      splitter.setPointerCapture(event.pointerId);
      splitter.dataset.dragging = "";
      event.preventDefault();
    });
    splitter.addEventListener("pointermove", event => {
      if (!splitter.hasPointerCapture(event.pointerId)) return;
      this.#resizePrimary(event.clientX - this.#ui["preview-panel"].getBoundingClientRect().left - splitter.offsetWidth / 2);
    });
    splitter.addEventListener("lostpointercapture", () => { delete splitter.dataset.dragging; });
    splitter.addEventListener("keydown", event => {
      const primary = this.#ui["preview-panel"].offsetWidth;
      const widths = { ArrowLeft: primary - 24, ArrowRight: primary + 24, Home: 0, End: Infinity };
      if (!Object.hasOwn(widths, event.key)) return;
      event.preventDefault();
      this.#resizePrimary(widths[event.key]);
    });
  }

  #resizePrimary(requested) {
    const primary = this.#ui["preview-panel"].offsetWidth;
    const secondary = this.#ui["review-panel"].offsetWidth;
    if (!primary || !secondary || !this.#ui.splitter.offsetWidth) return;
    const total = primary + secondary;
    const minimum = Math.min(280, total * .43);
    const width = Math.min(total - minimum, Math.max(minimum, requested));
    const percent = (total - width) / (total + this.#ui.splitter.offsetWidth) * 100;
    this.#ui.workspace.style.setProperty("--review-pane-width", percent + "%");
    this.#syncSplitter();
  }

  #syncSplitter() {
    const primary = this.#ui["preview-panel"].offsetWidth;
    const secondary = this.#ui["review-panel"].offsetWidth;
    if (primary && secondary && this.#ui.splitter.offsetWidth) {
      this.#ui.splitter.setAttribute("aria-valuenow", String(Math.round(primary * 100 / (primary + secondary))));
    }
  }

  #url(taskId, result = false) {
    const transport = this.getAttribute("transport") || "legacy";
    if (transport !== "legacy" && transport !== "sdk") {
      throw new TypeError("审核传输方式必须为 sdk 或 legacy。");
    }
    const endpoint = new URL(this.getAttribute("endpoint") ||
      (transport === "sdk" ? "/adp-sdk" : "/api/collaboration"), location.href);
    if (endpoint.origin !== location.origin || endpoint.username || endpoint.password ||
        endpoint.search || endpoint.hash) {
      throw new TypeError("审核接口需要有效的同源路径。");
    }
    if (transport === "legacy") endpoint.pathname = endpoint.pathname.replace(/\/$/, "") +
      "/tasks/" + encodeURIComponent(taskId) + (result ? "/result" : "");
    return endpoint;
  }

  async #readTask(taskId, signal) {
    const sdk = this.getAttribute("transport") === "sdk";
    const response = await fetch(this.#url(taskId), {
      credentials: "same-origin", redirect: "error", cache: "no-store", signal,
      ...(sdk ? {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ version: 1, action: "review.get", ref: { kind: "collaboration", id: taskId } }),
      } : { headers: { Accept: "application/json" } }),
    });
    const data = await responseData(response);
    if (data.task?.id !== taskId) throw new Error("协同任务响应与当前任务不匹配。");
    return data;
  }

  async load(taskId) {
    if (typeof taskId !== "string" || !taskId.trim() || taskId === "." || taskId === "..") {
      throw new TypeError("请提供有效的协同任务 ID。");
    }
    if (this.#busy) return false;
    if (this.#pending?.payload.file_task_id === taskId) return this.#checkSubmission();
    this.#loadRequest?.abort();
    const previousTask = this.#task;
    const request = new AbortController();
    this.#loadRequest = request;
    if (!this.#task) {
      this.#setPlaceholder("loading");
      this.#message("");
    } else this.#message("正在加载任务…");
    this.#syncStatus();
    try {
      const data = await this.#readTask(taskId, request.signal);
      if (request.signal.aborted) return false;
      await this.#display(data, true);
      return true;
    } catch (error) {
      if (request.signal.aborted) return false;
      if (this.#task) {
        const context = this.#task === previousTask ?
          ` 当前仍显示任务 ${this.#task.id}，未提交的修改已保留。` : "";
        this.#message((error.message || "读取协同任务失败。") + context, true);
      }
      else this.#setPlaceholder("error", error.message || "读取协同任务失败。");
      this.#emit("reviewerror", { taskId, operation: "load", message: error.message });
      throw error;
    } finally {
      if (this.#loadRequest === request) {
        this.#loadRequest = null;
        this.#syncStatus();
      }
    }
  }

  async show(data) {
    if (this.#busy) return false;
    this.#loadRequest?.abort();
    this.#loadRequest = null;
    try {
      await this.#display(data, false);
    } catch (error) {
      if (!this.#task) this.#setPlaceholder("error", error.message || "读取协同任务失败。");
      throw error;
    }
    return true;
  }

  async #display({ task, viewer } = {}, loadedFromEndpoint) {
    if (!task || typeof task.id !== "string" || !task.id.trim()) {
      throw new TypeError("审核结果需要有效的 task.id。");
    }
    const renderable = viewer || { schemaVersion: 1, kind: "extract", pages: [], fields: [] };
    this.#task = task;
    this.#ui["review-header"].hidden = false;
    this.#ui.workspace.hidden = false;
    this.#ui.placeholder.hidden = true;
    this.#state = taskState(task);
    this.#fields = buildFields(task, renderable);
    this.#loadedFromEndpoint = loadedFromEndpoint;
    this.#pending = null;
    this.#activeValue = null;
    const source = task.document_preview;
    this.#nativeKind = ["markdown", "spreadsheet"].includes(source?.kind) && source?.url ? source.kind : null;
    this.#nativePreview?.clear();

    this.#ui["document-name"].textContent = task.file_name || task.data_name || "协同审核";
    this.#ui.fields.replaceChildren(...this.#fields.map(field => this.#renderField(field)));
    if (!this.#fields.length) this.#ui.fields.append(create("p", "没有可显示的审核字段。", "empty"));
    this.#message("");
    this.#syncStatus();
    await this.#displayPreview(task, renderable);
    if (this.#task === task) this.#emit("reviewload", { taskId: task.id, taskState: this.#state });
  }

  async #displayPreview(task, renderable) {
    const usable = asset => asset?.url && previewTypes.has(asset.mime);
    const hasPreview = usable(renderable.preview) || list(renderable.pages).some(page => usable(page.preview));
    const empty = this.#ui["preview-empty"];
    const native = this.#ui["native-preview"];
    native.hidden = !this.#nativeKind;
    this.#ui.viewer.hidden = true;
    empty.hidden = Boolean(this.#nativeKind) || Boolean(hasPreview);
    empty.textContent = "没有可用的文件预览。可查看 PDF、PNG、JPEG、Markdown 和 Excel。";
    if (this.#nativeKind) {
      try {
        const { createReviewDocumentPreview, matchesReviewSpreadsheetSelection } =
          await import("./review-document-preview.js");
        if (this.#task !== task) return;
        this.#matchesSpreadsheetSelection = matchesReviewSpreadsheetSelection;
        this.#nativePreview ??= createReviewDocumentPreview(native);
        await this.#nativePreview.show(task.document_preview);
        return;
      } catch {
        if (this.#task !== task) return;
        this.#nativeKind = null;
        native.hidden = true;
        this.#renderFields();
        empty.textContent = "原文预览加载失败。";
      }
    }
    empty.hidden = Boolean(hasPreview);
    if (hasPreview) {
      try {
        await import("./document-viewer.js");
        if (this.#task !== task) return;
        const viewer = this.#ui.viewer;
        customElements.upgrade(viewer);
        const pdfBase = this.getAttribute("pdf-base");
        if (pdfBase) viewer.setAttribute("pdf-base", pdfBase);
        if (this.pdfLoader) viewer.pdfLoader = this.pdfLoader;
        viewer.hidden = false;
        await viewer.show(renderable);
      } catch {
        if (this.#task !== task) return;
        this.#ui.viewer.hidden = true;
        empty.hidden = false;
        empty.textContent = "原文预览加载失败，请核对同源资源地址。";
      }
    }
  }

  getDraft() {
    if (!this.#task) return null;
    return {
      file_task_id: this.#task.id,
      collaboration_result: this.#fields.filter(field => field.editable).map(fieldPayload),
    };
  }

  exportResult(format = "json") {
    if (!this.#task || !["xlsx", "json", "markdown"].includes(format)) return false;
    const fileName = this.#task.file_name || this.#task.data_name || "协同审核";
    let blob;
    try {
      if (format === "xlsx") {
        blob = createReviewWorkbook(this.#fields);
      } else if (format === "json") {
        const content = JSON.stringify({
          task_id: this.#task.id, task_state: this.#state, file_name: fileName,
          fields: this.#fields.map(field => fieldPayload({ ...field, submitName: field.name })),
        }, null, 2);
        blob = new Blob([content], { type: "application/json" });
      } else {
        blob = new Blob([asMarkdown(fileName, this.#fields)], { type: "text/markdown;charset=utf-8" });
      }
    } catch (error) {
      this.#message(error.message || "导出失败。", true);
      return false;
    }
    const url = URL.createObjectURL(blob);
    const link = create("a");
    link.href = url;
    const extension = format === "markdown" ? "md" : format;
    link.download = fileName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") + "-审核结果." + extension;
    link.hidden = true;
    this.shadowRoot.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.#ui.export.open = false;
    return true;
  }

  async submit() {
    if (this.#busy || this.#loadRequest) return false;
    if (this.#pending) return this.#checkSubmission();
    const payload = this.getDraft();
    if (this.#state !== 2 || !payload?.collaboration_result.length) return false;
    if (this.#fields.some(field => field.editable && !field.confirmed)) {
      this.#message("请先确认所有待核验字段。", true);
      return false;
    }
    const blocked = this.#fields.find(field => field.editable && (field.type === "table" ?
      field.savedRowCount > 0 && field.rows.length === 0 : field.values.length < field.savedValueCount));
    if (blocked) {
      this.#message(blocked.name + " 的删减超出当前接口可保存的范围。"
        + (blocked.type === "table" ? "请至少保留一行。" : "可以删除本次新增的值，或清空原有值的内容。"), true);
      return false;
    }

    const taskId = this.#task.id;
    const proceed = this.#emit("reviewsubmit", structuredClone(payload), { cancelable: true });
    if (!proceed || !this.#loadedFromEndpoint && !this.hasAttribute("endpoint") &&
        this.getAttribute("transport") !== "sdk") return payload;

    this.#pending = { payload, rejected: false };
    this.#busy = true;
    this.#message("正在提交审核…");
    this.#syncStatus();
    try {
      const sdk = this.getAttribute("transport") === "sdk";
      const response = await fetch(this.#url(taskId, true), {
        method: "POST", credentials: "same-origin", redirect: "error",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(sdk ? {
          version: 1, action: "review.submit", ref: { kind: "collaboration", id: taskId }, result: payload,
        } : payload),
      });
      await responseData(response);
    } catch (error) {
      this.#pending.rejected = error.rejected === true;
      this.#pending.message = error.message;
    } finally {
      this.#busy = false;
    }
    return this.#checkSubmission();
  }

  async #checkSubmission() {
    const pending = this.#pending;
    this.#busy = true;
    this.#syncStatus();
    try {
      const data = await this.#readTask(pending.payload.file_task_id);
      const state = taskState(data.task);
      if (state === 2 && !pending.rejected) {
        this.#message("提交结果暂未确认，请再次核对。", true);
        return false;
      }
      if (state === 2) {
        this.#pending = null;
        this.#message(pending.message || "审核暂未提交。", true);
        return false;
      }
      const differences = mismatches(data.task, pending.payload);
      if (state !== 4 || differences.length) {
        this.#state = state;
        this.#pending = null;
        this.#renderFields();
        const message = differences.length ?
          "回查结果与草稿不一致：" + differences.join("、") + "。当前保留草稿供核对。" :
          "任务当前状态为" + (states[state] || "未知") + "，请核对处理结果。";
        this.#message(message, true);
        this.#emit("reviewerror", { taskId: data.task.id, operation: "verify", message });
        return false;
      }
      await this.#display(data, true);
      this.#message("审核已提交，保存结果已核对。");
      this.#emit("reviewcomplete", { taskId: data.task.id, task: data.task });
      return true;
    } catch (error) {
      this.#message("暂时无法核对提交结果。请重试核对，避免重复提交。", true);
      this.#emit("reviewerror", {
        taskId: pending.payload.file_task_id, operation: "verify", message: error.message,
      });
      return false;
    } finally {
      this.#busy = false;
      this.#syncStatus();
    }
  }

  #message(message, error = false) {
    this.#ui.message.textContent = message;
    this.#ui.message.hidden = !message;
    this.#ui.message.classList.toggle("error", error);
  }

  #setPlaceholder(state, detail = "") {
    const loading = state === "loading";
    this.#ui["review-header"].hidden = true;
    this.#ui.workspace.hidden = true;
    this.#ui.placeholder.hidden = false;
    this.#ui["placeholder-image"].hidden = loading;
    this.#ui["placeholder-spinner"].toggleAttribute("hidden", !loading);
    this.#ui["placeholder-title"].textContent = loading ? "正在加载审核任务…" :
      state === "error" ? "加载任务失败" : "尚未加载审核任务";
    this.#ui["placeholder-description"].textContent = loading ? "" :
      state === "error" ? detail : "加载协同任务后，可以查看原文与审核字段。";
  }

  #syncStatus() {
    const status = this.#ui.state;
    status.hidden = this.#state == null;
    status.dataset.status = String(this.#state);
    status.textContent = states[this.#state] || "状态未知";
    const editable = this.#fields.filter(field => field.editable);
    this.#ui.export.hidden = !this.#task;
    this.#ui.progress.textContent = this.#state === 2 && editable.length ?
      editable.filter(field => field.verification === 1).length + " / " + editable.length + " 已验证" : "";
    this.#ui.submit.disabled = this.#busy || Boolean(this.#loadRequest) ||
      (!this.#pending && (this.#state !== 2 || !editable.length || editable.some(field => !field.confirmed)));
    this.#ui["submit-label"].textContent = this.#pending ? "核对提交结果" : "通过";
    this.#ui.fields.inert = this.#busy || Boolean(this.#loadRequest) || Boolean(this.#pending);
  }

  #changed(field, rebuild = true, verification = field.verification) {
    field.verification = verification;
    field.confirmed = verification !== 2;
    if (rebuild) this.#renderFields(field);
    else {
      const card = this.#ui.fields.querySelector('[data-field="' + field.key + '"]');
      this.#syncFieldConfirmation(card, field);
    }
    this.#syncStatus();
    this.#emit("reviewchange", { ...this.getDraft(), confirmed: this.#fields.filter(item => item.verification === 1).map(item => item.name) });
  }

  #renderFields(field) {
    if (field) {
      const current = this.#ui.fields.querySelector('[data-field="' + field.key + '"]');
      current?.replaceWith(this.#renderField(field));
    } else {
      this.#ui.fields.replaceChildren(...this.#fields.map(item => this.#renderField(item)));
    }
    if (this.#activeValue) this.#selectFromPreview({ resultId: this.#activeValue }, false);
  }

  #firstSource(field) {
    return fieldValues(field).find(value => this.#hasSource(value));
  }

  #hasSource(value) {
    if (this.#nativeKind === "spreadsheet") return list(value.raw.references).length > 0;
    return !this.#nativeKind && value.sources.length > 0;
  }

  #syncFieldConfirmation(card, field) {
    const flag = card?.querySelector(".confirmation");
    if (!flag) return;
    const state = field.verification;
    const label = state === 1 ? "已验证" : state === 2 ? "待核验" : "未验证";
    flag.dataset.state = String(state);
    flag.setAttribute("aria-label", label);
    if (flag.tagName === "BUTTON") flag.setAttribute("aria-pressed", String(state === 1));
    drawIcon(flag.querySelector(".icon"), state === 1 ? "check" : state === 2 ? "alert" : "clock");
    flag.querySelector(".status-tooltip").textContent =
      state === 2 && typeof field.reason === "string" && field.reason ? field.reason : label;
  }

  #renderField(field) {
    const editable = this.#state === 2 && field.editable;
    const card = create("article", undefined, field.type === "table" ? "field has-table" : "field");
    card.dataset.field = field.key;
    const header = create("header", undefined, "field-heading");
    const confirmation = editable ?
      iconButton("", "clock", () => this.#changed(field, false, 1), { className: "confirmation" }) :
      create("span", undefined, "icon-button confirmation");
    if (!editable) {
      confirmation.tabIndex = 0;
      confirmation.append(glyph("clock"));
    }
    confirmation.removeAttribute("title");
    const tooltip = create("span", undefined, "status-tooltip");
    tooltip.id = "verification-" + field.key;
    tooltip.setAttribute("role", "tooltip");
    confirmation.setAttribute("aria-describedby", tooltip.id);
    confirmation.append(tooltip);
    header.append(confirmation);
    this.#syncFieldConfirmation(header, field);
    const heading = create("h4");
    const firstSource = this.#firstSource(field);
    if (firstSource) heading.append(button(field.name, () => this.#focus(firstSource, true), { className: "field-name" }));
    else heading.textContent = field.name;
    header.append(heading);
    const tools = create("div", undefined, "field-tools");
    header.append(tools);
    if (editable) {
      if (field.type === "table") {
        tools.append(iconButton("增加行", "plus", () => {
          const row = field.columns.map(column => ({
            raw: {
              field_key: column.field_key, field_name: column.field_name, field_type: column.field_type,
            },
            values: [valueDraft("")],
          }));
          field.rows.push(row);
          this.#changed(field);
          this.#focusEditor(row[0].values[0].resultId);
        }, { disabled: !field.columns.length }));
      } else {
        tools.append(iconButton("增加值", "plus", () => {
          const value = valueDraft("");
          field.values.push(value);
          this.#changed(field);
          this.#focusEditor(value.resultId);
        }));
      }
      tools.append(iconButton("还原", "reset", () => {
        field.values = structuredClone(field.initialValues);
        field.rows = structuredClone(field.initialRows);
        this.#changed(field, true, field.initialVerification);
      }, { description: "还原 " + field.name + " 打开时的协同值" }));
      tools.append(iconButton("设为无结果", "empty", () => {
        if (field.type === "table") field.rows = [];
        else field.values = Array.from({ length: Math.max(1, field.savedValueCount) }, (_, index) => ({
          ...(field.values[index] || field.originalValues[index] || valueDraft("")), text: "",
        }));
        this.#changed(field, true, 1);
      }, { description: "将 " + field.name + " 设为无结果" }));
    }
    card.append(header);
    if (field.type === "table") card.append(this.#renderTable(field, field.rows, editable));
    else if (field.values.length || editable) {
      const values = create("div", undefined, "values");
      const displayed = field.values.length ? field.values : [valueDraft("")];
      displayed.forEach((value, index) => {
        const remove = editable && displayed.length > 1 ? () => {
          field.values.splice(index, 1);
          this.#changed(field);
        } : null;
        const label = field.name + " · 值 " + (index + 1);
        const editor = this.#renderValue(field, value, label, editable, {
          remove, number: displayed.length > 1 ? index + 1 : null,
          onEdit: () => { if (!field.values.length) field.values.push(value); },
        });
        values.append(editor);
      });
      card.append(values);
    } else card.append(create("p", "无结果", "field-empty"));
    return card;
  }

  #focusEditor(resultId) {
    const editor = this.#ui.fields.querySelector('[data-result="' + CSS.escape(resultId) + '"] .value-input');
    editor?.focus();
    editor?.select();
  }

  #renderTable(field, rows, editable) {
    const wrap = create("div", undefined, "table-wrap");
    if (!rows.length) {
      if (!field.columns.length) {
        wrap.append(create("p", "无结果", "field-empty"));
        return wrap;
      }
    }
    const table = create("table");
    const header = table.createTHead().insertRow();
    for (const column of field.columns) {
      const th = create("th", column.field_name || column.field_key);
      th.scope = "col";
      header.append(th);
    }
    if (editable) {
      const th = create("th", undefined, "row-action");
      th.setAttribute("aria-label", "行操作");
      th.scope = "col";
      header.append(th);
    }
    const body = table.createTBody();
    rows.forEach((row, rowIndex) => {
      const line = body.insertRow();
      field.columns.forEach(column => {
        const cell = line.insertCell();
        const found = matchField(row.map(item => item.raw), column);
        const data = row.find(item => item.raw === found);
        if (!data) return;
        const label = (data.raw.field_name || data.raw.field_key) + " · 第 " + (rowIndex + 1) + " 行";
        const displayed = data.values.length || !editable ? data.values : [valueDraft("")];
        displayed.forEach(value => {
          const onEdit = () => {
            if (!data.values.length) data.values.push(value);
          };
          cell.append(this.#renderValue(field, value, label, editable, { onEdit, table: true }));
        });
      });
      if (editable) {
        const action = line.insertCell();
        action.className = "row-action";
        action.append(iconButton("删除", "trash", () => {
          rows.splice(rowIndex, 1);
          this.#changed(field);
        }, { description: "删除 " + field.name + " 第 " + (rowIndex + 1) + " 行" }));
      }
    });
    wrap.append(table);
    if (!rows.length) wrap.append(create("p", "无结果", "field-empty"));
    return wrap;
  }

  #renderValue(field, value, label, editable, { remove, onEdit, number, table = false } = {}) {
    const row = create("div", undefined, "value");
    if (value.resultId) row.dataset.result = value.resultId;
    if (number) {
      const index = create("span", String(number), "value-index");
      index.setAttribute("aria-hidden", "true");
      row.append(index);
    }
    const input = create(table ? "input" : "textarea", undefined, "value-input");
    if (table) input.type = "text";
    else input.rows = 1;
    input.value = value.text;
    input.readOnly = !editable;
    input.placeholder = "无结果";
    input.setAttribute("aria-label", label);
    input.addEventListener("focus", () => { void this.#focus(value); });
    input.addEventListener("pointerdown", () => {
      if (this.shadowRoot.activeElement === input) void this.#focus(value);
    });
    const description = valueDescription(value);
    const tooltip = description ? create("span", description, "value-tooltip") : null;
    if (tooltip) {
      tooltip.id = "value-description-" + value.resultId;
      tooltip.setAttribute("role", "tooltip");
      input.setAttribute("aria-describedby", tooltip.id);
    }
    if (editable) {
      input.addEventListener("blur", () => {
        if (field.verification !== 1 && !this.#busy && !this.#pending) this.#changed(field, false, 1);
      });
      input.addEventListener("input", () => {
        value.text = input.value;
        if (tooltip) tooltip.textContent = valueDescription(value);
        onEdit?.();
        this.#changed(field, false);
      });
    }
    row.append(input);
    if (tooltip) row.append(tooltip);
    if (remove) row.append(iconButton("删除", "minus", remove, { className: "remove", description: "删除 " + label }));
    return row;
  }

  async #focus(value, next = false) {
    if (this.#nativeKind === "spreadsheet") {
      if (!this.#nativePreview?.locate(value.raw.references)) return false;
      this.#selectFromPreview({ resultId: value.resultId });
      return true;
    }
    if (!value.sources.length || this.#ui.viewer.hidden) return false;
    const index = next ? (value.sourceIndex + 1) % value.sources.length : Math.max(0, value.sourceIndex);
    value.sourceIndex = index;
    return this.#ui.viewer.focusSource(value.sources[index].id);
  }

  #selectFromPreview(detail, scroll = true) {
    this.#activeValue = detail.resultId;
    this.#ui.fields.querySelector(".value.selected")?.classList.remove("selected");
    this.#ui.fields.querySelector(".field.selected")?.classList.remove("selected");
    const row = this.#ui.fields.querySelector('[data-result="' + CSS.escape(detail.resultId) + '"]');
    if (!row) return;
    row.classList.add("selected");
    row.closest(".field.has-table")?.classList.add("selected");
    if (!scroll) return;
    const viewport = this.#ui.fields.getBoundingClientRect();
    const target = row.getBoundingClientRect();
    if (target.top < viewport.top) this.#ui.fields.scrollTop += target.top - viewport.top;
    else if (target.bottom > viewport.bottom) this.#ui.fields.scrollTop += target.bottom - viewport.bottom;
    const table = row.closest(".table-wrap");
    if (table) {
      const bounds = table.getBoundingClientRect();
      const action = row.closest("tr").querySelector(".row-action");
      const end = action?.getBoundingClientRect().left ?? bounds.right;
      if (target.left < bounds.left) table.scrollLeft += target.left - bounds.left;
      else if (target.right > end) table.scrollLeft += target.right - end;
    }
  }

  #emit(type, detail, options = {}) {
    return this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true, ...options }));
  }
}

if (!customElements.get("adp-collaboration-review")) {
  customElements.define("adp-collaboration-review", AdpCollaborationReview);
}
