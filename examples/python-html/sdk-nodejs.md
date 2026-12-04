# Node.js 后端 SDK 接入指南

Node.js SDK 供业务服务调用 ADP，支持文件上传、文档解析与抽取、应用管理及人机协同，也可为前端组件提供统一的查看入口。需要 Node.js 22 或以上；示例使用 ES Modules。

## 安装与配置

```bash
npm install @laiye-adp/sdk
```

API Key 可以在初始化时直接传入，也可以通过环境变量提供；中国区与全球区分别使用对应区域的 Key。下面的 Key 是占位符，实际使用时可从业务系统的安全配置中取得。

业务项目的 `package.json` 设置 `"type": "module"`，或将示例保存为 `.mjs`：

```js
import { AdpClient } from '@laiye-adp/sdk';

// 直接传入 API Key；可将占位符替换为业务系统提供的密钥。
const client = new AdpClient({ apiKey: 'YOUR_API_KEY', region: 'cn' });

// 也可以省略 apiKey，从环境变量 ADP_API_KEY 读取。
// const clientFromEnv = new AdpClient({ region: 'cn' });
// 全球区：new AdpClient({ apiKey: 'YOUR_GLOBAL_API_KEY', region: 'global', language: 'en' });
```

显式传入 `apiKey` 时使用该值；省略或传入 `undefined` 时读取 `ADP_API_KEY`。空字符串不会回退到环境变量，会触发参数错误。不要将真实密钥提交到仓库或传给浏览器。`tenant` 默认 `laiye`，`timeoutMs` 默认 60000 毫秒；需要对接其他部署时可设置 `baseURL` 为可信的 HTTPS 服务源。每个方法返回 Promise；响应保留接口的 `code`、`message` 和 `data` 等字段。

如选择环境变量，可按使用的系统设置：

```bash
# macOS / Linux
export ADP_API_KEY='YOUR_API_KEY'
```

```powershell
# Windows PowerShell
$env:ADP_API_KEY = 'YOUR_API_KEY'
```

## 上传文件

独立上传返回的文件 ID 和下载地址可供后续支持文件 URL 的接口使用：

```js
const uploaded = await client.files.upload({ chunk: './invoice.pdf' });
const fileId = uploaded.data?.id;
const downloadUrl = uploaded.data?.download_url;
console.log({ fileId, downloadUrl });
```

`chunk` 可为服务端本地文件路径或 `Blob`；还可按需提供 `application_id`、`sharing_scope`、`fileName` 和 `contentType`。[文件上传 OpenAPI](https://adp-doc.laiye.com/api-reference/adp-api/workflow-files/upload-doc-flow-file)

## 文档解析与抽取

使用 `fileFromPath` 读取服务端文件；对应接口也可使用 `file_url`。解析应用 ID、高速抽取应用 ID 从当前区域可用的应用中获取。

```js
import { fileFromPath } from '@laiye-adp/sdk';

// 文档解析：app_id 换成当前可用的解析应用 ID。
const parsed = await client.documents.parse({
  app_id: 'YOUR_PARSE_APP_ID',
  ...await fileFromPath('./invoice.pdf'),
  model_params: { recognize_config: { recognize_mode: 'standard', enable_highlight: 1 } },
});
console.log(parsed.data);

// 高速应用抽取：直接提交，不需要先运行解析。
const extracted = await client.documents.extract({
  app_id: 'YOUR_HIGH_SPEED_APP_ID',
  ...await fileFromPath('./invoice.pdf'),
  enable_highlight: true,
});
console.log(extracted.data?.extraction_result);
```

不创建应用时，可使用高速自定义字段直接抽取。注意此方法的文件结构与 `fileFromPath` 返回对象不同：

```js
const file = await fileFromPath('./invoice.pdf');
const direct = await client.documents.extractDirect({
  file: { base64: file.file_base64 },
  fields: [
    { name: '发票号码', prompt: '保留原始编号格式' },
    { name: '金额' },
  ],
});
console.log(direct.data?.extraction_result);
```

`fields` 为 1～20 项；每项的 `name` 必填、`prompt` 可选。文件 URL 使用 `file: { url: 'https://example.com/invoice.pdf' }`。

### 异步提交与查询

异步提交一次后保存返回的任务 ID，再按需查询同一任务。SDK 不会自动轮询或重复提交。

```js
const submitted = await client.documents.submitExtract({
  app_id: 'YOUR_HIGH_SPEED_APP_ID',
  ...await fileFromPath('./invoice.pdf'),
  enable_highlight: true,
});
const taskId = submitted.data?.task_id;
if (!taskId) throw new Error('未取得任务 ID');

// 将 taskId 与用户和文件的关联保存在业务系统中。
const task = await client.documents.getExtract(taskId);
console.log(task.data?.status, task.data?.usage);
```

解析的对应方法为 `submitParse` / `getParse`。查询未完成时，可按接口状态进行有总时限的退避轮询；超时后保存原 ID 续查，不要重新提交文档。

## 应用管理

```js
const apps = await client.applications.list({ ai_function: 1425, limit: 20, offset: 0 });
console.log(apps.data);

const created = await client.applications.create({
  app_name: '采购订单高速抽取',
  ai_function: 1425,
  extract_fields: [
    { field_key: 'order_no', field_name: '订单号', field_type: 'string', field_prompt: '提取采购订单编号' },
  ],
});
console.log(created.data);

// 替换为业务系统中保存的实际应用 ID。
// await client.applications.getConfig({ app_id: 'YOUR_APP_ID' });
// await client.applications.update({ app_id: 'YOUR_APP_ID', app_name: '新名称' });
// await client.applications.delete({ app_id: 'YOUR_APP_ID' });
// await client.applications.listTemplates({ limit: 20, offset: 0 });
```

查询模板用于发现可用配置；后续需要创建或选择实际应用，再使用该应用 ID 调用抽取。

## 人机协同审核

异步抽取进入协同审核后，可从响应的 `data.metadata.collaboration_task_id` 获取协同任务 ID。先查询任务并确认当前用户有权审核；状态为 `2` 时才提交修改。成功提交会完成审核。[人机协同 OpenAPI](https://adp-doc.laiye.com/api-reference/collaboration)

```js
const reviewId = 'YOUR_COLLABORATION_TASK_ID';
const review = await client.collaboration.getTask(reviewId);
if (review.data?.task_state === 2) {
  await client.collaboration.submitResult({
    file_task_id: reviewId,
    collaboration_result: [{
      field_name: 'invoice_number',
      field_type: 'string',
      field_values: ['INV-002'],
    }],
  });
  const confirmed = await client.collaboration.getTask(reviewId);
  console.log(confirmed.data?.task_state, confirmed.data?.output_result);
}
```

字段名和类型须来自当前任务及其应用配置；此示例仅为单值字段的提交格式。提交网络中断或结果不确定时先查询任务，避免重复提交。对于前端审核组件，推荐使用下节统一入口，其 `review.submit` 还会检查任务状态和提交结构。

## 前端组件的统一 `/adp-sdk` 入口

`createViewerHandler` 返回分发函数，不会创建 HTTP 服务。业务服务需提供当前已认证的用户、任务读取与提交权限，以及经过授权的同源资源地址。以下 `taskAccess` 和 `taskFiles` 代表业务系统自行实现的服务，不是 SDK API：

```js
import { AdpClient, createViewerHandler } from '@laiye-adp/sdk';
import { taskAccess, taskFiles } from './your-business-services.js';

const client = new AdpClient({ region: 'cn' });
const handleSdk = createViewerHandler({
  client,
  authorize: (principal, ref) =>
    taskAccess.canRead(principal.id, ref.kind, ref.id),
  authorizeSubmit: (principal, ref) =>
    taskAccess.canReview(principal.id, ref.id),
  // 返回该任务的受控同源预览，文件 GET 请求也要验证权限。
  reviewPreview: ({ principal, ref, task }) =>
    taskFiles.getReviewPreview(principal.id, ref.id, task),
  // 异步解析/抽取任务的原文预览；返回同源文件地址。
  preview: (ref, principal) => taskFiles.getPreview(principal.id, ref.kind, ref.id),
});

// 将业务框架解析后的 JSON 和已认证用户传入；根据 status/body 写回 HTTP 响应。
export async function dispatchSdkRequest(message, principal) {
  return handleSdk(message, principal); // { status, body }
}
```

业务框架应挂载 `POST /adp-sdk`，将请求体与用户交给 `dispatchSdkRequest`，再按结果的 `status` 和 `body` 返回 JSON。浏览器端使用 `<adp-document-viewer endpoint="/adp-sdk">`，或 `<adp-collaboration-review endpoint="/adp-sdk" transport="sdk">`。

请求示例：

```json
{"version":1,"action":"viewer.result","ref":{"kind":"extract","id":"YOUR_TASK_ID"}}
```

```json
{"version":1,"action":"review.get","ref":{"kind":"collaboration","id":"YOUR_REVIEW_TASK_ID"}}
```

```json
{"version":1,"action":"review.submit","ref":{"kind":"collaboration","id":"YOUR_REVIEW_TASK_ID"},"result":{"file_task_id":"YOUR_REVIEW_TASK_ID","collaboration_result":[{"field_name":"invoice_number","field_type":"string","field_values":["INV-002"]}]}}
```

`review.get` 返回 `{ task, viewer }`；`review.submit` 提交后应再执行 `review.get` 确认状态和值。默认没有提交权限，须明确提供 `authorizeSubmit`。SDK 对单个分发器实例内同一任务的并发提交进行保护，多实例需业务系统协调。自定义 `resolve` 接管审核动作时，宿主还需自行检查任务状态与字段内容。

### 原文件、分页图与定位

Node.js 分发器不自动托管或代理预览文件。`reviewPreview` 可返回 `{ preview, pages, documentPreview }`：`preview` 提供 PDF、PNG、JPEG 同源原文描述；`pages` 可提供与坐标匹配的分页图及真实宽高；`documentPreview` 可提供 Excel 表格清单或 Markdown 同源地址。宿主须实现资源 GET，并在每次下载时重新检查用户对任务及文件的权限。不要代理任意用户指定的外部 URL。

例如，业务文件服务可以为审核任务返回以下结构；URL 对应的路由由业务服务实现：

```json
{
  "preview": { "url": "/review-files/TASK_ID/document", "mime": "application/pdf", "name": "invoice.pdf" },
  "pages": [{
    "page": 1, "width": 1000, "height": 1400,
    "preview": { "url": "/review-files/TASK_ID/page-1", "mime": "image/png", "name": "page-1.png" }
  }]
}
```

单页图片定位需要匹配图片的实际宽高。PDF 精确区域定位需要与结果坐标相匹配的分页图和尺寸；仅提供 PDF 原文件时可查看文档，但不能保证精确定位。

## 错误处理与取消请求

```js
import { AdpError } from '@laiye-adp/sdk';

try {
  await client.documents.getExtract('YOUR_TASK_ID');
} catch (error) {
  if (!(error instanceof AdpError)) throw error;
  console.error({ status: error.status, code: error.code, requestId: error.requestId });
}
```

`AdpError` 可包含 `message`、`status`、`code`、`requestId`、`retryAfter` 和原始 `response`。网络类错误码包括 `TIMEOUT`、`ABORTED` 和 `TRANSPORT_ERROR`；SDK 不会自动重试收费的 POST。方法末尾的选项支持 `{ signal }`，例如 `client.documents.getExtract(taskId, { signal: controller.signal })`。

## SDK 方法与 OpenAPI 路径

除文件上传外，下表路径均以 `/open/agentic_doc_processor/{tenant}/v1` 为前缀，`tenant` 默认为 `laiye`。表中的方法接收 OpenAPI 字段名；业务请求参数请以对应接口定义为准。

| 能力 | SDK 方法 | HTTP 方法和路径 |
| --- | --- | --- |
| 文件上传 | `files.upload` | `POST /open/agentic_engine/laiye/files/upload` |
| 文档解析 | `documents.parse` | `POST /app/doc/recognize` |
| 异步解析 | `documents.submitParse` / `getParse` | `POST /app/doc/recognize/create/task`；`GET /app/doc/recognize/query/task/{task_id}` |
| 应用抽取 | `documents.extract` | `POST /app/doc/extract` |
| 异步抽取 | `documents.submitExtract` / `getExtract` | `POST /app/doc/extract/create/task`；`GET /app/doc/extract/query/task/{task_id}` |
| 自定义字段抽取 | `documents.extractDirect` | `POST /app/doc/extract/direct-fast` |
| 文档转换 | `documents.convert` / `submitConversion` / `getConversion` | `POST /doc/convert`；`POST /doc/convert/create/task`；`GET /doc/convert/query/task/{task_id}` |
| 文档分类 | `documents.classify` / `submitClassification` / `getClassification` | `POST /app/doc/classify`；`POST /app/doc/classify/create/task`；`GET /app/doc/classify/query/task/{task_id}` |
| 路由抽取 | `documents.extractRouted` / `submitRoutedExtraction` / `getRoutedExtraction` | `POST /app/doc/extract/routed`；`POST /app/doc/extract/routed/create/task`；`GET /app/doc/extract/routed/query/task/{task_id}` |
| 国内发票验真 | `documents.verifyInvoice` | `POST /app/invoice/verify` |
| 查询应用 | `applications.list` | `GET /app-list` |
| 创建、修改、删除应用 | `applications.create` / `update` / `delete` | `POST /app-manage/create`；`POST /app-manage/update`；`POST /app-manage/delete` |
| 应用配置与模板 | `applications.getConfig` / `listTemplates` | `POST /app-manage/config`；`GET /app-manage/templates` |
| 字段推荐 | `applications.recommendFields` | `POST /app-manage/field-config/generate` |
| 应用版本 | `applications.publishVersion` / `deleteVersion` | `POST /app-manage/version/publish`；`POST /app-manage/version/delete` |
| 查询、提交审核 | `collaboration.getTask` / `submitResult` | `GET /collaboration/task/{task_id}`；`POST /collaboration/result/update` |
| Webhook 事件及订阅 | `webhooks.listEvents` / `list` | `GET /webhook/events`；`GET /webhook/list` |
| Webhook 管理与日志 | `webhooks.create` / `update` / `delete` / `queryLogs` | `POST /webhook/create`；`POST /webhook/update`；`POST /webhook/delete`；`POST /webhook/logs` |
| 账号 | `account.getPayment` | `GET /user/payment` |

使用 `client.request(operationId, { body, query, path, signal })` 可调用 SDK 已收录的操作；具体操作字段以公开 OpenAPI 为准。
