"""Check the two public npm entry points in isolated browser pages."""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from interactions import local_server


def check_entries(consumer):
    package = "@laiye-adp/web-components"
    tags = {"document-viewer": "adp-document-viewer", "collaboration-review": "adp-collaboration-review"}
    entries = [f"{package}/{name}" for name in tags]
    # Resolve exports from an installed tarball, as a bundler would.
    script = "console.log(JSON.stringify(process.argv.slice(1).map(id => require.resolve(id))))"
    paths = json.loads(subprocess.check_output(["node", "-e", script, *entries], cwd=consumer, text=True))
    imports = {entry: "/" + Path(path).relative_to(consumer).as_posix() for entry, path in zip(entries, paths)}
    html = f'<script type="importmap">{json.dumps({"imports": imports})}</script>'
    executable = os.environ.get("ADP_TEST_BROWSER") or shutil.which("google-chrome")

    with local_server(consumer) as base, sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=executable)
        try:
            for name, tag in tags.items():
                page = browser.new_page()
                page.route("**/component-test.html", lambda route: route.fulfill(content_type="text/html", body=html))
                page.goto(base + "/component-test.html")
                registered = page.evaluate(
                    """async ([entry, tag, tags]) => {
                        await import(entry);
                        const element = document.createElement(tag);
                        document.body.append(element);
                        if (typeof element.load !== "function") throw Error("Missing component API: " + tag);
                        return tags.filter(name => customElements.get(name));
                    }""",
                    [f"{package}/{name}", tag, list(tags.values())],
                )
                assert registered == [tag], registered
                page.close()
                print("PASS", f"{package}/{name}", tag)
        finally:
            browser.close()


if __name__ == "__main__":
    check_entries(Path(sys.argv[1]).resolve())
