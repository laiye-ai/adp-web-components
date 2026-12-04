import { renderMarkdown } from "./markdown.js";

const ROWS = 60;
const COLUMNS = 24;
const CSS = `
  :host{display:block;min-width:0;height:100%;color:#182230;font:inherit}
  .preview{display:flex;flex-direction:column;min-height:0;height:100%;background:#fff}
  [hidden]{display:none!important}
  .filename,.tools{padding:.55rem .8rem;border-bottom:1px solid #e6eaf0}
  .filename{overflow-wrap:anywhere;color:#475467}
  .tools:empty{display:none}.scroll{min-height:0;overflow:auto;flex:1}
  .status{padding:1rem;color:#475467}.status[role=alert]{color:#b42318}
  button{font:inherit;cursor:pointer;color:inherit;background:#fff;border:1px solid #d0d5dd;border-radius:4px;padding:.3rem .55rem}
  button:disabled{opacity:.5;cursor:default}button[aria-pressed=true]{background:#eaf5ef;border-color:#2e855e}
  button:focus-visible{outline:2px solid #226746;outline-offset:1px}
  .tabs,.paging{display:flex;gap:.35rem;align-items:center;flex-wrap:wrap}
  .paging{margin-top:.4rem}.paging output{font-size:.82rem;color:#475467}
  .sheet{border-collapse:separate;border-spacing:0;table-layout:fixed;font:14px/1.4 system-ui,sans-serif}
  .sheet th,.sheet td{border-right:1px solid #e4e7ec;border-bottom:1px solid #e4e7ec;padding:0;min-height:28px}
  .sheet th{background:#f6f8fa;color:#475467;font-weight:500;min-width:3rem;text-align:center}
  .sheet thead th{position:sticky;top:0;z-index:2;height:28px}
  .sheet tbody th{position:sticky;left:0;z-index:1}.sheet thead th:first-child{left:0;z-index:3}
  .sheet td[data-selected]{outline:2px solid #258049;outline-offset:-2px;background:#eaf5ef!important}
  .cell{display:block;width:100%;height:100%;min-height:28px;padding:3px 6px;border:0;border-radius:0;background:transparent;text-align:inherit;overflow:hidden;text-overflow:ellipsis;white-space:inherit;color:inherit}
  .images{display:flex;gap:1rem;align-items:flex-start;flex-wrap:wrap;padding:1rem}.images:empty{display:none}
  .images figure{margin:0;max-width:100%;padding:.35rem}.images figure[data-selected]{outline:2px solid #258049}
  .images img{display:block;max-width:100%;max-height:420px;object-fit:contain}
  .markdown{min-width:0;width:100%;max-width:100%;padding:1rem 1.35rem;line-height:1.65;overflow-wrap:anywhere}
  .markdown pre{white-space:pre;overflow:auto;padding:.6rem;background:#f6f8fa}
  .markdown-image{display:inline-block;max-width:100%;vertical-align:middle}
  .markdown-image img{display:block;max-width:100%;height:auto}
  .markdown-image-unavailable{color:#6b7280;font-size:13px}
  .markdown-table-scroll{max-width:100%;overflow-x:auto;overscroll-behavior-inline:contain;margin:8px 0}
  .markdown-table-scroll:focus-visible{outline:2px solid #226746;outline-offset:1px}
  .markdown-table-scroll table{width:max-content;min-width:100%;border-collapse:collapse;font-size:13px;line-height:1.5}
  .markdown-table-scroll :is(th,td){min-width:64px;max-width:400px;border:1px solid #d0d5dd;padding:8px 12px;vertical-align:top;text-align:left;white-space:normal;overflow-wrap:anywhere}
  .markdown-table-scroll th{background:#f5f6f7;font-weight:600}
  .markdown-table-scroll :is(th,td)[align="center" i]{text-align:center}
  .markdown-table-scroll :is(th,td)[align="right" i]{text-align:right}
`;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function sameOriginUrl(value) {
  const url = new URL(value, window.location.href);
  if (!value || url.origin !== window.location.origin || url.username || url.password ||
      !["http:", "https:"].includes(url.protocol)) {
    throw new TypeError("预览地址必须属于当前站点。");
  }
  return url;
}

function columnName(index) {
  let name = "";
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
    name = String.fromCharCode(65 + (number - 1) % 26) + name;
  }
  return name;
}

function coordinates(address) {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/i.exec(address.trim());
  if (!match) return null;
  const column = [...match[1].toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
  return [Number(match[2]) - 1, column - 1];
}

function parseRange(address) {
  if (typeof address !== "string") return null;
  const [first, last = first] = address.split("!").at(-1).replaceAll("$", "").split(":");
  const start = coordinates(first);
  const end = coordinates(last);
  if (!start || !end) return null;
  return [Math.min(start[0], end[0]), Math.min(start[1], end[1]), Math.max(start[0], end[0]), Math.max(start[1], end[1])];
}

function rangeLabel([top, left, bottom, right]) {
  const start = `${columnName(left)}${top + 1}`;
  const end = `${columnName(right)}${bottom + 1}`;
  return start === end ? start : `${start}:${end}`;
}

function referenceValues(value) {
  const candidates = Array.isArray(value) ? value.flat(5) : [value];
  return candidates.flatMap(reference => {
    const source = reference?.source_location ?? reference?.sourceLocation ?? reference;
    const type = source?.type;
    const sheet = source?.sheet_index ?? source?.sheetIndex;
    const name = source?.sheet_name ?? source?.sheetName;
    const imageId = source?.image_id ?? source?.imageId;
    const range = parseRange(type === "sheet_image_region" ? source.anchor_range ?? source.anchorRange :
      source?.cell_range ?? source?.cellRange);
    return range && ["sheet_range", "sheet_image_region"].includes(type) ? [{ sheet, name, imageId, range }] : [];
  });
}

function visibleIndices(start, length, windowSize, hidden) {
  const indices = [];
  for (let index = start; index < Math.min(start + windowSize, length); index += 1) {
    if (!hidden.has(index)) indices.push(index);
  }
  return indices;
}

function sheetModel(sheet) {
  const size = sheet.size;
  if (!Array.isArray(size) || size.length !== 2 || !size.every(value => Number.isSafeInteger(value) && value >= 0) ||
      size[0] > 1_048_576 || size[1] > 16_384) throw new Error("工作表大小不正确。");
  return {
    ...sheet,
    cells: new Map((sheet.cells ?? []).map(([row, column, value, style]) => [`${row},${column}`, { value, style }])),
    widths: new Map(sheet.column_widths ?? []), heights: new Map(sheet.row_heights ?? []),
    hiddenRows: new Set(sheet.hidden_rows ?? []), hiddenColumns: new Set(sheet.hidden_columns ?? []),
  };
}

function cellsInView(sheet, rows, columns) {
  const spans = new Map();
  const covered = new Set();
  for (const range of sheet.merges ?? []) {
    const [top, left, bottom, right] = range;
    const rowsInRange = rows.filter(row => row >= top && row <= bottom);
    const columnsInRange = columns.filter(column => column >= left && column <= right);
    if (!rowsInRange.length || !columnsInRange.length) continue;
    const start = `${rowsInRange[0]},${columnsInRange[0]}`;
    spans.set(start, { rows: rowsInRange.length, columns: columnsInRange.length, range, cell: `${top},${left}` });
    for (const row of rowsInRange) {
      for (const column of columnsInRange) {
        const key = `${row},${column}`;
        if (key !== start) covered.add(key);
      }
    }
  }
  return { spans, covered };
}

function overlaps(left, right) {
  return left[0] <= right[2] && left[2] >= right[0] && left[1] <= right[3] && left[3] >= right[1];
}

export function matchesReviewSpreadsheetSelection(references, selection) {
  const [selected] = referenceValues(selection);
  if (!selected) return false;
  return referenceValues(references).some(reference => {
    const sameSheet = reference.sheet != null && selected.sheet != null
      ? Number(reference.sheet) === Number(selected.sheet)
      : Boolean(reference.name) && reference.name === selected.name;
    return sameSheet && overlaps(reference.range, selected.range);
  });
}

function sizeInPixels(value, fallback) {
  return `${Number.isFinite(value) ? Math.max(24, Math.min(value, 480)) : fallback}px`;
}

function formatCell(cell, style) {
  if (!style) return;
  if (style.bold) cell.style.fontWeight = "700";
  if (style.italic) cell.style.fontStyle = "italic";
  if (style.wrap_text) cell.style.whiteSpace = "normal";
  if (style.font_color) cell.style.color = style.font_color;
  if (style.fill_color) cell.style.backgroundColor = style.fill_color;
  if (style.horizontal_alignment) cell.style.textAlign = style.horizontal_alignment;
}

/** Display same-origin Markdown or an ADP workbook manifest in an existing review pane. */
export function createReviewDocumentPreview(container) {
  const wrapper = element("div");
  wrapper.style.height = "100%";
  container.replaceChildren(wrapper);
  const shadow = wrapper.attachShadow({ mode: "open" });
  const layout = element("section", "preview");
  const filename = element("div", "filename");
  const tools = element("div", "tools");
  const scroller = element("div", "scroll");
  filename.hidden = true;
  layout.append(filename, tools, scroller);
  shadow.append(element("style", "", CSS), layout);

  let request;
  let sheets = [];
  let activeSheet;
  let rowStart = 0;
  let columnStart = 0;
  let selection;

  function status(message, error = false) {
    const node = element("p", "status", message);
    node.setAttribute("role", error ? "alert" : "status");
    scroller.replaceChildren(node);
  }

  function markSelection() {
    for (const cell of scroller.querySelectorAll("td[data-range]")) {
      cell.toggleAttribute("data-selected", !!selection && overlaps(cell.dataset.range.split(",").map(Number), selection.range));
    }
    for (const image of scroller.querySelectorAll("figure[data-image]")) {
      image.toggleAttribute("data-selected", image.dataset.image === selection?.imageId);
    }
  }

  function selectCell(range) {
    selection = { range };
    markSelection();
    container.dispatchEvent(new CustomEvent("adpreviewselection", { bubbles: true, composed: true, detail: {
      type: "sheet_range", sheet_index: activeSheet.id, sheet_name: activeSheet.name, cell_range: rangeLabel(range),
    } }));
  }

  function button(label, action, disabled = false) {
    const result = element("button", "", label);
    result.type = "button";
    result.disabled = disabled;
    result.addEventListener("click", action);
    return result;
  }

  function renderSheet() {
    const sheet = activeSheet;
    const [rowCount, columnCount] = sheet.size;
    const tabs = element("div", "tabs");
    tabs.setAttribute("aria-label", "工作表");
    for (const item of sheets) {
      const tab = button(item.name, () => {
        activeSheet = item;
        rowStart = columnStart = 0;
        selection = undefined;
        renderSheet();
      });
      tab.setAttribute("aria-pressed", String(item === sheet));
      tabs.append(tab);
    }
    const paging = element("div", "paging");
    const rowEnd = Math.min(rowCount, rowStart + ROWS);
    const columnEnd = Math.min(columnCount, columnStart + COLUMNS);
    const move = (row, column) => () => {
      rowStart = Math.max(0, row);
      columnStart = Math.max(0, column);
      renderSheet();
    };
    if (rowCount > ROWS || columnCount > COLUMNS) {
      paging.append(button("上一组行", move(rowStart - ROWS, columnStart), rowStart === 0),
        button("下一组行", move(rowStart + ROWS, columnStart), rowEnd === rowCount),
        button("上一组列", move(rowStart, columnStart - COLUMNS), columnStart === 0),
        button("下一组列", move(rowStart, columnStart + COLUMNS), columnEnd === columnCount),
        element("output", "", `${rowStart + 1}–${rowEnd} 行 · ${columnName(columnStart)}–${columnName(columnEnd - 1)} 列`));
    }
    tools.replaceChildren(tabs, paging);

    const table = element("table", "sheet");
    table.setAttribute("aria-label", sheet.name);
    const rows = visibleIndices(rowStart, rowCount, ROWS, sheet.hiddenRows);
    const columns = visibleIndices(columnStart, columnCount, COLUMNS, sheet.hiddenColumns);
    const { spans, covered } = cellsInView(sheet, rows, columns);
    const widths = element("colgroup");
    widths.append(element("col"));
    for (const column of columns) {
      const width = element("col");
      width.style.width = sizeInPixels(sheet.widths.get(column), 120);
      widths.append(width);
    }
    table.append(widths);
    table.style.width = `${48 + columns.reduce((sum, column) => sum + parseInt(sizeInPixels(sheet.widths.get(column), 120), 10), 0)}px`;
    const heading = table.createTHead().insertRow();
    heading.append(element("th", "", ""));
    for (const column of columns) {
      const headingCell = element("th", "", columnName(column));
      headingCell.scope = "col";
      heading.append(headingCell);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const line = body.insertRow();
      line.style.height = sizeInPixels(sheet.heights.get(row), 28);
      const rowNumber = element("th", "", row + 1);
      rowNumber.scope = "row";
      line.append(rowNumber);
      for (const column of columns) {
        const key = `${row},${column}`;
        if (covered.has(key)) continue;
        const span = spans.get(key);
        const range = span?.range ?? [row, column, row, column];
        const record = sheet.cells.get(span?.cell ?? key);
        const cell = line.insertCell();
        cell.dataset.range = range.join(",");
        if (span) {
          cell.rowSpan = span.rows;
          cell.colSpan = span.columns;
        }
        formatCell(cell, sheet.styles?.[record?.style]);
        const value = button(record?.value ?? "", () => selectCell(range));
        value.className = "cell";
        value.setAttribute("aria-label", `${rangeLabel(range)} ${record?.value ?? ""}`.trim());
        if (record?.value) value.title = record.value;
        cell.append(value);
      }
    }
    const images = element("div", "images");
    for (const image of sheet.images ?? []) {
      let url;
      try {
        url = sameOriginUrl(image.artifact_ref);
      } catch {
        continue;
      }
      const figure = element("figure");
      figure.dataset.image = image.id;
      const img = element("img");
      img.src = url.href;
      img.alt = image.anchor_range ? `内嵌图片 ${image.anchor_range}` : "内嵌图片";
      figure.append(img, element("figcaption", "", image.anchor_range));
      images.append(figure);
    }
    scroller.replaceChildren(table, images);
    scroller.scrollTo(0, 0);
    markSelection();
  }

  function clear() {
    request?.abort();
    request = undefined;
    sheets = [];
    activeSheet = selection = undefined;
    rowStart = columnStart = 0;
    filename.hidden = true;
    filename.textContent = "";
    tools.replaceChildren();
    scroller.replaceChildren();
  }

  async function show({ kind, url, name }) {
    clear();
    if (!["markdown", "spreadsheet"].includes(kind)) throw new TypeError("不支持的文档预览类型。");
    filename.textContent = name ?? "";
    filename.hidden = !name;
    request = new AbortController();
    const { signal } = request;
    status("正在读取原文…");
    try {
      const response = await fetch(sameOriginUrl(url), { signal, mode: "same-origin", redirect: "error" });
      if (!response.ok) throw new Error(`读取原文失败（${response.status}）`);
      if (kind === "markdown") {
        const content = new TextDecoder("utf-8", { fatal: true }).decode(await response.arrayBuffer());
        if (signal.aborted) return false;
        const article = element("article", "markdown");
        article.append(renderMarkdown(content));
        scroller.replaceChildren(article);
      } else {
        const manifest = await response.json();
        if (signal.aborted) return false;
        if (!Array.isArray(manifest.sheets) || !manifest.sheets.length) throw new Error("工作簿没有可预览的工作表。");
        sheets = manifest.sheets.map(sheetModel);
        activeSheet = sheets[0];
        renderSheet();
      }
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      status(error instanceof Error ? error.message : "读取原文失败。", true);
      throw error;
    }
  }

  function locate(references) {
    for (const location of referenceValues(references)) {
      const sheet = sheets.find(item => Number(item.id) === Number(location.sheet)) ??
        sheets.find(item => item.name === location.name);
      if (!sheet) continue;
      const [row, column] = location.range;
      if (row >= sheet.size[0] || column >= sheet.size[1]) continue;
      activeSheet = sheet;
      rowStart = Math.floor(row / ROWS) * ROWS;
      columnStart = Math.floor(column / COLUMNS) * COLUMNS;
      selection = location;
      renderSheet();
      const target = scroller.querySelector("figure[data-selected]") ?? scroller.querySelector("td[data-selected]");
      target?.scrollIntoView({ block: "nearest", inline: "nearest" });
      return true;
    }
    return false;
  }

  return Object.freeze({ show, locate, clear });
}
