"""The identity an MCP client renders for this server, and the icons behind it.

VS Code validates every `serverInfo.icons[].src` against the transport URL's
authority and silently drops the ones that differ ("Ignoring icon with
untrusted authority"), falling back to its generic MCP glyph. That is why the
icons are served by this service instead of linked to antwork.io, and why the
rule is worth pinning: a well-meaning edit to a marketing-site URL would look
right in the diff and render nothing.
"""

import json
from pathlib import Path
from urllib.parse import urlparse

from fastapi.testclient import TestClient

from app.config import AGENT_PUBLIC_URL
from app.main import app
from app.mcp.server import mcp

client = TestClient(app)

REGISTRY_ENTRY = json.loads((Path(__file__).resolve().parents[2] / "server.json").read_text())


def test_icons_are_served_unauthenticated():
    # Clients fetch these before there is any token to fetch them with.
    response = client.get("/icons/icon-192.png")

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content[:8] == b"\x89PNG\r\n\x1a\n"


def test_unknown_icon_size_is_a_404_not_a_path_escape():
    assert client.get("/icons/icon-../../config.png").status_code == 404


def test_every_advertised_icon_is_on_this_server_authority():
    expected = urlparse(AGENT_PUBLIC_URL).netloc

    for icon in mcp.icons or []:
        assert urlparse(icon.src).netloc == expected, icon.src


def test_every_advertised_icon_is_actually_served():
    for icon in mcp.icons or []:
        assert client.get(urlparse(icon.src).path).status_code == 200


def test_identity_matches_the_published_registry_entry():
    # Two copies of the same identity: the one clients read over the wire and
    # the one the MCP registry publishes. They drift silently otherwise.
    assert mcp.version == REGISTRY_ENTRY["version"]
    assert mcp.title == REGISTRY_ENTRY["title"]
    assert mcp.description == REGISTRY_ENTRY["description"]
    assert mcp.website_url == REGISTRY_ENTRY["websiteUrl"]
