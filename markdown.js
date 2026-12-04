import { marked } from "./vendor/marked/marked.esm.js";
import DOMPurify from "./vendor/dompurify/purify.es.mjs";

// Document content is untrusted. Images are loaded only from the host's origin,
// after sanitization and raster-content validation.
const allowedTags = [
  "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote",
  "ul", "ol", "li", "strong", "b", "em", "i", "del", "s", "sup", "sub", "code", "pre",
  "a", "span", "div", "table", "thead", "tbody", "tfoot", "tr", "th", "td",
  "caption", "colgroup", "col", "input",
];
const allowedAttrs = ["href", "title", "colspan", "rowspan", "align", "start", "type", "disabled", "checked", "data-adp-image"];

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

function sameOriginImage(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, document.baseURI);
    return ["http:", "https:"].includes(url.protocol) && url.origin === location.origin &&
      !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function imageType(bytes) {
  const starts = signature => signature.every((value, index) => bytes[index] === value);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || starts([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) return "image/gif";
  if (starts([0x52, 0x49, 0x46, 0x46]) && [0x57, 0x45, 0x42, 0x50].every((v, i) => bytes[8 + i] === v)) return "image/webp";
  return null;
}

/** Render one same-origin image without permitting redirects or active formats. */
export function renderDocumentImage(value, alt = "图片") {
  const container = document.createElement("span");
  container.className = "markdown-image";
  const image = document.createElement("img");
  image.alt = String(alt || "图片").slice(0, 300);
  image.loading = "lazy";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";
  const address = sameOriginImage(value);
  const unavailable = () => {
    const fallback = document.createElement("span");
    fallback.className = "markdown-image-unavailable";
    fallback.textContent = "图片无法加载";
    container.replaceChildren(fallback);
  };
  if (!address) { unavailable(); return container; }
  container.append(image);

  // A collapsed details block should not fetch images until it is opened.
  // Abort pending work and revoke transient Blob URLs on collapse/removal.
  queueMicrotask(() => {
    if (!container.isConnected) return;
    const details = [];
    for (let parent = container.parentElement; parent; parent = parent.parentElement) {
      if (parent.localName === "details") details.push(parent);
    }
    let controller;
    let objectUrl;
    let state = "idle";
    let generation = 0;
    let disposed = false;
    const blocked = () => details.some(item => !item.open);
    const revoke = () => {
      if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
    };
    const cancel = () => {
      generation += 1;
      controller?.abort();
      controller = null;
      image.onload = image.onerror = null;
      image.removeAttribute("src");
      revoke();
      state = "idle";
    };
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      cancel();
      observer.disconnect();
      for (const item of details) item.removeEventListener("toggle", update);
    };
    const update = () => {
      if (!container.isConnected) { dispose(); return; }
      if (blocked()) { if (state !== "idle") cancel(); return; }
      if (state !== "idle") return;
      if (!container.contains(image)) container.replaceChildren(image);
      state = "loading";
      const current = ++generation;
      const request = new AbortController();
      controller = request;
      image.onload = () => {
        if (current !== generation || disposed) return;
        revoke(); controller = null; state = "loaded";
        if (!details.length) observer.disconnect();
      };
      image.onerror = () => {
        if (current !== generation || disposed) return;
        revoke(); controller = null; state = "error";
        unavailable();
        if (!details.length) observer.disconnect();
      };
      void (async () => {
        try {
          const response = await fetch(address, { credentials: "same-origin", mode: "same-origin",
            redirect: "error", referrerPolicy: "no-referrer", signal: request.signal });
          if (!response.ok || !response.body) throw new Error("图片不可用");
          const declared = Number(response.headers.get("content-length"));
          if (declared > MAX_IMAGE_BYTES) throw new Error("图片过大");
          const reader = response.body.getReader();
          const chunks = [];
          let total = 0;
          while (true) {
            const { done, value: chunk } = await reader.read();
            if (done) break;
            total += chunk.byteLength;
            if (total > MAX_IMAGE_BYTES) { await reader.cancel(); throw new Error("图片过大"); }
            chunks.push(chunk);
          }
          const signature = new Uint8Array(Math.min(total, 12));
          let offset = 0;
          for (const chunk of chunks) {
            const length = Math.min(chunk.length, signature.length - offset);
            signature.set(chunk.subarray(0, length), offset);
            offset += length;
            if (offset === signature.length) break;
          }
          const type = imageType(signature);
          if (!type || !container.isConnected || blocked() || current !== generation) throw new Error("图片格式不支持");
          objectUrl = URL.createObjectURL(new Blob(chunks, { type }));
          image.src = objectUrl;
        } catch {
          if (current !== generation || disposed) return;
          if (!request.signal.aborted && container.isConnected) { state = "error"; unavailable(); }
          request.abort();
          controller = null;
          revoke();
          if (!details.length) observer.disconnect();
        }
      })();
    };
    const observer = new MutationObserver(() => { if (!container.isConnected) dispose(); });
    observer.observe(container.getRootNode(), { childList: true, subtree: true });
    for (const item of details) item.addEventListener("toggle", update);
    update();
  });
  return container;
}

function withoutAutomaticRequests(html, imageMap) {
  // Parsing into template content keeps nodes inert. Remove resource-bearing
  // elements and attributes before passing nodes to the sanitizer; otherwise
  // parsing an <img>, <iframe> or stylesheet could initiate a remote request.
  const template = document.createElement("template");
  template.innerHTML = html;
  const forbidden = "script,style,iframe,object,embed,link,meta,base,audio,video,source,picture,svg,math,template";
  template.content.querySelectorAll(forbidden).forEach(node => node.remove());
  const images = [];
  for (const element of template.content.querySelectorAll("*")) {
    const tag = element.localName;
    if (tag === "img") {
      const source = element.getAttribute("src") || "";
      const mapped = imageMap && typeof imageMap === "object" &&
        Object.prototype.hasOwnProperty.call(imageMap, source) ? imageMap[source] : null;
      const address = sameOriginImage(source) || sameOriginImage(mapped);
      const alt = element.getAttribute("alt") || "图片";
      if (!address) {
        element.replaceWith(document.createTextNode(alt));
      } else {
        const placeholder = document.createElement("span");
        placeholder.setAttribute("data-adp-image", String(images.length));
        images.push({ address, alt });
        element.replaceWith(placeholder);
      }
      continue;
    }
    if (tag === "input") {
      if (element.getAttribute("type")?.toLowerCase() !== "checkbox") {
        element.remove();
        continue;
      }
      element.setAttribute("disabled", "");
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const valid = (name === "href" && tag === "a") ||
        (name === "title") ||
        (["colspan", "rowspan"].includes(name) && (tag === "td" || tag === "th")) ||
        (name === "align" && (tag === "td" || tag === "th") && /^(?:left|center|right)$/i.test(attribute.value)) ||
        (name === "start" && tag === "ol") ||
        (["type", "disabled", "checked"].includes(name) && tag === "input");
      if (!valid) element.removeAttribute(attribute.name);
    }
  }
  return { content: template.content, images };
}

export function renderMarkdown(text, { imageMap } = {}) {
  const source = String(text ?? "");
  const output = document.createDocumentFragment();
  if (!DOMPurify.isSupported) {
    output.append(document.createTextNode(source));
    return output;
  }
  const html = marked.parse(source, { gfm: true, async: false });
  const prepared = withoutAutomaticRequests(html, imageMap);
  const clean = DOMPurify.sanitize(prepared.content, {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: allowedAttrs,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  for (const placeholder of clean.querySelectorAll("span[data-adp-image]")) {
    const image = prepared.images[Number(placeholder.getAttribute("data-adp-image"))];
    placeholder.replaceWith(image ? renderDocumentImage(image.address, image.alt) : document.createTextNode(""));
  }
  for (const link of clean.querySelectorAll("a")) {
    const href = link.getAttribute("href")?.trim() || "";
    if (/^https?:\/\//i.test(href)) {
      link.setAttribute("href", href);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else link.removeAttribute("href");
  }
  for (const table of [...clean.querySelectorAll("table")]) {
    const wrap = document.createElement("div");
    wrap.className = "markdown-table-scroll";
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "表格");
    table.parentNode.insertBefore(wrap, table);
    wrap.append(table);
  }
  output.append(clean);
  return output;
}
