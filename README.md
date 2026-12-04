# ADP Web Components

**English** · [简体中文](README_CN.md)

Two native Web Components for working with Laiye ADP document results in plain HTML, React, or Vue.

| Component | Use it to |
| --- | --- |
| `<adp-document-viewer>` | Read parsed Markdown and extracted fields alongside the original document. Select a field or a text block to highlight its source on the page. |
| `<adp-collaboration-review>` | Review and edit extracted fields against the original, submit corrections, and export results as XLSX, JSON, or Markdown. |

## Installation

In an application that uses a JavaScript bundler, install the library with Node.js 22 or later.

```sh
npm install @laiye-adp/web-components
```

Import the entry point for the component you use.

```js
import "@laiye-adp/web-components/document-viewer";
import "@laiye-adp/web-components/collaboration-review";
```

For plain HTML, serve the top-level JavaScript and CSS files alongside the `assets/` and `vendor/` directories, preserving their relative paths. The examples below use `/adp-web-components/` as the static directory.

## View a document

Mount a viewer handler at `/adp-sdk` on your application server. Use the result reference supplied by that server after parsing or extraction completes. Keep the ADP API key on the server.

```html
<script type="module" src="/adp-web-components/document-viewer.js"></script>
<adp-document-viewer id="viewer" endpoint="/adp-sdk"></adp-document-viewer>

<script type="module">
  await customElements.whenDefined("adp-document-viewer");
  const viewer = document.getElementById("viewer");
  await viewer.load({ kind: "extract", id: "your-result-id" });
</script>
```

Use `kind: "parse"` for a parsed document. If your application already has a normalized viewer result, pass it directly to `viewer.show(result)`. The [result schema](contracts/viewer-result.schema.json) describes pages, fields, and source locations. The [request schema](contracts/viewer-request.schema.json) describes requests to the handler.

Use `goToPage(page)`, `focusSource(sourceId)`, `setZoom(zoom)`, or `fitWidth()` to control the viewer. Read the initial state with `getState()` and listen for `viewchange` or `selectionchange` to keep external controls in sync. Provide a `toolbar` slot to replace the default toolbar or enable `source-only` to show the document canvas on its own.

## Review extracted fields

Use the collaboration task ID from your application. With `transport="sdk"`, the component uses the same handler to retrieve the task, submit edits, and check the saved result.

```html
<script type="module" src="/adp-web-components/collaboration-review.js"></script>
<adp-collaboration-review id="review" endpoint="/adp-sdk" transport="sdk"></adp-collaboration-review>

<script type="module">
  await customElements.whenDefined("adp-collaboration-review");
  const review = document.getElementById("review");
  await review.load("your-collaboration-task-id");
</script>
```

To supply review data directly, call `review.show({ task, viewer })`. Read edits with `getDraft()`, listen for `reviewcomplete` after submission, or call `exportResult("xlsx")` to download a spreadsheet. An application with its own submission endpoint can handle the cancelable `reviewsubmit` event.

## Previews and backend integration

Serve the handler, preview files, and page images from the same origin as your application. When your backend supplies page images, provide each image’s dimensions so highlights line up with the source. For PDFs rendered in the browser, serve the `build/`, `cmaps/`, `standard_fonts/`, and `wasm/` directories from `pdfjs-dist` and set `pdf-base` on the component to their shared base URL, such as `/assets/pdf/`.

The backend SDKs document their viewer handlers and how to serve preview files. [Python SDK](https://github.com/laiye-ai/adp-sdk-python) · [Node.js SDK](https://github.com/laiye-ai/adp-sdk-nodejs) · [Java SDK](https://github.com/laiye-ai/adp-sdk-java)

## Run the example

From the repository root, with Node.js 22+ and Python 3.10+ installed, run the following commands.

```sh
npm ci
python -m pip install laiye-adp-sdk==2.0.0
python examples/python-html/server.py --region cn --port 18767
```

Open the [local example](http://127.0.0.1:18767/) to try both components. Use `--region global` for a Global account. The example calls ADP when you run document processing or submit a review.

## License

[Laiye commercial license](LICENSE)
