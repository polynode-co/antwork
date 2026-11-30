"""api.antwork.io tells crawlers to stay off its protocol endpoints.

A crawler fetching `/oauth/register` (POST only) gets a 405, which a search
engine reports as a crawl error (#2826). The icons and the
`.well-known` files must stay crawlable: directory crawlers and favicon
fetchers read them.
"""

from urllib.robotparser import RobotFileParser

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _parser() -> RobotFileParser:
    response = client.get("/robots.txt")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    parser = RobotFileParser()
    parser.parse(response.text.splitlines())
    return parser


def test_protocol_endpoints_are_disallowed():
    robots = _parser()
    for path in ("/mcp", "/oauth/register", "/oauth/token", "/oauth/authorize", "/uploads/abc"):
        assert not robots.can_fetch("Googlebot", f"https://api.antwork.io{path}"), path


def test_public_files_stay_crawlable():
    robots = _parser()
    for path in (
        "/icons/icon-512.png",
        "/.well-known/glama.json",
        "/.well-known/openai-apps-challenge",
        "/.well-known/muse-challenge/abc",
        "/.well-known/oauth-authorization-server",
    ):
        assert robots.can_fetch("Googlebot", f"https://api.antwork.io{path}"), path
