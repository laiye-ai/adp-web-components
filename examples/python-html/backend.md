# ADP 后端 SDK 接入指南

本文供开发者及 AI 工具读取，介绍 Python、Java 和 Node.js 后端 SDK 的安装、调用和接口。前端组件接入说明见 [前端组件指南](/components.md)。

简单对接前端组件时，推荐在业务服务挂载 SDK 的统一入口 `/adp-sdk`；需要深度定制时，也可直接调用 SDK 方法，自行设计业务接口、数据转换和审核流程。

## Python SDK

Python 服务端 SDK 用于调用文档处理、文件上传、应用管理、人机协同、Webhook 和账号接口；也可为前端组件提供同源查看接口。安装包名为 `laiye-adp-sdk`，导入名为 `adp_sdk`，需要 Python 3.10 或更高版本。

### 安装和配置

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

### 上传文件

```python
from adp_sdk import ADPClient

adp = ADPClient(region="cn")
uploaded = adp.files.upload("invoice.pdf")
file_id = uploaded["data"]["id"]
download_url = uploaded["data"].get("download_url")
print("文件 ID:", file_id)
```

`files.upload(path, *, application_id=None, sharing_scope=None)` 接受本地文件路径；`sharing_scope` 可为 `user` 或 `application`。如接口返回了 `download_url`，可将其用于支持文件 URL 的处理接口。对应 `POST /open/agentic_engine/laiye/files/upload`。

### 文档解析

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

### 高速抽取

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

#### 异步抽取与续查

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

### 应用管理

```python
from adp_sdk import ADPClient

adp = ADPClient(region="cn")
apps = adp.applications.list(limit=20)
templates = adp.applications.templates()
config = adp.applications.config("YOUR_APP_ID")
```

模板查询用于发现可用模板，不会执行文档抽取。获取或创建可用应用后，用其 `app_id` 调用 `documents.extract` 或异步提交接口；配置内容和应用权限以接口实际返回为准。SDK 还提供 `create(**payload)`、`update(app_id, **payload)`、`delete(app_id)`、版本发布与字段配置方法。

### 人机协同：查询与提交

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

### 对接文档画布与审核组件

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

#### 统一动作请求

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

### 错误处理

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

### 常用方法与 OpenAPI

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

## Java SDK

Java SDK 面向业务服务，封装 ADP 的文件、文档处理、应用管理、人机协同等接口，并可提供浏览器组件所需的查看请求分发器。SDK 使用 JDK 17 或更高版本。

### 安装

从 [v2.0.0 发布页](https://github.com/laiye-ai/adp-sdk-java/releases/tag/v2.0.0) 下载 `adp-sdk-2.0.0.jar` 和 `adp-sdk-2.0.0.pom`，在两个文件所在目录运行：

```sh
mvn install:install-file "-Dfile=adp-sdk-2.0.0.jar" "-DpomFile=adp-sdk-2.0.0.pom"
```

Maven `pom.xml`：

```xml
<dependency>
  <groupId>com.laiye.adp</groupId>
  <artifactId>adp-sdk</artifactId>
  <version>2.0.0</version>
</dependency>
```

运行环境需要 JDK 17+；Jackson 作为 SDK 的 Maven 传递依赖引入。SDK 的方法返回 Jackson `JsonNode`，字段以接口实际响应为准。

### 鉴权与初始化

API Key 可以在初始化时直接传入，也可以通过环境变量 `ADP_API_KEY` 提供。下面的 Key 是占位符，实际使用时可从业务系统的安全配置中取得。区域必须与 Key 对应，中国区为 `cn`，全球区为 `global`。

```java
import com.laiye.adp.AdpClient;
import java.time.Duration;

// 直接传入 API Key；可将占位符替换为业务系统提供的密钥。
AdpClient adp = new AdpClient("YOUR_API_KEY");

// 也可省略参数，从环境变量 ADP_API_KEY 读取。
// AdpClient fromEnv = new AdpClient();

// 或在服务端显式配置：Key、区域、租户、baseUrl、单次 HTTP 超时。
// baseUrl 为 null 时使用该区域的默认地址。
// AdpClient global = new AdpClient(
//     "YOUR_GLOBAL_API_KEY", "global", "laiye", null, Duration.ofSeconds(180)
// );
```

非空构造参数优先于环境变量；未提供或传入空白 Key 时读取 `ADP_API_KEY`，两者均为空时抛出 `IllegalArgumentException`。区域和租户未传时分别读取 `ADP_REGION`、`ADP_TENANT`，默认 `cn`、`laiye`。不要将真实密钥提交到仓库或传给浏览器。单次 HTTP 超时不等于异步任务的完成时限。示例中的变量、应用 ID、文件地址与任务 ID 需由业务系统提供。

### 第一次调用：查询应用

将以下内容保存为 `Main.java`；配置环境变量并添加依赖后运行：

```java
import com.laiye.adp.AdpClient;
import com.laiye.adp.AdpException;
import java.io.UncheckedIOException;
import java.util.Map;

public class Main {
    public static void main(String[] args) {
        AdpClient adp = new AdpClient();
        try {
            var apps = adp.applications().list(Map.of("limit", 20));
            System.out.println(apps.toPrettyString());
        } catch (AdpException error) {
            System.err.println("请求失败，HTTP=" + error.statusCode()
                    + "，requestId=" + error.requestId());
        } catch (UncheckedIOException error) {
            System.err.println("网络请求失败：" + error.getMessage());
        }
    }
}
```

以下 Java 代码块是放在业务方法中的片段，除明确标注外共享 `AdpClient adp = new AdpClient();`、`import java.util.Map;` 与 `import java.util.List;`。业务输入请在使用前校验。

### 上传文件

```java
import java.nio.file.Path;

var uploaded = adp.files().upload(Path.of("invoice.pdf"));
String fileId = uploaded.at("/data/id").asText();
String downloadUrl = uploaded.at("/data/download_url").asText();
if (fileId.isBlank() || downloadUrl.isBlank()) {
    throw new IllegalStateException("上传响应缺少文件 ID 或下载地址");
}
```

`upload(path, applicationId, sharingScope)` 还可传应用 ID 与共享范围，省略时传 `null`；`sharingScope` 为 `user` 或 `application`。这是独立上传操作，接口为 `POST /open/agentic_engine/laiye/files/upload`。可把 `downloadUrl` 提供给支持 `file_url` 的文档处理接口。

### 文档解析和高速抽取

使用现有解析应用处理文档；`parseAppId` 和 `fileUrl` 分别来自业务配置和上一步上传结果：

```java
String parseAppId = System.getenv("ADP_PARSE_APP_ID");
String fileUrl = downloadUrl;
var parsed = adp.documents().parse(Map.of(
    "app_id", parseAppId,
    "file_url", fileUrl,
    "model_params", Map.of("recognize_config", Map.of(
        "recognize_mode", "standard", "enable_highlight", 1
    ))
));
System.out.println(parsed.path("data").path("doc_recognize_result").toPrettyString());
```

已有高速抽取应用时，直接调用抽取：

```java
String extractAppId = System.getenv("ADP_EXTRACT_APP_ID");
var extracted = adp.documents().extract(Map.of(
    "app_id", extractAppId,
    "file_url", fileUrl,
    "enable_highlight", true
));
System.out.println(extracted.path("data").path("extraction_result").toPrettyString());
```

也可以在本次请求中直接指定字段，无需创建抽取应用：

```java
var direct = adp.documents().extractDirect(Map.of(
    "file", Map.of("url", fileUrl),
    "fields", List.of(
        Map.of("name", "发票号码"),
        Map.of("name", "价税合计", "prompt", "提取含税总金额并保留币种")
    )
));
System.out.println(direct.toPrettyString());
```

处理一次文件可能产生用量；是否返回 `usage` 及其位置以实际响应为准。应用 ID、文件 URL 必须属于当前区域并具有相应访问权限。

### 异步任务

```java
var submitted = adp.documents().submitExtract(Map.of(
    "app_id", extractAppId,
    "file_url", fileUrl,
    "enable_highlight", true
));
String taskId = submitted.at("/data/task_id").asText();
if (taskId.isBlank()) throw new IllegalStateException("响应中没有 task_id");

// 持久化 taskId；之后使用同一个 ID 查询，而不是重新提交。
var queried = adp.documents().queryExtract(taskId);
System.out.println(queried.toPrettyString());
```

解析使用 `submitParse(request)` 与 `queryParse(taskId)`。SDK 不自动轮询；HTTP 请求成功不代表任务已完成，需检查响应的 `data.status`。请求中断或结果未返回时，应先查询原任务，避免重复创建处理任务。

### 应用与模板

```java
var apps = adp.applications().list(Map.of("limit", 20));
var templates = adp.applications().listTemplates(Map.of("limit", 20));
var config = adp.applications().getConfig(Map.of("app_id", extractAppId));
```

模板列表用于发现可用模板，并不直接处理文件。选择符合业务场景的应用或模板并按服务要求完成应用配置后，将实际可用的应用 ID 传给 `extract` 或 `submitExtract`。其他管理方法包括 `create`、`update`、`delete`、`generateFields`、`publishVersion` 和 `deleteVersion`；变更操作会影响实际账号。

### 人机协同

开启协同的异步抽取响应可能包含 `data.metadata.collaboration_task_id`。使用协同任务 ID 查询，并在任务处于待处理状态 `2` 时按业务审核结果提交：

```java
String reviewId = System.getenv("ADP_REVIEW_TASK_ID");
var task = adp.collaboration().getTask(reviewId);
if (task.at("/data/task_state").asInt() == 2) {
    // 以下字段和值必须替换为当前任务中经审核确认的实际字段与值。
    var submittedReview = adp.collaboration().submitResult(Map.of(
        "file_task_id", reviewId,
        "collaboration_result", List.of(Map.of(
            "field_name", "invoice_number", "field_type", "string",
            "field_values", List.of("INV-002")
        ))
    ));
    // 提交后重新读取，以服务端状态与字段值为准。
    var checked = adp.collaboration().getTask(reviewId);
    System.out.println(checked.toPrettyString());
}
```

提交会完成审核。网络错误不代表提交一定失败，应先用原任务 ID 回查，不要自动重复提交。表格与多值字段需按实际任务及接口结构构造；不可把示例字段应用到其他任务。

### 后端常用方法与 OpenAPI 对照

除独立上传外，下表路径均相对于 `/open/agentic_doc_processor/{tenant}/v1`；`tenant` 默认 `laiye`。

| Java 方法 | HTTP 方法与路径 | 作用 |
| --- | --- | --- |
| `documents().parse(request)` | `POST /app/doc/recognize` | 同步解析 |
| `documents().submitParse(request)` / `queryParse(id)` | `POST /app/doc/recognize/create/task`；`GET /app/doc/recognize/query/task/{task_id}` | 提交并查询解析任务 |
| `documents().extract(request)` | `POST /app/doc/extract` | 通过应用抽取 |
| `documents().extractDirect(request)` | `POST /app/doc/extract/direct-fast` | 本次指定字段直接抽取 |
| `documents().submitExtract(request)` / `queryExtract(id)` | `POST /app/doc/extract/create/task`；`GET /app/doc/extract/query/task/{task_id}` | 提交并查询抽取任务 |
| `applications().list(query)` | `GET /app-list` | 查询应用 |
| `applications().listTemplates(query)` | `GET /app-manage/templates` | 查询抽取应用模板 |
| `applications().getConfig(request)` | `POST /app-manage/config` | 读取应用配置 |
| `collaboration().getTask(id)` | `GET /collaboration/task/{task_id}` | 查询协同任务 |
| `collaboration().submitResult(request)` | `POST /collaboration/result/update` | 提交审核 |

`documents()` 还提供转换、分类、路由抽取及国内发票验真；`webhooks()` 和 `account()` 提供订阅与账户查询。所有请求体均对应公开 OpenAPI 字段，SDK 的 `execute` 与 `executeAsync` 也可按 `AdpOperation` 枚举调用。

### 对接前端组件：`/adp-sdk`

用户浏览器只访问业务服务同源接口，Java 服务持有 API Key。`ViewerHandler` 可以处理查看与审核动作；业务系统负责身份认证、任务授权、原文件和图片的安全同源访问。`viewer.load(ref)` 适用于已有的解析或抽取异步任务引用，`review.load(taskId)` 使用协同任务 ID。

下面是供业务服务调用的可编译工厂方法；所有权限判断与文件映射由接入方提供，示例不创建允许所有人的默认权限：

```java
import com.laiye.adp.AdpClient;
import com.laiye.adp.ViewerHandler;
import java.util.function.BiPredicate;
import java.util.function.Function;

public class ViewerBridge {
    public static ViewerHandler create(
            AdpClient adp,
            BiPredicate<String, ViewerHandler.Ref> canView,
            BiPredicate<String, ViewerHandler.Ref> canSubmit,
            Function<ViewerHandler.Ref, ViewerHandler.Preview> preview,
            ViewerHandler.ReviewSource reviewSource) {
        return new ViewerHandler(adp, canView, preview, null, canSubmit, reviewSource);
    }
}
```

`canView` 接收已认证主体与任务引用；`canSubmit` 必须独立检查审核权限。`preview` 返回业务服务提供、受保护的同源 PDF/PNG/JPEG 地址，示例：`new ViewerHandler.Preview("/documents/FILE_ID", "application/pdf", "invoice.pdf")`。`reviewSource` 可提供 `ReviewAssets`（原文件、逐页图片、Markdown 或 Excel 预览）；不需要时可传 `null`。所有原文、分页图和表格图片 GET 都由宿主提供，并在读取时重新校验资源与用户权限；SDK 不自动创建文件代理或转换 PDF 页图。

业务服务可在现有 HTTP 路由中调用 `handler.dispatch(jsonNode, principal)`，根据 `Reply.status()` 和 `Reply.body()` 写回响应；使用 JDK `HttpServer` 时也可用 `handler.asHttpHandler(resolvePrincipal)` 挂载 POST 路由。`principal` 必须由业务服务认证得到，不能直接信任请求体中的身份字段。

#### 审核读取与提交协议

```http
POST /adp-sdk
Content-Type: application/json

{"version":1,"action":"review.get","ref":{"kind":"collaboration","id":"TASK_ID"}}
```

读取返回 `{ "task": ..., "viewer": ... }`。提交使用同一入口：

```json
{"version":1,"action":"review.submit","ref":{"kind":"collaboration","id":"TASK_ID"},"result":{"file_task_id":"TASK_ID","collaboration_result":[{"field_name":"invoice_number","field_type":"string","field_values":["INV-002"]}]}}
```

分发器会校验权限、任务状态、字段类型及可保存范围；同一实例拒绝同任务并发提交，多实例需要业务侧协调。提交结果不确定时先回查。`task.status`、`viewer.result`、`viewer.preview` 使用 `parse` 或 `extract` 引用；异步结果未完成时 `viewer.result` 返回 HTTP 409，组件不自动轮询。标准库 HTTP 适配器的请求体上限为 5 MiB。

Java SDK 不自动准备 PDF 分页图。需要精确定位时，由宿主提供与提取坐标匹配的页图及实际宽高；没有匹配页图时不要承诺精确框选。同步处理结果可由业务系统转换成查看结果契约后使用前端组件 `show(result)`。

### 错误处理

`AdpException` 表示 HTTP 或业务响应错误，可读取 `statusCode()`、`requestId()`、`response()` 和 `retryAfter()`；传输问题可能抛出 `UncheckedIOException`。SDK 不会自动重试提交。记录错误时避免输出 API Key 或不必要的业务文件内容；对于异步任务或审核提交结果不确定的场景，优先使用已知任务 ID 回查。

## Node.js SDK

Node.js SDK 供业务服务调用 ADP，支持文件上传、文档解析与抽取、应用管理及人机协同，也可为前端组件提供统一的查看入口。需要 Node.js 22 或以上；示例使用 ES Modules。

### 安装与配置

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

### 上传文件

独立上传返回的文件 ID 和下载地址可供后续支持文件 URL 的接口使用：

```js
const uploaded = await client.files.upload({ chunk: './invoice.pdf' });
const fileId = uploaded.data?.id;
const downloadUrl = uploaded.data?.download_url;
console.log({ fileId, downloadUrl });
```

`chunk` 可为服务端本地文件路径或 `Blob`；还可按需提供 `application_id`、`sharing_scope`、`fileName` 和 `contentType`。[文件上传 OpenAPI](https://adp-doc.laiye.com/api-reference/adp-api/workflow-files/upload-doc-flow-file)

### 文档解析与抽取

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

#### 异步提交与查询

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

### 应用管理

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

### 人机协同审核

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

### 前端组件的统一 `/adp-sdk` 入口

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

#### 原文件、分页图与定位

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

### 错误处理与取消请求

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

### SDK 方法与 OpenAPI 路径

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
