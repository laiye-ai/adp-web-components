# ADP Python SDK

Python 服务端 SDK 用于调用文档处理、文件上传、应用管理、人机协同、Webhook 和账号接口；也可为前端组件提供同源查看接口。安装包名为 `laiye-adp-sdk`，导入名为 `adp_sdk`，需要 Python 3.10 或更高版本。

## 安装和配置

```bash
python -m pip install laiye-adp-sdk
```

API Key 可以在初始化客户端时直接传入，也可以通过环境变量提供。下面的值为占位符，实际使用时从服务端安全配置注入，不要提交到代码仓库，也不要传给浏览器。

方式一：初始化时传入 `api_key`：

```python
from adp_sdk import ADPClient

adp = ADPClient(api_key="YOUR_API_KEY", region="cn", tenant="laiye", timeout=120)
# 全球区的 Key 使用：ADPClient(api_key="YOUR_API_KEY", region="global")
```

方式二：设置环境变量后，初始化时省略 `api_key`：

```powershell
$env:ADP_API_KEY = "YOUR_API_KEY"
```

```bash
export ADP_API_KEY="YOUR_API_KEY"
```

```python
from adp_sdk import ADPClient

adp = ADPClient(region="cn", tenant="laiye", timeout=120)
# 全球区的 Key 使用：ADPClient(region="global")
```

显式传入非 `None` 的 `api_key` 优先于环境变量；省略或传入 `None` 时读取 `ADP_API_KEY`。空字符串是无效的 Key，不会回退到环境变量。`region` 为 `cn` 或 `global`，需与 Key 所属区域一致。`tenant` 默认为 `laiye`，`timeout` 为单次请求超时秒数；特殊部署可通过 `base_url` 指定 HTTP(S) 服务 origin。客户端方法均为同步调用。返回值保留服务的原始 JSON 外层结构，业务方仍需检查 `data`、任务状态及所需字段。

## 上传文件

```python
from adp_sdk import ADPClient

adp = ADPClient(region="cn")
uploaded = adp.files.upload("invoice.pdf")
file_id = uploaded["data"]["id"]
download_url = uploaded["data"].get("download_url")
print("文件 ID:", file_id)
```

`files.upload(path, *, application_id=None, sharing_scope=None)` 接受本地文件路径；`sharing_scope` 可为 `user` 或 `application`。如接口返回了 `download_url`，可将其用于支持文件 URL 的处理接口。对应 `POST /open/agentic_engine/laiye/files/upload`。

## 文档解析

```python
from adp_sdk import ADPClient, RECOGNIZE_APP

adp = ADPClient(region="cn")
result = adp.documents.parse(
    app_id=RECOGNIZE_APP,
    file_url="https://files.example.com/report.pdf",  # 替换为可访问的文件 URL
    model_params={
        "recognize_config": {"recognize_mode": "standard", "enable_highlight": 1},
        "save_convert_result": True,
    },
)
print(result.get("data"))
```

对应 `POST /app/doc/recognize`。保留分页预览可用于原文定位；具体位置数据和效果以实际返回结果为准。

## 高速抽取

使用已有应用直接抽取：

```python
from adp_sdk import ADPClient

adp = ADPClient(region="cn")
result = adp.documents.extract(
    app_id="YOUR_HIGH_SPEED_APP_ID",
    file_url="https://files.example.com/invoice.pdf",
    enable_highlight=True,
)
print(result.get("data"))
```

对应 `POST /app/doc/extract`。如果只想为本次请求指定字段，可使用以下直接抽取接口，无需先创建应用：

```python
result = adp.documents.extract_direct(
    file={"url": "https://files.example.com/contract.pdf"},
    fields=[{"name": "合同编号", "prompt": "保留原始编号及前导零"}, {"name": "合同金额"}],
)
```

`extract_direct` 对应 `POST /app/doc/extract/direct-fast`；本地文件可由业务代码编码为 Base64 并使用 `file={"base64": value}`。具体文件与字段限制以接口文档为准。

### 异步抽取与续查

```python
submitted = adp.documents.submit_extract(
    app_id="YOUR_HIGH_SPEED_APP_ID",
    file_url="https://files.example.com/invoice.pdf",
    enable_highlight=True,
)
task_id = submitted["data"]["task_id"]

# 持久化 task_id；稍后查询原任务，不重复提交。
queried = adp.documents.query_extract(task_id)
print(queried.get("data"))
```

提交与查询分别对应 `POST /app/doc/extract/create/task`、`GET /app/doc/extract/query/task/{task_id}`。方法是同步 HTTP 调用，SDK 不自动轮询；业务代码应检查任务状态后再读取结果。

## 应用管理

```python
from adp_sdk import ADPClient

adp = ADPClient(region="cn")
apps = adp.applications.list(limit=20)
templates = adp.applications.templates()
config = adp.applications.config("YOUR_APP_ID")
```

模板查询用于发现可用模板，不会执行文档抽取。获取或创建可用应用后，用其 `app_id` 调用 `documents.extract` 或异步提交接口；配置内容和应用权限以接口实际返回为准。SDK 还提供 `create(**payload)`、`update(app_id, **payload)`、`delete(app_id)`、版本发布与字段配置方法。

## 人机协同：查询与提交

异步抽取响应中的 `data.metadata.collaboration_task_id` 是协同任务 ID。先读取任务；仅在 `task_state == 2` 且业务审核人员完成确认时提交。以下字段名和值仅为示例，必须替换为该任务实际可提交的字段。

```python
from adp_sdk import ADPClient

adp = ADPClient(region="cn")
review_id = "YOUR_COLLABORATION_TASK_ID"
task = adp.collaboration.get_task(review_id)
if task["data"]["task_state"] == 2:
    # 业务系统完成字段核对和权限校验后调用；提交会完成该审核任务。
    adp.collaboration.submit_result(
        file_task_id=review_id,
        collaboration_result=[{
            "field_name": "invoice_number",
            "field_type": "string",
            "field_values": ["INV-002"],
        }],
    )
    confirmed = adp.collaboration.get_task(review_id)
    print(confirmed["data"].get("task_state"))
```

分别对应 `GET /collaboration/task/{task_id}` 和 `POST /collaboration/result/update`。提交结果不确定时先查询任务，不要自动重复提交。普通字段的提交值为字符串数组；表格的 `table_values` 为行数组，行中单元格的 `field_values` 为包含 `field_value` 字符串的对象数组。

## 对接文档画布与审核组件

业务服务可挂载统一 `/adp-sdk` 入口，前端通过同源请求读取查看结果及审核任务。业务服务必须验证用户身份及其文档权限，不能直接信任浏览器传来的用户 ID；不要把 ADP API Key 放到前端。

```python
from adp_sdk import ADPClient, ViewerHandler, ViewerStore

adp = ADPClient(region="cn")
store = ViewerStore(max_entries=12, ttl=1800)
handler = ViewerHandler(
    store,
    endpoint="/adp-sdk",
    client=adp,
    # task_access 是宿主业务系统提供的权限检查服务。
    authorize_review=lambda owner, task_id, action: task_access.may_review(owner, task_id, action),
)
```

`authorize_review` 应分别检查 `review.get` 和 `review.submit` 权限；不配置时审核请求默认不放行。`ViewerStore` 是进程内临时缓存，注册与读取必须使用同一个实例；重启后引用失效，多实例生产部署需自行设计持久化与权限协调。

业务处理完成后，可注册结果并把返回的查看引用交给画布组件：

```python
from adp_sdk import Preview

# 以下变量由业务处理流程提供，owner 来自已验证的用户身份。
preview = Preview(name=file_name, mime=mime, content=file_bytes)
ref = store.register(owner=owner, kind="extract", preview=preview, response=completed_response)
# 业务接口返回 {"ref": ref}；浏览器调用 viewer.load(ref)。
```

已有异步任务也可调用 `store.register_task(owner=owner, kind="extract", preview=preview, task_id=task_id)` 注册引用，再等待原任务完成。`kind` 为 `parse` 或 `extract`。单页图片的精确定位还需为 `Preview` 提供对应的真实 `width`、`height`；PDF 的位置和分页预览也必须匹配。

宿主在现有 Web 服务中提供以下路由，其中 `owner` 来自当前用户的业务登录会话：

| 路由 | SDK 调用 |
| --- | --- |
| `POST /adp-sdk` | `handler.handle(body, owner=owner)`，读取 JSON 并返回 JSON |
| `GET /adp-sdk?asset=ID` | `handler.asset(ID, owner=owner)`；`page=N` 返回分页预览，`block=ID` 返回图片块 |
| `GET /adp-sdk?review=TASK_ID&source=document` | `handler.review_asset(TASK_ID, owner=owner, source="document")` |
| `GET /adp-sdk?review=TASK_ID&source=image&image=IMAGE_ID` | `handler.review_asset(TASK_ID, owner=owner, source="image", image_id=IMAGE_ID)` |

GET 返回 `Preview.content` 原始字节，响应的 `Content-Type` 使用 `Preview.mime`。每次资源请求都要校验访问权限；不能将任意外部地址当作预览代理。PDF、PNG、JPEG 预览使用 asset 路由；审核 Markdown 原文及 Excel 预览清单使用 review 资源路由。

### 统一动作请求

```json
{"version":1,"action":"viewer.result","ref":{"kind":"extract","id":"YOUR_VIEW_REF_ID"}}
```

```json
{"version":1,"action":"review.get","ref":{"kind":"collaboration","id":"YOUR_TASK_ID"}}
```

```json
{"version":1,"action":"review.submit","ref":{"kind":"collaboration","id":"YOUR_TASK_ID"},"result":{"file_task_id":"YOUR_TASK_ID","collaboration_result":[{"field_name":"invoice_number","field_type":"string","field_values":["INV-002"]}]}}
```

`review.get` 返回 `{ "task": ..., "viewer": ... }`。审核提交前 Handler 会重新检查任务状态、字段名称和类型；允许提交字段子集，但不允许缩减已有多值或将已有表格全部清空。单个 Handler 实例会阻止同一任务的并发提交；多实例需由业务系统协调。提交后回查；结果不确定时不要自动再次提交。

完整前端接入、React/Vue 示例及 Python Web 路由示例见 [前端组件 Markdown 文档](/components.md)。

## 错误处理

```python
from adp_sdk import ADPClient, ADPError

adp = ADPClient(region="cn")
try:
    response = adp.documents.query_extract("YOUR_TASK_ID")
except ADPError as error:
    print("HTTP 状态:", error.status)  # 连接失败时可能为 None
    print("业务错误码:", error.code)   # 可能为 None
    # error.response 包含原始错误响应；记录日志时由业务系统做好敏感信息保护。
```

HTTP 失败或业务错误会抛出 `ADPError`；无效本地参数可抛出 `ValueError`。SDK 不自动重试。宿主路由可将参数错误映射为 400、无权或不存在的资源映射为 404、`ViewerPending` 映射为 409，并妥善处理上游错误；不要将业务失败包装为成功。

## 常用方法与 OpenAPI

除上传文件外，下表路径前缀均为 `/open/agentic_doc_processor/{tenant}/v1`；`{tenant}` 对应客户端的 `tenant` 参数。SDK 不会因为查询模板自动执行抽取。

| SDK 方法 | HTTP 方法与路径 |
| --- | --- |
| `files.upload` | `POST /open/agentic_engine/laiye/files/upload`（完整路径） |
| `documents.parse` | `POST /app/doc/recognize` |
| `documents.submit_parse` / `query_parse` | `POST /app/doc/recognize/create/task` / `GET /app/doc/recognize/query/task/{task_id}` |
| `documents.extract` | `POST /app/doc/extract` |
| `documents.submit_extract` / `query_extract` | `POST /app/doc/extract/create/task` / `GET /app/doc/extract/query/task/{task_id}` |
| `documents.extract_direct` | `POST /app/doc/extract/direct-fast` |
| `documents.convert` / `submit_convert` / `query_convert` | `POST /doc/convert` / `POST /doc/convert/create/task` / `GET /doc/convert/query/task/{task_id}` |
| `documents.classify` / `submit_classify` / `query_classify` | `POST /app/doc/classify` / `POST /app/doc/classify/create/task` / `GET /app/doc/classify/query/task/{task_id}` |
| `documents.extract_routed` / `submit_routed` / `query_routed` | `POST /app/doc/extract/routed` / `POST /app/doc/extract/routed/create/task` / `GET /app/doc/extract/routed/query/task/{task_id}` |
| `documents.verify_invoice` | `POST /app/invoice/verify` |
| `applications.list` / `templates` | `GET /app-list` / `GET /app-manage/templates` |
| `applications.create` / `update` / `config` / `delete` | `POST /app-manage/create` / `POST /app-manage/update` / `POST /app-manage/config` / `POST /app-manage/delete` |
| `applications.delete_version` / `publish_version` / `recommend_fields` | `POST /app-manage/version/delete` / `POST /app-manage/version/publish` / `POST /app-manage/field-config/generate` |
| `collaboration.get_task` / `submit_result` | `GET /collaboration/task/{task_id}` / `POST /collaboration/result/update` |
| `webhooks.events` / `list` / `create` / `update` / `delete` / `logs` | `GET /webhook/events` / `GET /webhook/list` / `POST /webhook/create` / `POST /webhook/update` / `POST /webhook/delete` / `POST /webhook/logs` |
| `account.payment` | `GET /user/payment` |

`invoke(operation, ...)` 可使用 SDK 已列出的 OpenAPI operationId；字段要求和响应结构以 [ADP OpenAPI 文档](https://adp-doc.laiye.com/)为准。
