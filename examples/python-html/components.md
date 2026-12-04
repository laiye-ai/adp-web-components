# ADP 前端组件接入指南

本文供开发者及 AI 工具读取，介绍前端组件、后端协议和案例会话。组件使用原生 Custom Elements，无需 UI 框架。后端 SDK 接入另见 [后端 SDK 指南](/backend.md)。

## 组件

- 文档画布：展示原文件、解析 Markdown 和抽取字段；结果与原文支持双向定位、缩放、翻页和左右分栏拖动。
- 人机协同：加载指定审核任务，查看原文和字段，修改、确认、提交并回查审核结果。
- 浏览器组件经同源业务服务请求数据；生产业务应将 ADP API Key 保存在服务端，不能将密钥写入前端代码。
- `viewer.load(ref)` 使用业务服务创建的查看引用；`review.load(taskId)` 使用协同任务 ID。两者不能混用。

## 安装与资源准备

以下示例适用于 Vite 等会解析 npm 裸模块导入的构建项目，不适合直接将 JS 文件作为未构建的浏览器脚本打开。要求 Node.js 22 或更高版本。

```sh
npm install @laiye-adp/web-components
```

两组件均支持 `pdf-base`。如需直接预览 PDF，在项目根目录执行以下命令，将 PDF 资源部署到 Vite 的 `public` 目录：

```sh
npm install pdfjs-dist@6.5.438
node -e "const fs = require('node:fs'); fs.mkdirSync('public/assets/pdf', { recursive: true }); for (const dir of ['build', 'cmaps', 'standard_fonts', 'wasm']) fs.cpSync('node_modules/pdfjs-dist/' + dir, 'public/assets/pdf/' + dir, { recursive: true });"
```

开发服务器和生产部署须提供 `/assets/pdf/build/`、`/assets/pdf/cmaps/`、`/assets/pdf/standard_fonts/`、`/assets/pdf/wasm/`。其他构建工具需提供相同的同源 URL。若后端已提供适用的分页图，可使用分页图预览。组件的 CSS、相对图片、动态导入脚本等随包静态资源也须在构建产物中完整保留，并验证各资源 URL 实际可访问；不要仅验证 JS import 成功。

## 文档画布：最小接入

以下是独立的 Vite 页面。先安装依赖、部署上述 PDF 资源，并将后端挂载到同源 `/adp-sdk`。后端返回的查看引用完成后才可调用 `load`。

`index.html`：

```html
<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>文档查看</title></head>
<body>
  <adp-document-viewer id="viewer" endpoint="/adp-sdk" pdf-base="/assets/pdf/"></adp-document-viewer>
  <script type="module" src="/src/main.js"></script>
</body>
</html>
```

`src/main.js`：

```js
import '@laiye-adp/web-components/document-viewer';

await customElements.whenDefined('adp-document-viewer');
const viewer = document.querySelector('#viewer');
viewer.addEventListener('viewererror', event => console.error(event.detail));
viewer.addEventListener('selectionchange', event => {
  console.log(event.detail.resultId, event.detail.sourceId, event.detail.page);
});

// 必须替换为当前用户通过业务接口获得的、已完成的查看引用。
const ref = { kind: 'extract', id: 'YOUR_RESULT_ID' };
try {
  await viewer.load(ref);
} catch (error) {
  console.error('加载失败', error);
}
```

`ref.kind` 为 `parse` 或 `extract`。也可以用 `await viewer.show(result)` 展示已经标准化的查看结果；不要把 ADP OpenAPI 原始响应直接传给 `show`。`load` 不会提交处理任务，也不自动轮询。业务发起处理时可用 `viewer.setProcessing(true, '正在处理文档…')`，结束后在 `finally` 调用 `viewer.setProcessing(false)`。

### 文档画布属性

| 属性 | 说明 |
| --- | --- |
| `endpoint` | 同源 POST 入口，默认 `/adp-sdk`。 |
| `pdf-base` | 同源 PDF 渲染资源目录，末尾需带 `/`。 |
| `upload-hint` | 空状态上传区域的提示文字。 |
| `empty-result-title` | 未加载文档时结果栏标题。 |
| `hide-toolbar` | 布尔属性，设置即隐藏原文工具栏。 |
| `source-only` | 布尔属性，只显示原文画布。 |

### 文档画布方法

| 方法 | 说明 |
| --- | --- |
| `load(ref)` / `show(result)` | 读取或直接展示标准化数据。 |
| `setProcessing(active, message?)` | 设置业务处理遮罩。 |
| `previousPage()` / `nextPage()` / `goToPage(page)` | 定位页面；返回 `Promise<boolean>`。 |
| `zoomIn()` / `zoomOut()` / `setZoom(value)` | 调整缩放，范围为 0.25 到 4。 |
| `fitWidth()` / `resetZoom()` | 恢复适宽。 |
| `getState()` | 获取当前页面、缩放、可操作状态等。 |
| `focusSource(sourceId)` | 定位指定来源，返回 `Promise<boolean>`。 |

### 文档画布事件

| 事件 | `event.detail` / 说明 |
| --- | --- |
| `viewchange` | 当前状态，包含 `page`、`pageCount`、`pages`、`zoom`、`minZoom`、`maxZoom`、`canPrevious`、`canNext`、`canZoom`、`loading`。 |
| `selectionchange` | `{ resultId, sourceId, page }`，表示原文和结果的选择。 |
| `viewererror` | `Error` 对象；`load` 的 Promise 同时会拒绝。 |
| `uploadrequest` | 用户点击空白上传区；由宿主打开文件选择器。 |
| `filesdrop` | `{ files }`；由宿主校验和上传文件。 |

## 人机协同：最小接入

此示例是另一份独立的 Vite 页面；`taskId` 须是当前用户有权访问的协同任务 ID。

`index.html`：

```html
<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>审核任务</title></head>
<body>
  <adp-collaboration-review id="review" endpoint="/adp-sdk"
    transport="sdk" pdf-base="/assets/pdf/"></adp-collaboration-review>
  <script type="module" src="/src/review.js"></script>
</body>
</html>
```

`src/review.js`：

```js
import '@laiye-adp/web-components/collaboration-review';

await customElements.whenDefined('adp-collaboration-review');
const review = document.querySelector('#review');
review.addEventListener('reviewcomplete', event => {
  console.log('审核结果已提交并核对', event.detail.taskId);
});
review.addEventListener('reviewerror', event => {
  console.error(event.detail.operation, event.detail.message);
});
try {
  await review.load('YOUR_COLLABORATION_TASK_ID');
} catch (error) {
  console.error('加载审核任务失败', error);
}
```

`transport="sdk"` 使用下文统一的 `review.get` / `review.submit` 动作；不设置时是旧接口模式，不要将默认旧模式与 `/adp-sdk` 混用。只有待处理任务允许修改，提交前需确认各待核验字段。提交完成后组件会回查；结果不确定时只回查，避免自动重复提交。已有多值不能减少、已有表格不能全部清空。

### 审核属性和方法

| 名称 | 说明 |
| --- | --- |
| `endpoint` / `transport="sdk"` / `pdf-base` | 同源接口、SDK 模式、同源 PDF 资源目录。 |
| `load(taskId)` | 从后端加载任务，返回 `Promise<boolean>`。 |
| `show({ task, viewer })` | 使用宿主提供的任务和标准化画布数据。 |
| `getDraft()` | 返回 `{ file_task_id, collaboration_result }`，未加载时为 `null`。 |
| `submit()` | 按当前草稿和确认状态提交；等待回查。 |
| `exportResult(format)` | 下载当前结果；成功返回 `true`。 |

### 审核事件

| 事件 | `event.detail` / 说明 |
| --- | --- |
| `reviewload` | `{ taskId, taskState }`。 |
| `reviewchange` | 当前提交草稿，另含 `confirmed` 已确认字段名列表。 |
| `reviewsubmit` | 待提交草稿；可取消。调用 `event.preventDefault()` 后由宿主自行提交和回查。 |
| `reviewcomplete` | `{ taskId, task }`，仅在提交后回查核对成功时触发。 |
| `reviewerror` | `{ taskId, operation, message }`，例如加载或回查失败。 |

## React 接入示例

按 React 18 和 React 19 编写的 JavaScript（`.jsx`）示例；已使用 React 18 联测，React 19 尚未实测。先安装组件库并部署 `/assets/pdf/` 资源，确保浏览器能同源访问业务服务 `/adp-sdk`。自定义事件通过 DOM `addEventListener` 监听，组件卸载时清理。下面将加载放在用户点击时执行，避免 React 开发环境 Strict Mode 重复执行 effect 时自动重复请求；组件本身支持中止先前的加载请求。

`src/AdpPanel.jsx`：

```jsx
import React, { createElement, useEffect, useRef } from 'react';
import '@laiye-adp/web-components/document-viewer';
import '@laiye-adp/web-components/collaboration-review';

// resultRef: 业务接口返回的 { kind: 'parse' | 'extract', id: '...' }
// taskId: 当前用户有权审核的协同任务 ID
export default function AdpPanel({ resultRef, taskId }) {
  const viewerRef = useRef(null);
  const reviewRef = useRef(null);
  const mounted = useRef(false);
  const pending = useRef(new Set());

  useEffect(() => {
    mounted.current = true;
    const viewer = viewerRef.current;
    const review = reviewRef.current;
    const onSelection = event => console.log('原文定位', event.detail);
    const onComplete = event => console.log('审核完成', event.detail.taskId);
    const onError = event => console.error('审核异常', event.detail);
    viewer.addEventListener('selectionchange', onSelection);
    review.addEventListener('reviewcomplete', onComplete);
    review.addEventListener('reviewerror', onError);
    return () => {
      mounted.current = false;
      viewer.removeEventListener('selectionchange', onSelection);
      review.removeEventListener('reviewcomplete', onComplete);
      review.removeEventListener('reviewerror', onError);
    };
  }, []);

  async function loadOnce(name, elementRef, value) {
    if (!value || pending.current.has(name)) return;
    pending.current.add(name);
    try {
      await customElements.whenDefined(name);
      const element = elementRef.current;
      if (mounted.current && element) await element.load(value);
    } catch (error) {
      if (mounted.current) console.error('加载失败', error);
    } finally {
      pending.current.delete(name);
    }
  }

  return (
    <main>
      <h2>文档处理</h2>
      <button type="button" disabled={!resultRef?.id}
        onClick={() => loadOnce('adp-document-viewer', viewerRef, resultRef)}>
        加载文档结果
      </button>
      {createElement('adp-document-viewer', {
        ref: viewerRef, endpoint: '/adp-sdk', 'pdf-base': '/assets/pdf/',
      })}

      <h2>人机协同</h2>
      <button type="button" disabled={!taskId}
        onClick={() => loadOnce('adp-collaboration-review', reviewRef, taskId)}>
        加载审核任务
      </button>
      {createElement('adp-collaboration-review', {
        ref: reviewRef, endpoint: '/adp-sdk', transport: 'sdk', 'pdf-base': '/assets/pdf/',
      })}
    </main>
  );
}
```

业务页从后端取得查看引用和协同任务 ID 后传入：

```jsx
import AdpPanel from './AdpPanel.jsx';

// resultRef 和 taskId 从业务接口返回，不要填 API Key。
<AdpPanel resultRef={resultRef} taskId={taskId} />
```

`resultRef` 与 `taskId` 分别代表两种不同的任务引用，可按业务需要只加载其中一个。`createElement` 创建自定义标签以避免 TypeScript 项目对 JSX 自定义标签的类型声明依赖；示例本身使用 JavaScript。直接写 JSX 自定义标签时，TypeScript 项目需为对应 React 版本补充 JSX intrinsic elements 类型声明。应用应使用组件事件、`getDraft()` 和 `submit()` 等公开 API，不在前端存储或传递 ADP API Key。

## Vue 3 接入示例

以下示例面向 **Vue 3 + Vite + JavaScript** 项目，同时接入文档画布和人机协同。可使用标准 Vite Vue 项目模板，先按“安装与资源准备”安装组件库并部署 PDF 资源；Vite 开发环境还需要将 `/adp-sdk` 及预览资源请求代理到业务后端，生产环境由同源业务服务处理这些请求。文档引用和协同任务 ID 由业务接口提供，不能互换；浏览器代码不需要 API Key。对于服务端渲染项目，应仅在浏览器端加载和渲染这两个组件模块。

在 `vite.config.js` 中将两个标签声明为浏览器原生自定义元素，避免 Vue 将它们当作 Vue 组件解析：

```js
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue({
    template: {
      compilerOptions: {
        isCustomElement: tag => [
          'adp-document-viewer',
          'adp-collaboration-review',
        ].includes(tag),
      },
    },
  })],
  // 开发时根据业务服务地址自行配置 server.proxy；正式环境使用同源服务。
});
```

将以下内容保存为 `src/App.vue`。先输入业务服务返回的查看引用 ID 或协同任务 ID，再分别点击加载按钮。解析结果使用 `parse`，抽取结果使用 `extract`；`pdf-base` 对应前面部署的同源 PDF 资源目录。

```vue
<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import '@laiye-adp/web-components/document-viewer';
import '@laiye-adp/web-components/collaboration-review';

const viewer = ref(null);
const review = ref(null);
const resultKind = ref('extract');
const resultId = ref('');
const reviewTaskId = ref('');
const message = ref('');
let mounted = false;
let viewerElement;
let reviewElement;

function onSelection(event) {
  const { resultId, sourceId, page } = event.detail;
  console.log('选中原文', resultId, sourceId, page);
}

function onReviewComplete(event) {
  console.log('审核结果已提交并核对', event.detail.taskId);
}

function onReviewError(event) {
  if (mounted) message.value = event.detail.message;
}

onMounted(() => {
  mounted = true;
  viewerElement = viewer.value;
  reviewElement = review.value;
  viewerElement.addEventListener('selectionchange', onSelection);
  reviewElement.addEventListener('reviewcomplete', onReviewComplete);
  reviewElement.addEventListener('reviewerror', onReviewError);
});

onBeforeUnmount(() => {
  mounted = false;
  viewerElement?.removeEventListener('selectionchange', onSelection);
  reviewElement?.removeEventListener('reviewcomplete', onReviewComplete);
  reviewElement?.removeEventListener('reviewerror', onReviewError);
});

async function loadViewer() {
  const id = resultId.value.trim();
  if (!id || !viewer.value) return;
  message.value = '';
  try {
    await viewer.value.load({ kind: resultKind.value, id });
  } catch (error) {
    if (mounted) message.value = error.message || '加载文档失败';
  }
}

async function loadReview() {
  const taskId = reviewTaskId.value.trim();
  if (!taskId || !review.value) return;
  message.value = '';
  try {
    await review.value.load(taskId);
  } catch (error) {
    if (mounted) message.value = error.message || '加载审核任务失败';
  }
}
</script>

<template>
  <main>
    <label>结果类型
      <select v-model="resultKind">
        <option value="parse">解析</option>
        <option value="extract">抽取</option>
      </select>
    </label>
    <label>查看引用 ID <input v-model="resultId"></label>
    <button type="button" @click="loadViewer">加载文档</button>
    <adp-document-viewer ref="viewer" endpoint="/adp-sdk"
      pdf-base="/assets/pdf/"></adp-document-viewer>

    <label>协同任务 ID <input v-model="reviewTaskId"></label>
    <button type="button" @click="loadReview">加载审核任务</button>
    <adp-collaboration-review ref="review" endpoint="/adp-sdk"
      transport="sdk" pdf-base="/assets/pdf/"></adp-collaboration-review>
    <p v-if="message" role="status">{{ message }}</p>
  </main>
</template>
```

`index.html` 中准备挂载节点和入口：

```html
<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>ADP 文档组件</title></head>
<body>
  <div id="app"></div>
  <script type="module" src="/src/main.js"></script>
</body>
</html>
```

`src/main.js` 中使用标准 Vue 挂载方式：

```js
import { createApp } from 'vue';
import App from './App.vue';

createApp(App).mount('#app');
```

页面卸载时示例会移除监听器；组件卸载时也会清理自身的预览和未完成加载。`reviewcomplete` 在审核提交并回查核对成功后触发；提交不确定时请先回查，不要自动重复提交。

### Vite 开发代理

本地开发时，如果业务服务运行在另一个端口，可将下列配置合并到已有的 `vite.config.js`。把目标地址替换为实际业务服务地址；Vue 项目应保留上面的 `plugins` 和自定义元素设置。如果后端返回的预览资源使用其他路径，也要代理这些路径。

```js
server: {
  proxy: {
    '/adp-sdk': { target: 'http://127.0.0.1:8000' },
  },
},
```

### 服务端渲染项目

组件模块会访问浏览器 DOM；Next.js、Nuxt 等服务端渲染项目需要仅在客户端执行时动态导入组件模块，再等待 `customElements.whenDefined(...)` 后绑定事件和调用方法。例如 React 在客户端 `useEffect` 内、Vue 在客户端 `onMounted` 内执行动态导入；不要在服务端渲染阶段访问 `document` 或自定义元素。上述完整示例基于客户端渲染的 Vite 项目。

## 如何选择接入方式

| 场景 | 建议 |
| --- | --- |
| 简单接入 | **推荐统一入口。** 业务服务挂载后端 SDK 提供的 `/adp-sdk`（路径可配置），前端通过 `viewer.load(ref)` 和 `review.load(taskId)` 加载；组件按统一协议读取结果并提交审核。 |
| 深度定制 | 业务服务直接调用 SDK 的文档处理、任务查询和审核提交方法，自行设计业务接口、数据转换及审核流程；前端用 `show(...)` 接收业务服务提供的数据，也可接管审核提交。 |

两种方式都应由业务服务保管 API Key、验证用户身份及读取和提交权限，并为原文与分页图提供受权限控制的同源资源。Node.js 和 Java 的原文与分页图由宿主提供。查看组件接收的必须是标准化查看结果，审核组件接收 `{task, viewer}`；不能将 OpenAPI 原始响应直接传给 `show`。

自行定制时，业务后端可直接使用这些 SDK 方法：

- Python：`adp.documents.parse(...)` / `extract(...)`、`adp.collaboration.get_task(...)` / `submit_result(...)`。
- Node.js：`client.documents.parse(...)` / `extract(...)`、`client.collaboration.getTask(...)` / `submitResult(...)`；可使用公开的 `normalizeViewerResult`、`normalizeReviewTask` 辅助适配数据。
- Java：`adp.documents().parse(...)` / `extract(...)`、`adp.collaboration().getTask(...)` / `submitResult(...)`；由业务服务按查看结果契约适配数据。

前端示例中的 `viewerResult`、`task` 和 `reviewViewer` 由业务接口提供：

```js
// 同步拦截审核提交；draft 交由自己的业务接口处理。
review.addEventListener('reviewsubmit', event => {
  event.preventDefault();
  const draft = event.detail;
  // 在此调用业务后端；由后端使用 SDK 提交并回查审核结果。
});

await viewer.show(viewerResult);
await review.show({ task, viewer: reviewViewer });
```

`event.preventDefault()` 必须在监听器中同步调用、先于任何 `await`。接管提交后，组件不会替业务方提交或触发内置的 `reviewcomplete`；业务方需校验任务状态和字段、防止重复提交、回查状态与值并更新组件。结果不确定时先回查，不自动重复提交。各语言 SDK 的详细用法见[后端 SDK 指南](/backend.md)。

## 同源 `/adp-sdk` 协议

请求均为 JSON，方法均为 `POST /adp-sdk`，`version` 为数字 `1`。资源单独使用同源 GET。组件不会传递 API Key。

### 文档查看

```json
{"version":1,"action":"viewer.result","ref":{"kind":"extract","id":"YOUR_RESULT_ID"}}
```

成功返回标准化查看结果，例如下列数据（`preview.url` 必须可由同源服务授权访问）：

```json
{
  "schemaVersion": 1,
  "kind": "extract",
  "preview": {"url":"/adp-sdk?asset=EXAMPLE","mime":"image/png","name":"invoice.png"},
  "pages": [{"page":1,"width":1000,"height":1400,"markdown":"","blocks":[]}],
  "fields": [{"id":"invoice-number","name":"发票号码","rows":[],"values":[
    {"id":"number-value","text":"INV-001","sources":[
      {"id":"number-source","page":1,"polygon":[[0.1,0.1],[0.3,0.1],[0.3,0.13],[0.1,0.13]]}
    ]}
  ]}]
}
```

`polygon` 是对应预览页坐标，取值 0 到 1。`task.status` 和 `viewer.preview` 也使用同样的 `version` 和 `ref`；业务可先查任务状态，再加载已完成的结果。未完成结果通常返回 HTTP 409。

### 审核读取

```json
{"version":1,"action":"review.get","ref":{"kind":"collaboration","id":"YOUR_TASK_ID"}}
```

返回 `{ "task": ..., "viewer": ... }`。示例为展示结构，`id`、字段、页面与资源必须由业务服务提供：

```json
{
  "task": {
    "id": "YOUR_TASK_ID", "task_state": 2, "file_name": "invoice.png",
    "fields": [{"field_key":"invoice_number","field_name":"invoice_number",
      "field_type":"string","field_verify_state":0,
      "field_values":[{"field_value":"INV-001","references":[]}]}]
  },
  "viewer": {
    "schemaVersion":1,"kind":"extract",
    "preview":{"url":"/adp-sdk?asset=EXAMPLE","mime":"image/png","name":"invoice.png"},
    "pages":[{"page":1,"width":1000,"height":1400,"markdown":"","blocks":[]}],
    "fields":[{"id":"invoice-number","name":"invoice_number","rows":[],
      "values":[{"id":"invoice-value","text":"INV-001","sources":[]}]}]
  }
}
```

审核原文也可通过 `task.document_preview` 提供同源 Markdown 或 Excel 预览。Node.js、Java 的宿主须提供受权限控制的同源文件、分页图及对应清单；Python Handler 可管理审核预览资源。PDF 精确框选需要匹配的分页图和尺寸，不能用不对应的坐标代替。

### 审核提交

```json
{"version":1,"action":"review.submit","ref":{"kind":"collaboration","id":"YOUR_TASK_ID"},"result":{"file_task_id":"YOUR_TASK_ID","collaboration_result":[{"field_name":"invoice_number","field_type":"string","field_values":["INV-002"]}]}}
```

`file_task_id` 必须等于 `ref.id`。只允许已知字段，类型按任务或应用配置校验，可提交字段子集。`string` / `date` 的 `field_values` 为字符串数组；`table` 使用 `table_values` 行数组，每个单元格包含 `field_name` 和对象数组 `field_values`，对象的 `field_value` 是字符串。提交返回的是 SDK 提交响应；应重新调用 `review.get`，核对任务状态和字段值。网络或上游报错不能证明提交未成功，不自动重试写操作。单 Handler 实例限制同任务并发提交，多进程需由业务服务协调。

### 预览资源路由

Python Handler 可使用：

- `GET /adp-sdk?asset=ID`：原文件；`page=N` 取分页图；`block=ID` 取图片块。
- `GET /adp-sdk?review=TASK_ID&source=document`：Markdown 原文或 Excel 预览清单。
- `GET /adp-sdk?review=TASK_ID&source=image&image=IMAGE_ID`：审核表格中的图片。

每次 GET 都必须校验当前用户对任务及资源的权限，返回真实字节及正确的 `Content-Type`。禁止把客户端传入的任意外部 URL 直接代理为预览。

## Python 后端挂载示例

以下展示 Python SDK 和 FastAPI 的路由接法，不包含业务登录。需要先安装 Python SDK 和 `fastapi`，并由业务系统实现 `my_app.auth` 中的身份识别与权限函数。`require_current_user(request)` 返回已验证的用户 ID，未通过时应抛出 HTTP 401；`can_review(owner, task_id, action)` 应分别判断读取和提交权限。`ViewerStore` 为进程内缓存，须与注册查看引用的业务代码使用同一实例，生产多实例还需设计共享持久化与权限控制。

```python
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from adp_sdk import ADPClient, ADPError, ViewerHandler, ViewerPending, ViewerStore
from my_app.auth import require_current_user, can_review  # 由业务系统实现

app = FastAPI()
adp = ADPClient(region="cn")  # 从服务端环境变量 ADP_API_KEY 读取
store = ViewerStore()
handler = ViewerHandler(
    store, endpoint="/adp-sdk", client=adp,
    authorize_review=lambda owner, task_id, action: can_review(owner, task_id, action),
)

@app.post("/adp-sdk")
async def sdk_action(request: Request):
    owner = require_current_user(request)
    body = await request.json()
    try:
        return await run_in_threadpool(handler.handle, body, owner=owner)
    except ViewerPending:
        raise HTTPException(409, "结果尚未就绪")
    except LookupError:
        raise HTTPException(404, "结果不存在或无权访问")
    except ValueError:
        raise HTTPException(400, "请求参数或审核状态无效")
    except ADPError:
        raise HTTPException(502, "上游请求失败，请核对结果")

@app.get("/adp-sdk")
def sdk_asset(request: Request, asset: str = None, page: int = None,
              block: str = None, review: str = None, source: str = None,
              image: str = None):
    owner = require_current_user(request)
    try:
        if review:
            item = handler.review_asset(review, owner=owner, source=source, image_id=image)
        else:
            item = handler.asset(asset, owner=owner, page=page, block=block)
        return Response(content=item.content, media_type=item.mime)
    except LookupError:
        raise HTTPException(404, "预览不存在或无权访问")
    except ValueError:
        raise HTTPException(400, "请求参数无效")
    except ADPError:
        raise HTTPException(502, "预览读取失败")
```

业务服务处理完文档后，可用同一个 `store` 注册原始响应，产生 `viewer.load` 所需引用（以下参数均来自业务代码）：

```python
from adp_sdk import Preview

preview = Preview(name=file_name, mime=mime, content=file_bytes)
ref = store.register(owner=owner, kind="extract", preview=preview, response=completed_response)
# 业务接口返回 {"ref": ref}；response 必须是成功完成的处理结果。
```

单页图片需要提供与定位数据对应的 `width` 和 `height`。对于异步任务，`store.register_task(owner=owner, kind='extract', preview=preview, task_id=task_id)` 注册原任务，任务完成后加载。调用这些注册方法不会再次提交处理。

## 案例会话接口

以下 `/api/session` 是本案例的体验接口，不是通用组件协议，也不是生产身份认证方案。用户在页面填写 API Key，服务端按浏览器会话分别保存在进程内；浏览器持有 `HttpOnly`、`SameSite=Strict` 会话 Cookie。密钥不会由 GET 返回；清除、服务重启或会话过期后失效。

```http
GET /api/session
```

返回 `{"configured":true}` 或 `{"configured":false}`。设置当前会话：

```http
POST /api/session
Content-Type: application/json

{"api_key":"YOUR_API_KEY"}
```

成功返回 `{"configured":true}` 并设置会话 Cookie。输入的 Key 不等于已验证可访问服务，实际业务请求仍可能因密钥或权限失败。清除：

```http
DELETE /api/session
```

返回 `{"configured":false}` 并清除 Cookie。未配置会话时案例的业务接口返回 HTTP 401。案例通过 HTTP 访问时数据在网络中不加密；正式部署应使用 HTTPS 和业务身份认证，不要沿用体验会话机制。

## 常见问题

- 组件标签不显示：检查是否已导入对应组件，并在调用其方法前等待 `customElements.whenDefined`。
- 加载返回 404：检查当前用户权限、`ref` 或任务 ID、引用有效期，以及是否同一个 `ViewerStore` 实例。
- 返回 409：确认文档任务已完成；审核提交结果不确定时先回查，不要自动重复提交。
- 画布只显示结果、没有原文：检查资源地址是否同源、GET 是否鉴权通过、`Content-Type` 是否正确。
- PDF 无法渲染：检查 `pdf-base` 尾部斜杠及 `/assets/pdf/` 下四个子目录的静态资源请求；检查预览文件类型。
- 无法精确定位：确认字段来源坐标对应原文的分页图和实际尺寸；仅有页码不保证框选。
- 审核接口请求到了旧路径：确认设置 `transport="sdk"`；组件和后端的 `endpoint` 必须一致。
- 新页面看不到样式或图标：检查构建产物是否包含样式引用、相对图片和动态加载文件，并检查浏览器网络请求。


