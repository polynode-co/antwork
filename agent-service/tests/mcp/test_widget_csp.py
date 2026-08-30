"""The two CSPs an MCP-App iframe runs under have to agree.

Each app ships a `<meta http-equiv="Content-Security-Policy">` in its own
`mcp-app.html`; the host (ChatGPT, Claude.ai) applies `openai/widgetCSP` from
the resource `_meta` on top of it. The stricter of the two wins, so a domain
granted in one and not the other buys nothing — and the failure is silent: a
blocked fetch surfaces as a bare "Failed to fetch" inside a sandboxed iframe
nobody has devtools on.

Today both say the same thing: the iframes open no connections at all. Tool
calls ride the postMessage bridge, previews arrive as inlined `data:` URLs.
These tests fail when that stops being true, on either side.
"""

from __future__ import annotations

import re
from pathlib import Path

from app.mcp import server

APPS_DIR = Path(server.__file__).resolve().parent / "apps"

#: The app directories, each holding the `mcp-app.html` Vite builds from.
APP_NAMES = ("calendar", "post-preview", "media-gallery", "posts-table", "connections-panel")

#: Anything that would need a `connect-src` entry. `openLink` and the tool
#: bridge both go through `window.parent.postMessage`, which is not covered by
#: CSP at all, so neither appears here.
NETWORK_CALLS = re.compile(r"\b(fetch\(|XMLHttpRequest|new WebSocket|new EventSource|sendBeacon)")


def _iframe_sources() -> list[Path]:
    """Every hand-written TS file that ends up inside an iframe bundle."""
    files = list((APPS_DIR / "_shared").glob("*.ts"))
    for name in APP_NAMES:
        files.extend((APPS_DIR / name / "src").glob("*.ts"))
    return files


class TestConnectSrc:
    def test_no_iframe_source_opens_a_connection(self):
        """The premise behind an empty `connect_domains`.

        If this fails, the new call site needs its host in BOTH
        `_WIDGET_CSP["connect_domains"]` and the `connect-src` of every
        `mcp-app.html` that bundles it — not one or the other.
        """
        offenders = {
            path.name: sorted({m.group(1) for m in NETWORK_CALLS.finditer(path.read_text())})
            for path in _iframe_sources()
        }
        assert {k: v for k, v in offenders.items() if v} == {}

    def test_widget_csp_grants_no_connect_domains(self):
        assert server._WIDGET_CSP["connect_domains"] == []

    def test_every_app_declares_connect_src_none(self):
        for name in APP_NAMES:
            html = (APPS_DIR / name / "mcp-app.html").read_text()
            assert "connect-src 'none'" in html, name

    def test_serving_an_app_does_not_rewrite_its_csp(self):
        """`_serve_app_html` used to splice a runtime origin into `connect-src`.

        It left `connect-src <origin> 'none'`, which is only harmless because
        browsers drop `'none'` when other sources sit beside it.
        """
        source = (APPS_DIR / "post-preview" / "mcp-app.html").read_text()
        assert server._serve_app_html(APPS_DIR / "post-preview" / "mcp-app.html") == source


class TestResourceDomains:
    def test_lightbox_hosts_are_declared(self):
        """The lightbox is the one place an app points <img> at a raw URL."""
        declared = server._WIDGET_CSP["resource_domains"]
        assert "https://firebasestorage.googleapis.com" in declared
        assert "https://storage.googleapis.com" in declared

    def test_every_widget_shares_the_one_csp(self):
        for name in APP_NAMES:
            meta = server._widget_meta(name)
            assert meta["openai/widgetCSP"] is server._WIDGET_CSP
            assert meta["openai/widgetDomain"] == f"https://{name}.antwork.io"
