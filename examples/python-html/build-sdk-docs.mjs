// Generate the human-facing sections and the AI-readable guide from the same sources.
import { readFile, writeFile } from 'node:fs/promises';
import { marked } from '../../vendor/marked/marked.esm.js';

const here = new URL('./', import.meta.url);
const docs = [
  { id: 'python-sdk', title: 'Python SDK', file: 'sdk-python.md', market: 'PyPI' },
  { id: 'java-sdk', title: 'Java SDK', file: 'sdk-java.md', market: 'GitHub Releases' },
  { id: 'nodejs-sdk', title: 'Node.js SDK', file: 'sdk-nodejs.md', market: 'npm' },
];

function demoteHeadings(markdown) {
  let fenced = false;
  return markdown.split('\n').map(line => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    return !fenced && /^#{1,5} /.test(line) ? '#' + line : line;
  }).join('\n');
}

const sections = [];
const aiSections = [];
for (const doc of docs) {
  const text = (await readFile(new URL(doc.file, here), 'utf8')).trim();
  if (!/^# [^\n]+\n/.test(text)) throw new Error(`${doc.file} needs a top-level title`);
  const body = text.replace(/^# [^\n]+\n+/, '');
  let html = marked.parse(body).replace(/<(\/?)h([2-5])(?=[\s>])/g,
    (_, closing, level) => `<${closing}h${Number(level) + 1}`);
  html = html.replace(/<pre><code/g, '<pre class="code-block"><code')
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>');
  sections.push(`<section class="doc-section sdk-guide" id="${doc.id}"><div class="section-kicker">BACKEND SDK <span>${doc.market}</span></div><h2>${doc.title}</h2>\n${html}</section>`);
  aiSections.push(`## ${doc.title}\n\n${demoteHeadings(body)}`);
}

const start = '<!-- BEGIN GENERATED BACKEND SDK DOCUMENTATION -->';
const end = '<!-- END GENERATED BACKEND SDK DOCUMENTATION -->';
const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>ADP 后端 SDK 文档</title>
    <link rel="stylesheet" href="/demo.css">
    <script type="module" src="/adp-web-components/examples/python-html/navigation.js"></script>
  </head>
  <body>
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="/">ADP-SDK 开放文档中心</a>
        <nav class="topnav" aria-label="页面导航">
          <a href="#python-sdk"><span class="nav-emoji" aria-hidden="true">🐍</span>Python SDK</a><a href="#java-sdk"><span class="nav-emoji" aria-hidden="true">☕</span>Java SDK</a><a href="#nodejs-sdk"><span class="nav-emoji" aria-hidden="true">🟢</span>Node.js SDK</a><a href="/"><span class="nav-emoji" aria-hidden="true">🧩</span>前端组件</a><a href="/backend.md"><span class="nav-emoji" aria-hidden="true">🤖</span>AI 文档</a>
        </nav>
        <a class="topbar-cta" href="/#playground">开始体验 <span aria-hidden="true">↗</span></a>
      </div>
    </header>
    <main>
      <div class="doc-hero" id="top">
        <div class="eyebrow"><span class="eyebrow-dot"></span> BACKEND SDK</div>
        <h1>后端 SDK，<br><span>连接文档工作流。</span></h1>
        <p>使用 Python、Java 或 Node.js 接入文档处理、应用管理与人工审核。简单对接前端组件时推荐挂载 SDK 的统一入口 <code>/adp-sdk</code>；需要定制时，可直接调用 SDK 方法并自行设计业务接口和流程。</p>
        <div class="hero-actions" style="flex-wrap:wrap"><a class="hero-primary" href="#python-sdk">Python SDK <span aria-hidden="true">→</span></a><a class="hero-secondary" href="#java-sdk">Java SDK <span aria-hidden="true">→</span></a><a class="hero-secondary" href="#nodejs-sdk">Node.js SDK <span aria-hidden="true">→</span></a><a class="hero-secondary" href="/backend.md">AI / Markdown 文档 <span aria-hidden="true">↗</span></a></div>
        <div class="hero-foot"><span>PyPI</span><span>GitHub Releases</span><span>npm</span></div>
      </div>
      <div class="doc-shell">
        <aside class="docs-nav" aria-label="文档目录">
          <div class="nav-label">后端 SDK</div><a href="#python-sdk">Python</a><a href="#java-sdk">Java</a><a href="#nodejs-sdk">Node.js</a>
          <div class="nav-separator"></div><div class="nav-label">相关文档</div><a href="/">前端组件</a><a href="/backend.md">AI / Markdown 文档 ↗</a><a href="/components.md">前端 Markdown 文档 ↗</a>
        </aside>
        <div class="doc-content">
${sections.join('\n')}
        </div>
      </div>
      <footer class="docs-footer"><span>ADP 开发者文档</span><a href="/">前端组件与在线体验 →</a></footer>
    </main>
  </body>
</html>
`;
const markdown = `# ADP 后端 SDK 接入指南\n\n本文供开发者及 AI 工具读取，介绍 Python、Java 和 Node.js 后端 SDK 的安装、调用和接口。前端组件接入说明见 [前端组件指南](/components.md)。\n\n简单对接前端组件时，推荐在业务服务挂载 SDK 的统一入口 \`/adp-sdk\`；需要深度定制时，也可直接调用 SDK 方法，自行设计业务接口、数据转换和审核流程。\n\n${aiSections.join('\n\n')}\n`;

// Older builds embedded these same SDK sections in the frontend guides. Remove
// only the marked generated ranges, retaining every hand-authored section.
async function removeEmbedded(url) {
  const original = await readFile(url, 'utf8');
  const from = original.indexOf(start);
  const to = original.indexOf(end);
  if (from < 0 && to < 0) return;
  if (from < 0 || to < from || original.indexOf(start, from + start.length) >= 0 ||
      original.indexOf(end, to + end.length) >= 0) {
    throw new Error(`Invalid generated documentation markers in ${url.pathname}`);
  }
  await writeFile(url, original.slice(0, from) + original.slice(to + end.length));
}

await removeEmbedded(new URL('index.html', here));
await removeEmbedded(new URL('components.md', here));
await writeFile(new URL('backend.html', here), html);
await writeFile(new URL('backend.md', here), markdown);
console.log('Generated the standalone backend SDK page and Markdown guide.');
