# 普通 HTML + Python SDK 案例

本案例属于 `adp-viewer-js` 项目。浏览器使用原生文档查看和协同审核组件，业务层使用 Python SDK；无需前端框架或 Python Web 框架。

## 启动

从仓库根目录执行，需要 Node.js 22+ 和 Python 3.10+：

```powershell
npm ci
python -m pip install laiye-adp-sdk==2.0.0
python examples/python-html/server.py --region cn --port 8765
```

API Key 可在[中国区](https://adp.laiye.com?from=getkey)或[全球区](https://adp-global.laiye.com?from=getkey)获取。全球区使用对应 Key，并把启动参数改为 `--region global`。`--tenant` 默认 `laiye`，连接其他部署可设置 `--base-url`。

打开 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)，在页面的在线体验区填写自己的 API Key。终端按 `Ctrl+C` 停止。

前端组件文档位于 `/`，后端 SDK 文档位于 `/backend.html`。供开发者和 AI 工具读取的纯文本接入指南分别位于 `/components.md` 和 `/backend.md`，导航入口为 `/llms.txt`；这些地址无需配置 API Key。后端 SDK 的 Markdown 源文件分别为 `sdk-python.md`、`sdk-java.md` 和 `sdk-nodejs.md`。修改后在仓库根目录运行 `node examples/python-html/build-sdk-docs.mjs`，同步生成后端网页与 AI 文档。

## 可以测试什么

- 应用管理：查看、新建、重命名、删除高速自定义抽取应用。
- 文档解析：上传 PDF 或图片，调用解析并展示 Markdown、原文和位置联动。
- 高速抽取：直接调用所选高速应用，独立于解析操作；展示字段和原文双向联动。
- 人机协同审核：输入协同任务 ID，查看原文和审核字段、编辑并提交，通过后回查结果。
- 原始结果：查看实际 OpenAPI 响应，包含服务端返回的 `usage`。
- 组件外观：即时修改未选中和选中的颜色，切换业务自定义翻页、缩放及适宽按钮。

文档处理支持 PDF、PNG、JPEG，文件不超过 25 MiB。人机协同案例可查看 PDF、PNG、JPEG、XLSX 和 Markdown 任务。点击处理会真实调用所配置区域的 ADP，按所用能力计费。颜色、工具栏、翻页、缩放交互均在查看组件内完成，不重新提交解析或抽取任务。

首次使用时，可点击画布选择文件或将文件拖入画布；选择后仍需点击“运行解析”或“运行高速抽取”，才会发送处理请求。
文件读取、处理请求及加载查看结果期间，画布显示处理状态；处理失败时可查看错误并重新运行。

案例中的人机协同默认使用统一 SDK 协议，可通过首页导航直接前往审核体验区。

## 接入结构

| 地址 | 职责 |
| --- | --- |
| `/` | 普通 HTML 页面 |
| `/api/session` | 为当前浏览器会话设置或清除 API Key；查询时不返回 Key |
| `/api/apps`、`/api/apps/{id}` | 业务应用管理，直接调用 Python SDK |
| `/api/parse`、`/api/extract` | 业务文档处理，返回原始结果和查看引用 |
| `GET /api/collaboration/tasks/{id}` | 查询协同任务并准备审核字段与预览 |
| `POST /api/collaboration/tasks/{id}/result` | 提交审核字段并完成任务 |
| `GET /api/collaboration/tasks/{id}/source` | 获取当前任务的表格清单或 Markdown 原文 |
| `GET /api/collaboration/tasks/{id}/source-image/{imageId}` | 获取当前表格清单中的内嵌图片 |
| `POST /adp-sdk` | `ViewerHandler.handle` 处理查看协议及 `review.get` / `review.submit` |
| `GET /adp-sdk?asset=...` | 查看引用对应的原始文件 |
| `GET /adp-sdk?asset=...&page=N` | 与定位坐标匹配的 PDF 分页图 |
| `GET /adp-sdk?asset=...&block=...` | 查看引用中受权的解析图片 |
| `GET /adp-sdk?review=...&source=document` | 审核任务的 Markdown 原文或表格预览清单 |
| `GET /adp-sdk?review=...&source=image&image=...` | 审核任务的表格内嵌图片 |
| `/adp-viewer-js/` | 组件模块、样式和可选渲染资源 |

`demo.js` 的业务自定义工具栏只调用组件公开方法，并监听 `viewchange` 同步页码、缩放比例和禁用状态。组件接口、CSS 变量及插槽清单见[组件文档](../../README_CN.md)。

案例默认监听本机 `127.0.0.1`。在可信局域网内演示时，将 `--host` 设为运行主机的局域网 IPv4 地址。访客通过该 IP 和端口直接打开页面。

查看引用、预览缓存和页面填写的 API Key 保存在当前案例服务进程，按浏览器会话隔离；清除或替换 Key 后原会话失效，重启服务后需要重新填写。正式业务需使用已有登录态、文档权限和适合部署规模的结果存储。浏览器通过同源请求提交 Key，后续调用由服务端处理。
