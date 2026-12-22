"""The API host answers the paths a favicon fetcher asks for.

A connector directory takes a listing's icon from the favicon of the server
URL's host. The host serves no HTML, so the well-known paths are the whole
answer: a 404 there leaves the listing with a letter instead of the logo.
"""

from pathlib import Path
from urllib.robotparser import RobotFileParser

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
ICO_MAGIC = b"\x00\x00\x01\x00"
REPO_PUBLIC = Path(__file__).resolve().parents[2] / "public"


def test_favicon_ico_is_an_icon_without_auth():
    response = client.get("/favicon.ico")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/x-icon"
    assert response.headers["cache-control"] == "public, max-age=86400"
    assert response.content.startswith(ICO_MAGIC)


@pytest.mark.parametrize(
    "path", ["/icon.png", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"]
)
def test_png_icons_are_served(path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.headers["cache-control"] == "public, max-age=86400"
    assert response.content.startswith(PNG_MAGIC)


def test_head_is_answered_too():
    # Some fetchers probe with HEAD before downloading.
    assert client.head("/favicon.ico").status_code == 200


@pytest.mark.parametrize(
    ("path", "site_file"),
    [("/favicon.ico", "favicon.ico"), ("/apple-touch-icon.png", "apple-touch-icon.png"), ("/icon.png", "icon-512.png")],
)
def test_icons_are_the_ones_the_website_serves(path, site_file):
    source = REPO_PUBLIC / site_file
    if not source.exists():  # the service image is built from agent-service/ alone
        pytest.skip("website assets not present")
    assert client.get(path).content == source.read_bytes()


def test_favicon_paths_stay_crawlable():
    parser = RobotFileParser()
    parser.parse(client.get("/robots.txt").text.splitlines())
    for path in ("/favicon.ico", "/icon.png", "/apple-touch-icon.png"):
        assert parser.can_fetch("Googlebot", f"https://api.antwork.io{path}"), path
