# Java 后端 SDK 接入指南

Java SDK 面向业务服务，封装 ADP 的文件、文档处理、应用管理、人机协同等接口，并可提供浏览器组件所需的查看请求分发器。SDK 使用 JDK 17 或更高版本。

## 安装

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

## 鉴权与初始化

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

## 第一次调用：查询应用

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

## 上传文件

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

## 文档解析和高速抽取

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

## 异步任务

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

## 应用与模板

```java
var apps = adp.applications().list(Map.of("limit", 20));
var templates = adp.applications().listTemplates(Map.of("limit", 20));
var config = adp.applications().getConfig(Map.of("app_id", extractAppId));
```

模板列表用于发现可用模板，并不直接处理文件。选择符合业务场景的应用或模板并按服务要求完成应用配置后，将实际可用的应用 ID 传给 `extract` 或 `submitExtract`。其他管理方法包括 `create`、`update`、`delete`、`generateFields`、`publishVersion` 和 `deleteVersion`；变更操作会影响实际账号。

## 人机协同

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

## 后端常用方法与 OpenAPI 对照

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

## 对接前端组件：`/adp-sdk`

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

### 审核读取与提交协议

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

## 错误处理

`AdpException` 表示 HTTP 或业务响应错误，可读取 `statusCode()`、`requestId()`、`response()` 和 `retryAfter()`；传输问题可能抛出 `UncheckedIOException`。SDK 不会自动重试提交。记录错误时避免输出 API Key 或不必要的业务文件内容；对于异步任务或审核提交结果不确定的场景，优先使用已知任务 ID 回查。
