"""Run the plain-HTML ADP demo with Python's standard-library HTTP server."""

from __future__ import annotations

import argparse
import base64
import binascii
import json
import mimetypes
import os
import re
import secrets
import threading
import time
import struct
import sys
from http import HTTPStatus
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address
from pathlib import Path
from typing import Any
from types import SimpleNamespace
from urllib.parse import parse_qs, unquote, urlsplit
from urllib.request import Request

ROOT = Path(__file__).resolve().parents[2]
EXAMPLE = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "adp-sdk-python" / "src"))

from adp_sdk import ADPClient, ADPError, Preview, RECOGNIZE_APP, ViewerHandler, ViewerPending, ViewerStore, register_collaboration_view


MAX_FILE = 25 * 1024 * 1024
MAX_BODY = (MAX_FILE + 2) // 3 * 4 + 65536
OWNER = "loopback-demo"
FAST_CUSTOM = 1425
FAST_PRESETS = {"ootb_r3s6t9u2v5w8x1y4z7a0b3c6d9e2", "ootb_u2v5w8x1y4z7a0b3c6d9e2f5g8"}
RECOGNIZE_MODES = {"standard", "advance", "agentic", "fast_vlm", "agentic_v2", "thai_ocr"}
LOCATABLE_MODES = {"standard", "agentic", "fast_vlm", "agentic_v2"}
MIME = {".html": "text/html; charset=utf-8", ".mjs": "text/javascript", ".css": "text/css", ".js": "text/javascript", ".wasm": "application/wasm",
        ".json": "application/json", ".bcmap": "application/octet-stream", ".ftl": "text/plain",
        ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8"}
STATIC_SUFFIXES = {".mjs", ".js", ".css", ".wasm", ".json", ".bcmap", ".ftl", ".png", ".svg", ".woff2", ".ttf", ".pfb"}
ID = re.compile(r"[A-Za-z0-9_-]{1,128}\Z")


class DemoServer(ThreadingHTTPServer):
    """Separate in-memory credentials and result stores for each browser session."""

    def __init__(self, port: int, *, host: str = "127.0.0.1",
                 region: str = "cn", tenant: str = "laiye", base_url: str | None = None,
                 client_factory=None):
        self.client_factory = client_factory or (lambda key: ADPClient(key, region=region, tenant=tenant, base_url=base_url))
        self.hosts = (host, "localhost") if host == "127.0.0.1" else (host,)
        self.sessions = {}
        self.sessions_lock = threading.Lock()
        super().__init__((host, port), DemoRequest)
        # Browsers share cookies across ports, so distinct demo servers need
        # distinct names to keep their independent sessions from colliding.
        self.cookie_name = f"adp_demo_session_{self.server_port}"

    def session(self, token: str | None):
        if not token:
            return None
        with self.sessions_lock:
            entry = self.sessions.get(token)
            if not entry:
                return None
            if time.monotonic() - entry.last_used > 2 * 60 * 60:
                self.sessions.pop(token, None)
                return None
            entry.last_used = time.monotonic()
            return entry

    def set_session(self, old_token: str | None, key: str):
        client = self.client_factory(key)
        store = ViewerStore(max_entries=8)
        viewer = ViewerHandler(store, client=client,
                               authorize_review=lambda owner, _task, _action: owner == OWNER)
        entry = SimpleNamespace(client=client, store=store, viewer=viewer, last_used=time.monotonic())
        token = secrets.token_urlsafe(32)
        with self.sessions_lock:
            self.sessions.pop(old_token, None)
            # Bound memory for an unattended demo; expired and oldest sessions are evicted first.
            now = time.monotonic()
            for item, value in list(self.sessions.items()):
                if now - value.last_used > 2 * 60 * 60:
                    self.sessions.pop(item, None)
            while len(self.sessions) >= 128:
                oldest = min(self.sessions, key=lambda item: self.sessions[item].last_used)
                self.sessions.pop(oldest, None)
            self.sessions[token] = entry
        return token

    def clear_session(self, token: str | None):
        with self.sessions_lock:
            self.sessions.pop(token, None)


class DemoRequest(BaseHTTPRequestHandler):
    server: DemoServer

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_PATCH(self):
        self.dispatch("PATCH")

    def do_DELETE(self):
        self.dispatch("DELETE")

    def do_HEAD(self):
        self.dispatch("GET", head=True)

    def dispatch(self, method: str, *, head: bool = False):
        self.session_cookie = None
        self.context = None
        ports = (f":{self.server.server_port}", "" if self.server.server_port == 80 else None)
        hosts = {host + port for host in self.server.hosts for port in ports if port is not None}
        host = self.headers.get("Host", "").lower()
        origin = self.headers.get("Origin")
        if host not in hosts or (origin is not None and origin != f"http://{host}"):
            self._error(403, "Open the demo at its configured address and use same-origin requests.", head=head)
            return
        url = urlsplit(self.path)
        path = url.path
        query = parse_qs(url.query)
        try:
            token = self._session_token()
            if path == "/api/session":
                if method == "GET":
                    self._json({"configured": self.server.session(token) is not None}, head=head)
                elif method == "POST":
                    if int(self.headers.get("Content-Length", "0")) > 8192:
                        raise RequestTooLarge("API Key is too long.")
                    key = self._body().get("api_key")
                    if not isinstance(key, str) or not re.fullmatch(r"[!-~]{1,4096}", key):
                        raise ValueError("请输入有效的 API Key。")
                    new_token = self.server.set_session(token, key)
                    self.session_cookie = f"{self.server.cookie_name}={new_token}; Path=/; HttpOnly; SameSite=Strict"
                    self._json({"configured": True})
                elif method == "DELETE":
                    self.server.clear_session(token)
                    self.session_cookie = f"{self.server.cookie_name}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
                    self._json({"configured": False})
                else:
                    self._error(405, "Method not allowed.", head=head)
                return
            if path.startswith("/api/") or path == "/adp-sdk":
                self.context = self.server.session(token)
                if self.context is None:
                    self._error(401, "请先填写 API Key。", head=head)
                    return
            if method == "GET" and path == "/adp-sdk":
                if query.get("review"):
                    if query.get("asset") or query.get("page") or query.get("block"):
                        raise ValueError("Choose a viewer asset or a collaboration resource.")
                    review_id = _identifier(query["review"][0])
                    source = query.get("source", [""])[0]
                    image_id = _identifier(query["image"][0]) if query.get("image") else None
                    self._preview(self.context.viewer.review_asset(review_id, owner=OWNER, source=source,
                                                                  image_id=image_id), head=head)
                    return
                if not query.get("asset"):
                    raise LookupError("Preview not found.")
                if query.get("page") and query.get("block"):
                    raise ValueError("Choose a page or picture preview.")
                page = int(query["page"][0]) if query.get("page") else None
                block = _identifier(query["block"][0]) if query.get("block") else None
                self._preview(self.context.viewer.asset(query["asset"][0], owner=OWNER, page=page, block=block), head=head)
            elif method == "GET" and path in ("/", "/index.html", "/demo.js", "/demo.css", "/components.md", "/backend.html", "/backend.md", "/llms.txt"):
                self._static(EXAMPLE / ("index.html" if path in ("/", "/index.html") else path[1:]), head=head)
            elif method == "GET" and path.startswith(("/adp-web-components/", "/adp-viewer-js/")):
                if "\\" in (name := unquote(path.split("/", 2)[2])):
                    raise LookupError("Static file not found.")
                directory = ROOT.resolve()
                file = (directory / name).resolve()
                if not file.is_relative_to(directory) or file.suffix not in STATIC_SUFFIXES:
                    raise LookupError("Static file not found.")
                self._static(file, head=head)
            elif method == "GET" and path == "/api/apps":
                result = self._list_apps(query)
                self._json(result, head=head)
            elif method == "POST" and path == "/api/apps":
                body = self._body()
                result = self.context.client.applications.create(ai_function=FAST_CUSTOM, app_name=_name(body),
                                                                extract_fields=_fields(body), enable_highlight=True)
                data = _data(result)
                app = _app({**data, "app_name": data.get("app_name") or _name(body), "ai_function": FAST_CUSTOM})
                if not app["id"]:
                    raise ADPError("ADP did not return an application ID.")
                self._json({"app": app, "result": _without_credentials(result)}, status=201)
            elif path.startswith("/api/apps/") and method in {"DELETE", "GET", "PATCH"}:
                app_id = _identifier(unquote(path.removeprefix("/api/apps/")))
                config = self._fast_config(app_id, custom=True)
                if method == "DELETE":
                    result = self.context.client.applications.delete(app_id)
                    self._json({"result": _without_credentials(result)})
                elif method == "PATCH":
                    body = self._body()
                    changes = {}
                    if "name" in body:
                        changes["app_name"] = _name(body)
                    if "fields" in body:
                        changes["extract_fields"] = _fields(body)
                    if not changes:
                        raise ValueError("A name or fields are required for an update.")
                    result = self.context.client.applications.update(app_id, **changes)
                    self._json({"result": _without_credentials(result)})
                else:
                    self._json({"app": _app({**_data(config), "ai_function": FAST_CUSTOM}),
                                "result": _without_credentials(config)}, head=head)
            elif method == "POST" and path in ("/api/parse", "/api/extract"):
                self._process(kind=path.removeprefix("/api/"))
            elif path.startswith("/api/collaboration/tasks/"):
                parts = path.removeprefix("/api/collaboration/tasks/").split("/")
                task_id = _identifier(unquote(parts[0]))
                if method == "GET" and len(parts) == 1:
                    self._json(self._collaboration(task_id), head=head)
                elif method == "GET" and len(parts) == 2 and parts[1] == "source":
                    content, mime = self._collaboration_source(task_id)
                    self._send(content, mime, head=head)
                elif method == "GET" and len(parts) == 3 and parts[1] == "source-image":
                    content, mime = self._collaboration_image(task_id, _identifier(unquote(parts[2])))
                    self._send(content, mime, head=head)
                elif method == "POST" and len(parts) == 2 and parts[1] == "result":
                    body = self._body()
                    if body.get("file_task_id") != task_id or not isinstance(body.get("collaboration_result"), list):
                        raise ValueError("A matching task and review fields are required.")
                    self._validate_review(task_id, body["collaboration_result"])
                    result = self.context.client.collaboration.submit_result(**body)
                    self._json(_without_credentials(result))
                else:
                    self._error(404, "Route not found.", head=head)
            elif method == "POST" and path == "/adp-sdk":
                body = self._body()
                result = self.context.viewer.handle(body, owner=OWNER)
                self._json(_without_credentials(result) if body.get("action") == "review.submit" else result)
            else:
                self._error(404, "Route not found.", head=head)
        except LookupError as error:
            self._error(404, str(error), head=head)
        except RequestTooLarge as error:
            self._error(413, str(error), head=head)
        except ViewerPending as error:
            self._error(409, str(error), head=head)
        except ValueError as error:
            self._error(400, str(error), head=head)
        except ADPError as error:
            status = error.status if isinstance(error.status, int) and 400 <= error.status <= 599 else 502
            self._error(status, str(error), code=error.code, head=head)
        except (BrokenPipeError, ConnectionResetError):
            return

    def _session_token(self) -> str | None:
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            value = cookie.get(self.server.cookie_name)
            return value.value if value and re.fullmatch(r"[A-Za-z0-9_-]{40,64}", value.value) else None
        except CookieError:
            return None

    def _collaboration(self, task_id: str) -> dict[str, Any]:
        task = _data(self.context.client.collaboration.get_task(task_id))
        app_id = _identifier(task.get("app_id"))
        config = _data(self.context.client.applications.config(app_id))
        name = task.get("file_name") or "document"
        suffix = Path(name).suffix.lower()
        if suffix in {".xlsx", ".md", ".markdown"}:
            result = register_collaboration_view(self.context.store, self.context.viewer, owner=OWNER,
                                                 task=task, config=config, preview=None)
            result["task"]["document_preview"] = {
                "kind": "spreadsheet" if suffix == ".xlsx" else "markdown",
                "url": f"/api/collaboration/tasks/{task_id}/source", "name": name,
            }
            return result
        try:
            content = self._read_collaboration_file(task)
            preview, _ = _file({"file_name": name, "file_base64": base64.b64encode(content).decode("ascii")})
        except (ADPError, LookupError, ValueError):
            preview = None
        return register_collaboration_view(self.context.store, self.context.viewer, owner=OWNER,
                                           task=task, config=config, preview=preview)

    def _read_collaboration_file(self, task: dict[str, Any], *, url: str | None = None) -> bytes:
        if url is None:
            file_id = _identifier(task.get("file_id"))
            url = f"{self.context.client._origin}/web/agentic_doc_processor/{self.context.client._tenant}/file/{file_id}"
        target = urlsplit(url if isinstance(url, str) else "")
        base = urlsplit(self.context.client._origin)
        prefix = f"/web/agentic_doc_processor/{self.context.client._tenant}/file/"
        if (target.scheme != base.scheme or target.netloc != base.netloc or target.fragment or target.query
                or not target.path.startswith(prefix) or not ID.fullmatch(target.path.removeprefix(prefix))):
            raise LookupError("无法读取该任务的预览文件。")
        request = Request(url, headers={"X-API-KEY": self.context.client._key})
        try:
            with self.context.client._opener.open(request, timeout=self.context.client._timeout) as response:
                content = response.read(MAX_FILE + 1)
        except OSError as error:
            raise ADPError("无法读取该任务的原文件。") from error
        if len(content) > MAX_FILE:
            raise RequestTooLarge("The demo supports files up to 25 MiB.")
        return content

    def _collaboration_source(self, task_id: str) -> tuple[bytes, str]:
        task = _data(self.context.client.collaboration.get_task(task_id))
        suffix = Path(task.get("file_name") or "").suffix.lower()
        if suffix == ".xlsx":
            raw = self._read_collaboration_file(task, url=task.get("spreadsheet_manifest_url") or "")
            manifest = json.loads(raw)
            for sheet in manifest.get("sheets", []):
                for image in sheet.get("images", []):
                    image_id = image.get("id")
                    if isinstance(image_id, str) and ID.fullmatch(image_id):
                        image["artifact_ref"] = f"/api/collaboration/tasks/{task_id}/source-image/{image_id}"
                    else:
                        image["artifact_ref"] = ""
            return json.dumps(manifest, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8"
        if suffix in {".md", ".markdown"}:
            return self._read_collaboration_file(task), "text/plain; charset=utf-8"
        raise LookupError("该文件没有此预览格式。")

    def _collaboration_image(self, task_id: str, image_id: str) -> tuple[bytes, str]:
        task = _data(self.context.client.collaboration.get_task(task_id))
        raw = self._read_collaboration_file(task, url=task.get("spreadsheet_manifest_url") or "")
        manifest = json.loads(raw)
        images = [image for sheet in manifest.get("sheets", []) for image in sheet.get("images", [])
                  if image.get("id") == image_id]
        if len(images) != 1:
            raise LookupError("表格图片不存在。")
        content = self._read_collaboration_file(task, url=images[0].get("artifact_ref") or "")
        if content.startswith(b"\x89PNG\r\n\x1a\n"):
            return content, "image/png"
        if content.startswith(b"\xff\xd8\xff"):
            return content, "image/jpeg"
        if content.startswith((b"GIF87a", b"GIF89a")):
            return content, "image/gif"
        if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
            return content, "image/webp"
        raise LookupError("不支持的表格图片格式。")

    def _validate_review(self, task_id: str, fields: list[Any]) -> None:
        task = _data(self.context.client.collaboration.get_task(task_id))
        if task.get("task_state") != 2:
            raise ValueError("任务已不是待处理状态，请重新加载。")
        names = [field.get("field_name") for field in task.get("collaboration_result", []) if isinstance(field, dict)]
        if not fields or len(names) != len(set(names)):
            raise ValueError("审核字段为空或存在同名字段，无法安全提交。")
        submitted = set()
        for field in fields:
            if not isinstance(field, dict) or field.get("field_name") not in names:
                raise ValueError("审核字段不存在，请重新加载任务。")
            name = field["field_name"]
            if name in submitted or field.get("field_type") not in {"string", "date", "table"}:
                raise ValueError("审核字段重复或类型不受支持。")
            submitted.add(name)

    def _list_apps(self, query: dict[str, list[str]]) -> dict[str, Any]:
        filters: dict[str, Any] = {"ai_function": FAST_CUSTOM, "app_type": 1}
        if name := query.get("name", [""])[0].strip():
            filters["app_name"] = name
        for key in ("offset", "limit"):
            if values := query.get(key, query.get("size") if key == "limit" else None):
                value = int(values[0])
                if value < 0 or (key == "limit" and not 1 <= value <= 1000):
                    raise ValueError("Invalid application pagination")
                filters[key] = value
        data = _data(self.context.client.applications.list(**filters))
        apps = [_app(item) for item in data.get("list", []) if isinstance(item, dict)]
        return {"apps": apps, "range": data.get("range"),
                "parseApps": [{"id": RECOGNIZE_APP, "name": "通用文档解析"}]}

    def _fast_config(self, app_id: str, *, custom: bool = False) -> dict[str, Any]:
        if not custom and app_id in FAST_PRESETS:
            return {}
        config = self.context.client.applications.config(app_id)
        name = _data(config).get("app_name")
        filters: dict[str, Any] = {"ai_function": FAST_CUSTOM, "app_type": 1, "limit": 100}
        if isinstance(name, str) and name.strip():
            filters["app_name"] = name
        offset = 0
        while True:
            data = _data(self.context.client.applications.list(**filters, offset=offset))
            items = data.get("list") or []
            if any(str(item.get("id") or item.get("app_id")) == app_id
                   and str(item.get("ai_function")) == str(FAST_CUSTOM) for item in items if isinstance(item, dict)):
                return config
            page = data.get("range") or {}
            total = page.get("total")
            if not items or not isinstance(total, int) or offset + len(items) >= total:
                break
            offset += len(items)
        raise ValueError("Choose a high-speed extraction application.")

    def _process(self, *, kind: str):
        body = self._body()
        file, encoded = _file(body)
        payload = {"file_name": file.name, "file_base64": f"data:{file.mime};base64,{encoded}"}
        if kind == "parse":
            mode = body.get("mode", "standard")
            if not isinstance(mode, str) or mode not in RECOGNIZE_MODES:
                raise ValueError("Choose a supported recognition mode.")
            app_id = _identifier(body.get("app_id") or RECOGNIZE_APP)
            config = {"recognize_mode": mode}
            if mode in LOCATABLE_MODES:
                config["enable_highlight"] = 1
            result = self.context.client.documents.parse(
                app_id=app_id, model_params={"recognize_config": config, "save_convert_result": True}, **payload)
            expected = "doc_recognize_result"
        else:
            app_id = _identifier(body.get("app_id"))
            self._fast_config(app_id)
            result = self.context.client.documents.extract(app_id=app_id, enable_highlight=True, **payload)
            expected = "extraction_result"
        data = _data(result)
        if data.get("status") not in (None, 4, "4", "success", "succeeded") or not isinstance(data.get(expected), list):
            raise ADPError(str(data.get("message") or data.get("error_message") or "Document processing did not complete."))
        ref = self.context.store.register(owner=OWNER, kind=kind, preview=file, response=result)
        self._json({"ref": ref, "result": result})

    def _body(self) -> dict[str, Any]:
        if self.headers.get_content_type() != "application/json":
            raise ValueError("Send the request as application/json.")
        count = int(self.headers.get("Content-Length", "0"))
        if count > MAX_BODY:
            raise RequestTooLarge("The demo supports files up to 25 MiB.")
        if count <= 0:
            raise ValueError("A JSON request body is required.")
        try:
            value = json.loads(self.rfile.read(count))
        except (ValueError, UnicodeError) as error:
            raise ValueError("Invalid JSON request body.") from error
        if not isinstance(value, dict):
            raise ValueError("The request body must be a JSON object.")
        return value

    def _static(self, file: Path, *, head: bool):
        if not file.is_file():
            raise LookupError("Static file not found.")
        mime = MIME.get(file.suffix) or mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        self._send(file.read_bytes(), mime, head=head)

    def _preview(self, file: Preview, *, head: bool):
        length = len(file.content)
        headers = {"Accept-Ranges": "bytes", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'self'"}
        if header := self.headers.get("Range"):
            match = re.fullmatch(r"bytes=(\d{0,15})-(\d{0,15})", header)
            if not match or not (match.group(1) or match.group(2)):
                self._send(b"", file.mime, status=416, head=head, headers={**headers, "Content-Range": f"bytes */{length}"})
                return
            start, end = match.groups()
            first = int(start) if start else max(0, length - int(end))
            last = min(int(end), length - 1) if start and end else length - 1
            if first > last:
                self._send(b"", file.mime, status=416, head=head, headers={**headers, "Content-Range": f"bytes */{length}"})
                return
            headers["Content-Range"] = f"bytes {first}-{last}/{length}"
            self._send(file.content[first:last + 1], file.mime, status=206, head=head, headers=headers)
        else:
            self._send(file.content, file.mime, head=head, headers=headers)

    def _send(self, content: bytes, mime: str, *, status: int = 200, head: bool = False,
              headers: dict[str, str] | None = None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if cookie := getattr(self, "session_cookie", None):
            self.send_header("Set-Cookie", cookie)
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        if not head:
            self.wfile.write(content)

    def _json(self, value: Any, *, status: int = 200, head: bool = False):
        self._send(json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8"),
                   "application/json; charset=utf-8", status=status, head=head)

    def _error(self, status: int, message: str, *, code: Any = None, head: bool = False):
        key = getattr(getattr(getattr(self, "context", None), "client", None), "_key", "")
        if key:
            message = message.replace(key, "[redacted]")
            if isinstance(code, str):
                code = code.replace(key, "[redacted]")
        error = {"message": message or HTTPStatus(status).phrase}
        if isinstance(code, (str, int)):
            error["code"] = code
        self._json({"error": error}, status=status, head=head)

    def log_message(self, format, *args):
        # Avoid logging request paths containing document preview references.
        return


class RequestTooLarge(ValueError):
    pass


def _data(result: dict[str, Any]) -> dict[str, Any]:
    data = result.get("data")
    return data if isinstance(data, dict) else result


def _identifier(value: Any) -> str:
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise ValueError("A valid application ID is required.")
    return value


def _app(item: dict[str, Any]) -> dict[str, Any]:
    return {"id": item.get("id") or item.get("app_id"), "name": item.get("app_name") or item.get("name"),
            "ai_function": item.get("ai_function"), "config_version": item.get("config_version")}


def _without_credentials(value: Any) -> Any:
    if isinstance(value, dict):
        credentials = {"apikey", "accesskey", "appkey", "appsecret", "accesssecret", "secretkey", "accesstoken", "authorization"}
        return {key: _without_credentials(item) for key, item in value.items()
                if key.casefold().replace("_", "").replace("-", "") not in credentials}
    if isinstance(value, list):
        return [_without_credentials(item) for item in value]
    return value


def _name(body: dict[str, Any]) -> str:
    name = body.get("name")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 50:
        raise ValueError("Application name must contain 1 to 50 characters.")
    return name.strip()


def _fields(body: dict[str, Any]) -> list[dict[str, str]]:
    fields = body.get("fields")
    if not isinstance(fields, list) or not 1 <= len(fields) <= 50:
        raise ValueError("Provide 1 to 50 extraction fields.")
    result = []
    for i, field in enumerate(fields, 1):
        if not isinstance(field, dict):
            raise ValueError("Each field must contain a name and optionally a prompt.")
        name = field.get("name")
        prompt = field.get("prompt", "")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 50:
            raise ValueError("Field name must contain 1 to 50 characters.")
        if not isinstance(prompt, str) or len(prompt) > 3000:
            raise ValueError("Field prompt must contain at most 3000 characters.")
        item = {"field_key": f"field_{i}", "field_name": name.strip(), "field_type": "string"}
        if prompt.strip():
            item["field_prompt"] = prompt.strip()
        result.append(item)
    return result


def _file(body: dict[str, Any]) -> tuple[Preview, str]:
    name = body.get("file_name", body.get("filename"))
    if not isinstance(name, str) or not name or len(name) > 255 or any(char in name for char in "/\\\r\n\0"):
        raise ValueError("A valid file name is required.")
    encoded = body.get("file_base64", body.get("content_base64"))
    if not isinstance(encoded, str) or not encoded:
        raise ValueError("Select a PDF, PNG, or JPEG file.")
    if encoded.startswith("data:"):
        mime_header, separator, value = encoded.partition(",")
        if not separator or not mime_header.endswith(";base64"):
            raise ValueError("Invalid Base64 file.")
        encoded = value
    try:
        content = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as error:
        raise ValueError("Invalid Base64 file.") from error
    if not content:
        raise ValueError("The file is empty.")
    if len(content) > MAX_FILE:
        raise RequestTooLarge("The demo supports files up to 25 MiB.")
    size = None
    suffix = Path(name).suffix.lower()
    if suffix == ".pdf" and content.startswith(b"%PDF-"):
        mime = "application/pdf"
    elif suffix == ".png" and content[:8] == b"\x89PNG\r\n\x1a\n" and content[12:16] == b"IHDR" and len(content) >= 24:
        mime = "image/png"
        size = struct.unpack_from(">II", content, 16)
    elif suffix in {".jpg", ".jpeg"} and content.startswith(b"\xff\xd8"):
        mime = "image/jpeg"
        size = _jpeg_size(content)
    else:
        raise ValueError("Use a PDF, PNG, or JPEG file whose extension matches its contents.")
    width, height = size or (None, None)
    return Preview(name, mime, content, width, height), encoded


def _jpeg_size(content: bytes) -> tuple[int, int] | None:
    offset = 2
    has_orientation_metadata = False
    frames = set(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}
    while offset + 4 <= len(content) and content[offset] == 0xFF:
        offset += 1
        while offset < len(content) and content[offset] == 0xFF:
            offset += 1
        if offset + 3 > len(content):
            return None
        marker = content[offset]
        length = int.from_bytes(content[offset + 1:offset + 3])
        if marker in {0xD9, 0xDA} or length < 2 or offset + length + 1 > len(content):
            return None
        if marker == 0xE1 and content[offset + 3:offset + 9] == b"Exif\0\0":
            has_orientation_metadata = _jpeg_has_rotation(content[offset + 9:offset + length + 1])
        if marker in frames and length >= 8:
            if has_orientation_metadata:
                return None
            height, width = struct.unpack_from(">HH", content, offset + 4)
            return width, height
        offset += length + 1
    return None


def _jpeg_has_rotation(exif: bytes) -> bool:
    if len(exif) < 8 or exif[:2] not in {b"II", b"MM"}:
        return True
    little = "little" if exif[:2] == b"II" else "big"
    offset = int.from_bytes(exif[4:8], little)
    if offset + 2 > len(exif):
        return True
    entries = int.from_bytes(exif[offset:offset + 2], little)
    if offset + 2 + 12 * entries > len(exif):
        return True
    for i in range(entries):
        entry = exif[offset + 2 + 12 * i:offset + 14 + 12 * i]
        if int.from_bytes(entry[:2], little) == 0x0112:
            return int.from_bytes(entry[8:10], little) != 1
    return False


def main():
    parser = argparse.ArgumentParser(description="Run the local ADP SDK HTML demo")
    parser.add_argument("--host", type=IPv4Address, default="127.0.0.1", help="IPv4 address to listen on")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--region", choices=("cn", "global"), default=os.getenv("ADP_REGION", "cn"))
    parser.add_argument("--tenant", default=os.getenv("ADP_TENANT", "laiye"))
    parser.add_argument("--base-url", default=os.getenv("ADP_BASE_URL"))
    options = parser.parse_args()
    if options.host.is_unspecified:
        parser.error("Set --host to a specific IPv4 address.")
    with DemoServer(options.port, host=str(options.host), region=options.region,
                    tenant=options.tenant, base_url=options.base_url) as server:
        print(f"ADP SDK demo: http://{options.host}:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
