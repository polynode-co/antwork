"""SSRF guard for caller-supplied URLs (`app/storage/safe_fetch.py`).

DNS is stubbed so the tests never touch the network: each host maps to the
addresses a real resolver would return for the case under test.
"""

from __future__ import annotations

import socket

import httpx
import pytest

from app.storage import firebase_storage, safe_fetch
from app.storage.safe_fetch import BlockedUrl, check_url, safe_get

_DNS = {
    "public.example": ["93.184.216.34"],
    "metadata.google.internal": ["169.254.169.254"],
    "localhost": ["127.0.0.1", "::1"],
    "internal.example": ["10.8.0.3"],
    "mixed.example": ["93.184.216.34", "192.168.1.1"],
    "mapped.example": ["::ffff:169.254.169.254"],
    "v6.example": ["2606:2800:220:1:248:1893:25c8:1946"],
}


@pytest.fixture(autouse=True)
def fake_dns(monkeypatch):
    def getaddrinfo(host, port, *args, **kwargs):
        if host in _DNS:
            addrs = _DNS[host]
        else:
            try:
                socket.inet_pton(socket.AF_INET6 if ":" in host else socket.AF_INET, host)
            except OSError:
                raise socket.gaierror("unknown host") from None
            addrs = [host]
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (a, port)) for a in addrs]

    monkeypatch.setattr(safe_fetch.socket, "getaddrinfo", getaddrinfo)


@pytest.mark.parametrize(
    "url",
    [
        "https://public.example/a.png",
        "http://public.example/a.png",
        "https://public.example:443/a.png",
        "https://v6.example/a.png",
    ],
)
def test_public_urls_pass(url):
    check_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        "http://169.254.169.254/computeMetadata/v1/",
        "http://127.0.0.1:8080/",
        "http://localhost/",
        "http://[::1]/",
        "http://internal.example/",
        "http://mixed.example/",
        "http://mapped.example/",
        "http://0.0.0.0/",
        "https://public.example:8443/",
        "file:///etc/passwd",
        "gopher://public.example/",
        "ftp://public.example/a.png",
        "https:///nohost",
        "https://unknown.invalid/",
        "not a url",
    ],
)
def test_private_or_odd_urls_are_blocked(url):
    with pytest.raises(BlockedUrl):
        check_url(url)


def _client(routes):
    def handler(request: httpx.Request) -> httpx.Response:
        return routes[str(request.url)]

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_redirect_to_metadata_is_blocked():
    client = _client(
        {"https://public.example/a.png": httpx.Response(302, headers={"location": "http://169.254.169.254/"})}
    )
    with pytest.raises(BlockedUrl):
        safe_get(client, "https://public.example/a.png")


def test_public_redirect_is_followed():
    client = _client(
        {
            "https://public.example/a.png": httpx.Response(301, headers={"location": "/b.png"}),
            "https://public.example/b.png": httpx.Response(200, content=b"ok"),
        }
    )
    assert safe_get(client, "https://public.example/a.png").content == b"ok"


def test_redirect_loop_is_capped():
    client = _client({"https://public.example/a": httpx.Response(302, headers={"location": "/a"})})
    with pytest.raises(BlockedUrl):
        safe_get(client, "https://public.example/a")


def test_upload_from_url_refuses_metadata_without_exception(caplog):
    with caplog.at_level("WARNING"):
        assert firebase_storage.upload_from_url("ws", "http://metadata.google.internal/x") is None
    assert not any(r.exc_info for r in caplog.records)


def test_inline_external_url_refuses_localhost():
    assert firebase_storage.to_inline_data_url("http://127.0.0.1:8080/logo.png") is None
