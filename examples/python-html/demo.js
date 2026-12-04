import "/adp-web-components/document-viewer.js";
import "/adp-web-components/collaboration-review.js";

const get = (id) => document.getElementById(id);
const ui = Object.fromEntries([
  "refresh", "applications", "app-status", "create-panel", "create-app", "fields", "add-field",
  "field-template", "tab-parse", "tab-extract", "panel-parse", "panel-extract", "process-document",
  "parse-app", "parse-mode", "extract-app", "document-file", "run", "job-status", "viewer",
  "raw-result", "raw-json", "rename-dialog", "rename-app", "rename-status", "cancel-rename",
].map((id) => [id, get(id)]));
let method = "parse";
let busy = false;
let sessionChanging = false;
let sessionGeneration = 0;
if (new URLSearchParams(location.search).get("review-transport") === "sdk") {
  get("review").setAttribute("transport", "sdk");
  get("review").setAttribute("endpoint", "/adp-sdk");
}
const uploadHint = "支持 PDF、PNG、JPEG，不超过 25 MiB";
const maxFileSize = 25 * 1024 * 1024;

function validateFile(file) {
  if (!/\.(?:pdf|png|jpe?g)$/i.test(file.name)) return "请选择 PDF、PNG 或 JPEG 文件。";
  if (file.size === 0) return "文件不能为空。";
  if (file.size > maxFileSize) return "文件不能超过 25 MiB。";
  return "";
}

function showSelection(file) {
  const hint = file ? `已选择 ${file.name}，请点击“${ui.run.textContent}”。` : uploadHint;
  ui.viewer.setAttribute("upload-hint", hint);
}

ui.viewer.addEventListener("uploadrequest", () => {
  if (!busy) ui["document-file"].click();
});
ui.viewer.addEventListener("filesdrop", event => {
  if (busy) return;
  const files = event.detail?.files || [];
  const error = files.length !== 1 ? "请拖入一个文件。" : validateFile(files[0]);
  if (error) {
    ui["document-file"].value = "";
    status("job-status", error, true);
    ui.viewer.setAttribute("upload-hint", error);
    return;
  }
  const transfer = new DataTransfer();
  transfer.items.add(files[0]);
  ui["document-file"].files = transfer.files;
  ui["document-file"].dispatchEvent(new Event("change", { bubbles: true }));
});
ui["document-file"].addEventListener("change", () => {
  const file = ui["document-file"].files[0];
  const error = file && validateFile(file);
  if (error) {
    ui["document-file"].value = "";
    status("job-status", error, true);
    ui.viewer.setAttribute("upload-hint", error);
    return;
  }
  showSelection(file);
  status("job-status", file ? `已选择 ${file.name}。` : "");
});

get("review-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  const message = get("review-status");
  const review = get("review");
  const taskId = get("review-task-id").value.trim();
  let handledByReview = false;
  const onReviewError = event => {
    if (event.detail?.operation === "load" && event.detail.taskId === taskId) handledByReview = true;
  };
  review.addEventListener("reviewerror", onReviewError);
  button.disabled = true;
  message.textContent = "";
  message.classList.remove("error");
  try {
    await review.load(taskId);
  } catch (error) {
    if (!handledByReview) {
      message.textContent = error.message || "加载审核任务失败。";
      message.classList.add("error");
    }
  } finally {
    review.removeEventListener("reviewerror", onReviewError);
    button.disabled = false;
  }
});

// These controls belong to the host page and use only the component's public API.
get("marker-color").addEventListener("input", event => {
  const color = event.target.value;
  ui.viewer.style.setProperty("--adp-marker-fill", color + "40");
  ui.viewer.style.setProperty("--adp-marker-stroke", color + "aa");
  ui.viewer.style.setProperty("--adp-marker-hover-fill", color + "66");
  ui.viewer.style.setProperty("--adp-marker-hover-stroke", color);
});
get("selected-marker-color").addEventListener("input", event => {
  const color = event.target.value;
  ui.viewer.style.setProperty("--adp-marker-selected-fill", color + "80");
  ui.viewer.style.setProperty("--adp-marker-selected-stroke", color);
  ui.viewer.style.setProperty("--adp-result-selected-background", color + "26");
  ui.viewer.style.setProperty("--adp-accent-color", color);
});
get("reset-viewer-colors").addEventListener("click", () => {
  for (const name of ["fill", "stroke", "hover-fill", "hover-stroke", "selected-fill", "selected-stroke"]) {
    ui.viewer.style.removeProperty("--adp-marker-" + name);
  }
  ui.viewer.style.removeProperty("--adp-result-selected-background");
  ui.viewer.style.removeProperty("--adp-accent-color");
  get("marker-color").value = "#0e5ef3";
  get("selected-marker-color").value = "#ff7d00";
});
function updateCustomToolbar(state) {
  const toolbar = ui.viewer.querySelector('[slot="toolbar"]');
  if (!toolbar) return;
  const action = name => toolbar.querySelector('[data-viewer-action="' + name + '"]');
  toolbar.querySelector("[data-viewer-page]").textContent = state.page == null ? "—" : state.page + " / " + state.pageCount;
  toolbar.querySelector("[data-viewer-zoom]").textContent = Math.round(state.zoom * 100) + "%";
  action("previous").disabled = !state.canPrevious;
  action("next").disabled = !state.canNext;
  action("smaller").disabled = !state.canZoom || state.zoom <= state.minZoom;
  action("larger").disabled = !state.canZoom || state.zoom >= state.maxZoom;
  action("fit").disabled = !state.canZoom;
}
ui.viewer.addEventListener("viewchange", event => updateCustomToolbar(event.detail));
get("custom-toolbar-toggle").addEventListener("change", event => {
  ui.viewer.querySelector('[slot="toolbar"]')?.remove();
  if (!event.target.checked) return;
  ui.viewer.append(get("viewer-toolbar-template").content.cloneNode(true));
  const actions = {
    previous: () => ui.viewer.previousPage(), next: () => ui.viewer.nextPage(),
    smaller: () => ui.viewer.zoomOut(), larger: () => ui.viewer.zoomIn(), fit: () => ui.viewer.fitWidth(),
  };
  for (const button of ui.viewer.querySelectorAll("[data-viewer-action]")) {
    button.addEventListener("click", actions[button.dataset.viewerAction]);
  }
  updateCustomToolbar(ui.viewer.getState());
});

function status(place, message, error = false) {
  ui[place].textContent = message;
  ui[place].classList.toggle("error", error);
}

async function api(path, method = "GET", data) {
  const requestGeneration = sessionGeneration;
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    ...(data === undefined ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  });
  if (path !== "/api/session" && requestGeneration !== sessionGeneration) {
    throw new Error("会话已切换，请重新操作。");
  }
  if (response.status === 204) return null;
  const result = await response.json();
  if (path !== "/api/session" && requestGeneration !== sessionGeneration) {
    throw new Error("会话已切换，请重新操作。");
  }
  if (!response.ok || result.error) {
    throw new Error(result.error?.message || result.message || "请求失败（" + response.status + "）");
  }
  return result;
}

function clearSessionResults() {
  // Cancel outstanding viewer loads before discarding references from the previous session.
  ui.viewer.request?.abort();
  ui.viewer.reset();
  const review = get("review");
  review.replaceWith(review.cloneNode(false));
  get("review-task-id").value = "";
  get("review-status").textContent = "";
  ui.applications.replaceChildren();
  fillSelect(ui["extract-app"], [], "选择应用", "");
  fillSelect(ui["parse-app"], [], "通用文档解析（默认）", "");
  ui["raw-result"].hidden = true;
  ui["raw-json"].textContent = "";
  status("app-status", "");
  status("job-status", "");
}

function sessionStatus(message, error = false) {
  const element = get("api-key-status");
  element.textContent = message;
  element.classList.toggle("error", error);
}

async function changeSession(clear = false) {
  if (sessionChanging) return;
  if (busy || get("review-form").querySelector('button[type="submit"]').disabled) {
    sessionStatus("请等待当前任务完成后再切换 API Key。", true);
    return;
  }
  const input = get("api-key");
  const key = input.value.trim();
  if (!clear && !key) {
    sessionStatus("请先填写 API Key。", true);
    input.focus();
    return;
  }
  sessionChanging = true;
  get("save-api-key").disabled = true;
  get("clear-api-key").disabled = true;
  try {
    await api("/api/session", clear ? "DELETE" : "POST", clear ? undefined : { api_key: key });
    sessionGeneration += 1;
    input.value = "";
    clearSessionResults();
    sessionStatus(clear ? "已清除当前会话的 API Key。" : "API Key 已设置，可开始体验。");
    if (!clear) {
      try { await refreshApplications(); }
      catch (error) { status("app-status", error.message, true); }
    }
  } catch (error) {
    sessionStatus(error.message, true);
  } finally {
    sessionChanging = false;
    get("save-api-key").disabled = false;
    get("clear-api-key").disabled = false;
  }
}

get("save-api-key").addEventListener("click", () => changeSession());
get("clear-api-key").addEventListener("click", () => changeSession(true));
get("api-key").addEventListener("keydown", event => {
  if (event.key === "Enter") { event.preventDefault(); void changeSession(); }
});

function option(label, value) {
  return new Option(label, value);
}

function fillSelect(select, apps, placeholder, selected) {
  select.replaceChildren(option(placeholder, ""));
  apps.forEach((app) => select.add(option(app.name || app.id, app.id)));
  if (apps.some((app) => app.id === selected)) select.value = selected;
}

function drawApplications(apps) {
  ui.applications.replaceChildren();
  if (!apps.length) {
    const message = document.createElement("p");
    message.className = "empty";
    message.textContent = "暂无高速抽取应用，可在下方新建。";
    ui.applications.append(message);
  }
  for (const app of apps) {
    const row = document.createElement("div");
    row.className = "app-item";
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = app.name || app.id;
    const id = document.createElement("small");
    id.textContent = app.id;
    details.append(name, id);
    const actions = document.createElement("div");
    actions.className = "app-actions";
    const rename = document.createElement("button");
    rename.type = "button";
    rename.className = "secondary";
    rename.textContent = "重命名";
    rename.setAttribute("aria-label", "重命名应用 " + name.textContent);
    rename.addEventListener("click", () => {
      ui["rename-app"].dataset.appId = app.id;
      ui["rename-app"].elements.name.value = app.name;
      status("rename-status", "");
      ui["rename-dialog"].showModal();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary";
    remove.textContent = "删除";
    remove.setAttribute("aria-label", "删除应用 " + name.textContent);
    remove.addEventListener("click", async () => {
      if (!window.confirm("删除应用「" + name.textContent + "」？")) return;
      remove.disabled = true;
      try {
        await api("/api/apps/" + encodeURIComponent(app.id), "DELETE");
        await refreshApplications();
        status("app-status", "已删除应用。");
      } catch (error) {
        status("app-status", error.message, true);
      } finally {
        remove.disabled = false;
      }
    });
    actions.append(rename, remove);
    row.append(details, actions);
    ui.applications.append(row);
  }
}

async function refreshApplications(pickApp = ui["extract-app"].value) {
  ui.refresh.disabled = true;
  try {
    const { apps, parseApps } = await api("/api/apps");
    drawApplications(apps);
    fillSelect(ui["extract-app"], apps, "选择应用", pickApp);
    if (parseApps?.length) {
      fillSelect(ui["parse-app"], parseApps, "通用文档解析（默认）", ui["parse-app"].value);
    }
  } finally {
    ui.refresh.disabled = false;
  }
}

function addField() {
  const fragment = ui["field-template"].content.cloneNode(true);
  const field = fragment.querySelector(".field");
  field.querySelector(".remove-field").addEventListener("click", () => {
    if (ui.fields.children.length > 1) field.remove();
    else field.querySelectorAll("input").forEach((input) => { input.value = ""; });
  });
  ui.fields.append(fragment);
  return field;
}

function use(kind) {
  method = kind;
  for (const option of ["parse", "extract"]) {
    const selected = method === option;
    const tab = ui["tab-" + option];
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    ui["panel-" + option].hidden = !selected;
  }
  ui["extract-app"].required = method === "extract";
  ui.run.textContent = method === "parse" ? "运行解析" : "运行高速抽取";
  ui.viewer.setAttribute("empty-result-title", method === "parse" ? "解析结果" : "抽取结果");
  showSelection(ui["document-file"].files[0]);
}

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result).split(",", 2)[1]));
    reader.addEventListener("error", () => reject(new Error("无法读取所选文件。")));
    reader.readAsDataURL(file);
  });
}

ui.refresh.addEventListener("click", async () => {
  try {
    await refreshApplications();
    status("app-status", "应用列表已刷新。");
  } catch (error) {
    status("app-status", error.message, true);
  }
});
ui["add-field"].addEventListener("click", () => addField().querySelector(".field-name").focus());
ui["cancel-rename"].addEventListener("click", () => ui["rename-dialog"].close());
ui["rename-app"].addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('[type="submit"]');
  const name = form.elements.name.value.trim();
  if (!name) {
    status("rename-status", "请填写应用名称。", true);
    return;
  }
  submit.disabled = true;
  try {
    await api("/api/apps/" + encodeURIComponent(form.dataset.appId), "PATCH", { name });
    ui["rename-dialog"].close();
    await refreshApplications();
    status("app-status", "已更新应用名称。");
  } catch (error) {
    status(ui["rename-dialog"].open ? "rename-status" : "app-status", error.message, true);
  } finally {
    submit.disabled = false;
  }
});

ui["create-app"].addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('[type="submit"]');
  const name = form.elements.name.value.trim();
  const fields = [...ui.fields.children].map((field) => ({
    name: field.querySelector(".field-name").value.trim(),
    prompt: field.querySelector(".field-prompt").value.trim(),
  }));
  if (!name || fields.some((field) => !field.name)) {
    status("app-status", "请填写应用名称和字段名称。", true);
    return;
  }
  submit.disabled = true;
  status("app-status", "正在创建…");
  try {
    const result = await api("/api/apps", "POST", { name, fields });
    const app = result.app;
    form.reset();
    ui.fields.replaceChildren();
    addField();
    ui["create-panel"].open = false;
    await refreshApplications(app.id);
    if (![...ui["extract-app"].options].some((entry) => entry.value === app.id)) {
      ui["extract-app"].add(option(app.name || app.id, app.id));
      ui["extract-app"].value = app.id;
    }
    status("app-status", "已创建「" + (app.name || name) + "」。");
  } catch (error) {
    status("app-status", error.message, true);
  } finally {
    submit.disabled = false;
  }
});

for (const kind of ["parse", "extract"]) {
  const tab = ui["tab-" + kind];
  tab.addEventListener("click", () => use(kind));
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const target = event.key === "Home" ? "parse" : event.key === "End" ? "extract" : (kind === "parse" ? "extract" : "parse");
    use(target);
    ui["tab-" + target].focus();
  });
}

ui["process-document"].addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  const kind = method;
  const file = ui["document-file"].files[0];
  if (!file) return;
  const appId = ui[kind === "parse" ? "parse-app" : "extract-app"].value;
  const label = kind === "parse" ? "解析" : "高速抽取";
  const controls = [ui.run, ui["document-file"], ui["tab-parse"], ui["tab-extract"],
    ui["parse-app"], ui["parse-mode"], ui["extract-app"]];
  const previousDisabled = controls.map(control => control.disabled);
  busy = true;
  try {
    controls.forEach(control => { control.disabled = true; });
    status("job-status", label + "处理中…");
    ui.viewer.setProcessing(true, label + "处理中…");
    const data = { file_name: file.name, file_base64: await readBase64(file) };
    if (appId) data.app_id = appId;
    if (kind === "parse") data.mode = ui["parse-mode"].value;
    const result = await api("/api/" + kind, "POST", data);
    await ui.viewer.load(result.ref);
    ui["raw-result"].hidden = !result.result;
    ui["raw-result"].open = false;
    ui["raw-json"].textContent = result.result ? JSON.stringify(result.result, null, 2) : "";
    status("job-status", label + "完成。");
  } catch (error) {
    status("job-status", error.message, true);
  } finally {
    ui.viewer.setProcessing(false);
    busy = false;
    controls.forEach((control, index) => { control.disabled = previousDisabled[index]; });
  }
});

addField();
api("/api/session").then(async ({ configured }) => {
  if (!configured) {
    sessionStatus("请先填写 API Key，再体验文档处理或人机协同。");
    return;
  }
  sessionStatus("当前会话已设置 API Key。");
  try { await refreshApplications(); }
  catch (error) { status("app-status", error.message, true); }
}).catch(error => sessionStatus(error.message, true));
