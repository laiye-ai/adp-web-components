# ADP Web Components

[English](README.md) · **简体中文**

来也 ADP 提供两个可在普通 HTML、React 或 Vue 中使用的原生 Web 组件。

| 组件 | 用途 |
| --- | --- |
| `<adp-document-viewer>` | 对照原文查看解析出的 Markdown 和抽取字段，点击结果即可定位到对应页面和区域。 |
| `<adp-collaboration-review>` | 对照原文修改、确认审核字段，提交审核结果，或导出为 XLSX、JSON 和 Markdown。 |

## 安装

在使用前端打包工具的项目中运行（Node.js 22+）：

```sh
npm install @laiye-adp/web-components
```

按需导入组件：

```js
import "@laiye-adp/web-components/document-viewer";
import "@laiye-adp/web-components/collaboration-review";
```

普通 HTML 页面也可以直接加载 ES 模块。将本仓库根目录的 JS、CSS 文件及 `assets/`、`vendor/` 目录按原结构部署到同源静态目录，如 `/adp-web-components/`。直接预览 PDF 的配置见下文。

## 运行示例

在仓库根目录运行以下命令，需要 Python 3.10+ 和 Node.js 22+。

```sh
npm ci
python -m pip install laiye-adp-sdk==2.0.0
python examples/python-html/server.py --region cn --port 18767
```

打开 [本地示例](http://127.0.0.1:18767/) 体验文档查看和人机协同审核。使用全球区账号时，将 `--region cn` 改为 `--region global`。[示例说明](examples/python-html/README.md)

## 最小接入

PDF 结果若提供同一次处理的分页预览，组件优先使用 `pages[].preview` 和对应页的实际宽高叠加定位区域。Python 示例的 Viewer Handler 已提供同源分页图。字段名称、字段值和 Markdown 块均可直接点击联动。

原文的所有页面按顺序纵向连续排列，可以向下滚动阅读。滚动时工具栏跟随更新当前页码，翻页按钮、`PageUp` 和 `PageDown` 滚到对应页面。点击字段、Markdown 块或原文标注时，在对应面板内平滑定位并高亮，已渲染页面保持原位。

画布上的普通鼠标滚轮连续滚动页面，按住 `Ctrl`（macOS 使用 `⌘`）并滚动时，以指针位置为中心缩放，范围为 25%～400%。按住鼠标左键可以拖动平移，工具栏提供适应宽度。画布获得焦点后，`+`、`-` 调整缩放，`0` 适应宽度。右侧结果面板独立滚动。组件遵循系统减少动态效果设置。

```html
<script type="module" src="/adp-web-components/document-viewer.js"></script>
<adp-document-viewer id="viewer" endpoint="/adp-sdk"></adp-document-viewer>
<script type="module">
  await customElements.whenDefined("adp-document-viewer");
  const viewer = document.getElementById("viewer");
  await viewer.load({ kind: "extract", id: "your-result-id" });
</script>
```

`ref` 由业务后端返回，包含 `kind: "parse" | "extract"` 和 `id`。引用 ID 由所用 SDK 适配方式决定，不要求浏览器知道业务存储或直接访问 ADP。异步任务尚未完成时，业务侧应查询原任务状态，完成后再调用 `load`；组件不会自动轮询或重新提交任务。

### 与三种服务端 SDK 配合

```text
浏览器文档查看组件 ──POST /adp-sdk──> 业务服务中的 Viewer Handler
                     ──GET 预览地址──> 业务服务中的文件访问接口
                                           │
                                      ADP 服务端 SDK
                                           │
                                       ADP OpenAPI
```

业务服务仍然可以使用 SDK 实现自己的应用列表、文档提交和其他功能；`/adp-sdk` 是配套的查看入口。两类接口可以共存。API Key 留在业务服务端，POST 查看请求和 GET 预览请求均沿用业务系统的登录与文档权限检查。

| SDK | 配套方式与说明 |
| --- | --- |
| [Python](https://github.com/laiye-ai/adp-sdk-python/blob/main/README_CN.md) | 用 `ViewerStore` 注册同步结果或异步任务，`ViewerHandler.handle` 分发 POST，`asset` 提供原文件和分页图 |
| [Node.js](https://github.com/laiye-ai/adp-sdk-nodejs/blob/main/README_CN.md) | 用 `createViewerHandler` 查询异步任务，或通过 `resolve` 读取已有同步结果；预览文件 GET 由业务服务提供 |
| [Java](https://github.com/laiye-ai/adp-sdk-java/blob/main/README_CN.md) | 用 `ViewerHandler.dispatch` / `asHttpHandler` 查询已有异步解析或抽取任务；同步结果可由业务侧转成查看结果后通过 `show` 展示 |

三种适配器目前并非完全相同：Python 已提供 PDF 分页图与缓存；Node.js、Java 的内置适配器不自动补齐 PDF 分页图。对应语言 README 中有实际接法和位置联动限制。

统一查看请求为：

```json
{
  "version": 1,
  "action": "viewer.result",
  "ref": { "kind": "extract", "id": "业务后端提供的查看引用" }
}
```

`load(ref)` 请求 `viewer.result`；同一协议还有 `task.status` 和 `viewer.preview`，供业务侧检查状态或取得预览描述。返回 `409` 表示结果尚不可展示，应由业务侧处理后再续查原任务。返回 `401` / `404` 时按业务权限或引用有效期处理。

业务接口也可以直接返回符合查看契约的数据：

```js
const response = await fetch("/your-business-api/document-result", { credentials: "same-origin" });
if (!response.ok) throw new Error("读取文档结果失败");
await viewer.show(await response.json());
```

传给 `show` 的是标准化查看结果，不能直接传 ADP OpenAPI 的原始响应。`usage` 等业务信息应由业务页面从原始响应中单独展示。

### 组件属性

| 属性 | 默认值 | 用途 |
| --- | --- | --- |
| `endpoint` | `/adp-sdk` | 与组件同源的查看 POST 接口；后端 Handler 应挂载在相同路径 |
| `pdf-base` | 组件目录下的可选 PDF 资源目录 | 自托管 PDF 渲染资源的同源目录，以 `/` 结尾 |
| `hide-toolbar` | 不设置 | 隐藏原文工具栏，方便使用组件外部的按钮 |
| `source-only` | 不设置 | 只显示原文画布，隐藏内置结果栏；画布外观与默认双栏模式一致 |
| `upload-hint` | 不设置 | 设置空白上传区域的说明，例如宿主支持的文件格式和大小 |
| `empty-result-title` | `识别结果` | 设置未加载文档时结果栏的标题；加载结果后由结果类型决定标题 |

接口地址、原文件预览及分页图 URL 必须同源。需要跨系统接入时，由业务服务挂载同源入口，而不是把 API Key 传给组件。

## 颜色与外观

未选中的原文区域默认使用蓝色描边，悬停和选中时使用橙色描边。通过组件宿主上的 CSS 自定义属性可以分别调整描边及填充，无须访问 Shadow DOM，也不会修改结果数据。

```css
adp-document-viewer {
  --adp-viewer-height: 640px;
  --adp-accent-color: #6d28d9;
  --adp-marker-fill: rgb(109 40 217 / 20%);
  --adp-marker-stroke: rgb(109 40 217 / 55%);
  --adp-marker-hover-fill: rgb(109 40 217 / 32%);
  --adp-marker-hover-stroke: #7c3aed;
  --adp-marker-selected-fill: rgb(109 40 217 / 42%);
  --adp-marker-selected-stroke: #5b21b6;
  --adp-result-selected-background: #f3e8ff;
}
```

运行时可直接改色，例如 `viewer.style.setProperty("--adp-marker-fill", "rgb(37 99 235 / 24%)")`，当前已显示的标记立即生效。

| 属性 | 用途 |
| --- | --- |
| `--adp-marker-fill`、`--adp-marker-stroke` | 原文未选中标记的填充、边框 |
| `--adp-marker-hover-fill`、`--adp-marker-hover-stroke` | 原文标记悬停、键盘聚焦状态 |
| `--adp-marker-selected-fill`、`--adp-marker-selected-stroke` | 原文选中标记 |
| `--adp-result-hover-background`、`--adp-result-selected-background` | 结果项悬停、选中背景 |
| `--adp-text-color`、`--adp-muted-color`、`--adp-accent-color` | 正文、辅助文字、强调色 |
| `--adp-surface-color`、`--adp-canvas-background`、`--adp-border-color` | 面板背景、画布背景、分隔线 |
| `--adp-viewer-height`、`--adp-animation-duration` | 双栏高度、颜色和边框等状态过渡时长；后者不调整缩放、定位滚动和强调闪动的时长 |

左右双栏可以通过中间的分隔条拖动调整宽度；选中分隔条后也可以使用左右方向键、Home 和 End 调整。窄屏上下布局和 `source-only` 单栏模式不显示分隔条。

简单修改内置按钮的外观可使用 `::part`，例如 `adp-document-viewer::part(previous-button) { border-radius: 20px; }`。开放的部件有 `toolbar`、`controls`、`page-indicator`、`button`、`previous-button`、`next-button`、`zoom-in-button`、`zoom-out-button`、`zoom-reset-button`、`fit-width-button`、`source-panel`、`splitter`、`result-panel`、`source-viewport`、`result-viewport`、`marker`、`result-item`、`markdown-block`、`field-heading` 和 `field-value`。不要依赖内部类名或 DOM 层级。

## 自定义按钮与工具栏

保留内置按钮时无需配置。需要使用业务系统自己的按钮时，有两种方式：

- 将自己的工具栏放进 `slot="toolbar"`，替换原文栏的标题和全部默认控件；插槽内容由业务页面的 CSS 控制。
- 给组件加 `hide-toolbar`，隐藏原文工具栏，把按钮放在页面任何位置，通过相同的公开方法控制组件。结果栏仍然显示。

结果栏右侧已有的 `slot="actions"` 可放导出、复制等业务按钮。

下面是可直接使用的原生 HTML 工具栏。业务按钮调用公开方法，并监听 `viewchange` 更新页码、缩放和禁用状态；普通滚动、组件内按钮、快捷键引发的变化也会同步。

```html
<script type="module" src="/adp-web-components/document-viewer.js"></script>
<style>
  .document-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; width: 100%; }
  .document-toolbar strong { margin-right: auto; }
</style>
<adp-document-viewer id="viewer" endpoint="/adp-sdk">
  <div slot="toolbar" class="document-toolbar">
    <strong>我的文档</strong>
    <button type="button" id="doc-prev">上一页</button>
    <output id="doc-page" aria-live="polite">—</output>
    <button type="button" id="doc-next">下一页</button>
    <button type="button" id="doc-smaller" aria-label="缩小">−</button>
    <output id="doc-zoom">100%</output>
    <button type="button" id="doc-larger" aria-label="放大">+</button>
    <button type="button" id="doc-fit">适宽</button>
  </div>
</adp-document-viewer>
<script type="module">
  await customElements.whenDefined("adp-document-viewer");
  const viewer = document.getElementById("viewer");
  const byId = id => document.getElementById(id);

  byId("doc-prev").onclick = () => viewer.previousPage();
  byId("doc-next").onclick = () => viewer.nextPage();
  byId("doc-smaller").onclick = () => viewer.zoomOut();
  byId("doc-larger").onclick = () => viewer.zoomIn();
  byId("doc-fit").onclick = () => viewer.fitWidth();

  function update(state) {
    byId("doc-page").textContent = state.page == null ? "—" : `第 ${state.page} 页 / 共 ${state.pageCount} 页`;
    byId("doc-zoom").textContent = Math.round(state.zoom * 100) + "%";
    byId("doc-prev").disabled = !state.canPrevious;
    byId("doc-next").disabled = !state.canNext;
    byId("doc-smaller").disabled = !state.canZoom || state.zoom <= state.minZoom;
    byId("doc-larger").disabled = !state.canZoom || state.zoom >= state.maxZoom;
    byId("doc-fit").disabled = !state.canZoom;
  }
  viewer.addEventListener("viewchange", event => update(event.detail));
  update(viewer.getState());
  // 取得业务后端返回的查看引用后，调用 await viewer.load(ref)。
</script>
```

`hide-toolbar` 是布尔属性：移除属性恢复工具栏；`hide-toolbar="false"` 仍表示隐藏。

## 公开方法与事件

| 方法 | 行为 |
| --- | --- |
| `load(ref)` | 通过 `endpoint` 发送版本 1 的 `viewer.result` 请求，沿用当前站点登录会话 |
| `show(result)` | 直接展示符合查看结果契约的数据 |
| `setProcessing(active, message?)` | 设置业务处理遮罩，例如从提交解析到 `load` 完成；不自动提交请求，也不清除当前结果。处理期间页面导航、缩放和原文定位不可操作 |
| `previousPage()`、`nextPage()` | 滚动到相邻页，返回 `Promise<boolean>`；没有目标页时为 `false` |
| `goToPage(pageNumber)` | 滚动到指定原始页码并准备预览，返回 `Promise<boolean>`；不在当前文档中的页码返回 `false` |
| `zoomIn()`、`zoomOut()` | 每次增减 `0.25` 倍率，遵守 25%～400% 边界 |
| `setZoom(zoom)` | 设置缩放倍率，例如 `1.5` 为适宽尺寸的 150%；超出边界时限制在范围内 |
| `fitWidth()`、`resetZoom()` | 恢复适宽倍率 `1`；这里的 100% 是适宽基准，并非原文件物理尺寸 |
| `getState()` | 返回当前状态快照，不要求访问内部元素 |
| `focusSource(sourceId)` | 定位指定来源，返回 `Promise<boolean>` |

`getState()` 和 `viewchange.detail` 包含 `page`、`pageCount`、`pages`、`zoom`、`minZoom`、`maxZoom`、`canPrevious`、`canNext`、`canZoom`、`loading`。`page` 是当前原始页码，无文档时为 `null`；`pages` 是当前文档按显示顺序排列的原始页码数组。`zoom` 是相对适宽的倍率。`loading` 在业务处理或组件读取结果期间均为 `true`；`setProcessing(false)` 不会提前结束组件自身正在进行的读取。`viewchange` 在状态变化时触发，相同状态不重复发送；接入时先读一次 `getState()`，再监听后续变化。

如需在业务处理的整个过程中显示遮罩，可在请求前调用 `viewer.setProcessing(true, "正在处理文档…")`，在请求及 `viewer.load(ref)` 完成或失败后的 `finally` 中调用 `viewer.setProcessing(false)`。已有结果在新结果请求成功前会保留；请求失败时仍保留旧结果，并通过 `viewererror` 和拒绝的 Promise 报错。

缩放方法立即返回是否接受操作的布尔值，不等待缩放动画结束；无法缩放或传入非有限数值时为 `false`。接入方通过 `viewchange` 跟随更新动画中的实际倍率。

`selectionchange.detail` 包含 `resultId`、`sourceId` 和 `page`，用于业务页面响应定位选择。`viewererror` 在 `load` 失败时提供错误；`load` 本身也会拒绝其 Promise。

空状态下，点击上传区域会触发 `uploadrequest`；拖放文件会触发 `filesdrop`，其 `detail.files` 是文件数组。宿主负责打开文件选择器、校验文件并调用自己的上传或处理接口；组件不会自动上传或发起解析。`source-only` 模式的空状态不显示上传区域。可参考案例中的事件接入。

## 人机协同审核

导入 `collaboration-review.js` 后，可使用 `<adp-collaboration-review>` 加载一个指定的协同任务。组件展示原文件和审核字段，支持编辑、确认、还原、表格行操作、定位和结果导出。完成审核时提交修改并回查保存结果。

```html
<script type="module" src="/adp-web-components/collaboration-review.js"></script>
<adp-collaboration-review id="review" endpoint="/adp-sdk" transport="sdk"></adp-collaboration-review>
<script type="module">
  await customElements.whenDefined('adp-collaboration-review');
  // 使用业务系统已授权的协同任务 ID。
  await document.getElementById('review').load('your-collaboration-task-id');
</script>
```

使用 npm 包时导入 `@laiye-adp/web-components/collaboration-review`。设置 `transport="sdk"` 后，组件与文档画布共用同源 SDK 入口（默认 `/adp-sdk`，也可通过 `endpoint` 指定）：

| 动作 | 请求体 | 作用 |
| --- | --- | --- |
| `review.get` | `{version: 1, action: "review.get", ref: {kind: "collaboration", id: taskId}}` | 获取 `{task, viewer}`、审核字段和预览 |
| `review.submit` | `{version: 1, action: "review.submit", ref: {kind: "collaboration", id: taskId}, result: {file_task_id: taskId, collaboration_result: fields}}` | 提交审核字段 |

两个动作均以 POST 调用同一个入口。提交后组件再次调用 `review.get` 核对状态与字段；如果结果不确定，只回查，不自动重复提交。文档和分页图片通过该入口提供的同源资源地址加载。业务服务负责校验访问和提交权限，并将 SDK Handler 挂载到该路径。

旧接法仍可使用：不设置 `transport`，以 `endpoint` 指定业务接口前缀，分别提供 `GET /tasks/{id}` 和 `POST /tasks/{id}/result`。Python 案例支持这两种接入方式。

普通 HTML 静态部署时，还需将 `collaboration-review.js`、`collaboration-review.css`、`review-document-preview.js`、`export-review-xlsx.js` 和 `assets/review-empty.png` 放入组件目录，保留其相对路径。

也可直接调用 `show({task, viewer})` 加载宿主准备的数据，使用 `getDraft()` 获取请求体，或监听可取消的 `reviewsubmit` 事件并自行提交。组件提供 `reviewload`、`reviewchange`、`reviewcomplete` 和 `reviewerror` 事件，以及 `exportResult('xlsx'|'json'|'markdown')`。通过 `actions` 插槽可以添加业务操作。

仅待处理任务允许修改。提交后需要核对结果；对尚不能可靠保存的已有多值缩减或清空已有表格，组件会提示并保留草稿。PDF、PNG、JPEG 使用文档画布，Excel 和 Markdown 可通过 `task.document_preview` 指定同源资源。当前示例支持 XLSX 的表格清单及 Markdown 原文预览。任务列表、取消任务和上下条切换由宿主按实际接口能力提供。

## 结果与预览契约

查看结果遵循 [viewer-result.schema.json](contracts/viewer-result.schema.json)，请求遵循 [viewer-request.schema.json](contracts/viewer-request.schema.json)。最小抽取查看结果如下；`polygon` 的坐标为同一预览页左上角起算的 `0～1` 比例。

```json
{
  "schemaVersion": 1,
  "kind": "extract",
  "preview": { "url": "/files/invoice.png", "mime": "image/png", "name": "invoice.png" },
  "pages": [{ "page": 1, "width": 1000, "height": 1400, "markdown": "", "blocks": [] }],
  "fields": [{
    "id": "invoice-number",
    "name": "发票号码",
    "values": [{
      "id": "invoice-number-value",
      "text": "000123",
      "sources": [{
        "id": "invoice-number-source",
        "page": 1,
        "polygon": [[0.1, 0.1], [0.3, 0.1], [0.3, 0.13], [0.1, 0.13]]
      }]
    }],
    "rows": []
  }]
}
```

解析结果设置 `kind: "parse"`，把各页 Markdown 和分块位置放进 `pages[].markdown`、`pages[].blocks`，`fields` 为空数组。图片块可设置 `kind: "image"` 和 `image.url`，并保留 `id`、`markdown` 和 `sources` 以支持原文定位；未提供有效图片地址时显示占位。`image.url` 必须是业务服务授权的同源地址。对于 Markdown 中的图片，宿主可在该页的 `imageMap` 中将原始图片引用精确映射到同源地址；普通链接不会被当作图片。

若适配器额外提供 `coordinateSpace: "pixels"` 和 `points`，组件使用同一个结果页明确给出的宽、高。仅有页码时允许跳页，结果保留在面板中。Markdown 支持常用标题、列表、引用、代码、表格及链接，也支持 HTML 表格及合并单元格。脚本、事件属性和未经映射的外部图片不会执行或加载。

### PDF 与位置坐标

图片预览直接使用浏览器能力。Python HTML 示例在本目录运行 `npm ci` 后可以渲染 PDF 页面并叠加标记。其他集成可将 PDF 渲染依赖的发布目录作为同源静态资源，例如 `/assets/pdf/`，然后设置 `pdf-base="/assets/pdf/"`。该目录应包含依赖原有的 `build`、`cmaps`、`standard_fonts` 和 `wasm` 子目录。也可以设置 `viewer.pdfLoader` 注入返回 `{ getDocument(url) }` 的异步函数。组件可在 PDF 渲染依赖不可用时使用浏览器预览，支持页级跳转。无准确预览坐标时，不保证字段框选；不能用 PDF 物理尺寸直接替代像素坐标对应的页图尺寸。

## 许可证

[来也商业许可证](LICENSE)
