"""SSRF guard for caller-supplied URLs (`app/storage/safe_fetch.py`).

DNS is stubbed so the tests never touch the network: each host maps to the
addresses a real resolver would return for the case under test.
"""

from __future__ import annotations

import socket

import httpx
import pytest

from app.storage import firebase_storage, safe_fetch
from app.storage.safe_fetch import BlockedUrl, ResponseTooLarge, check_url, safe_get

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


def _client(routes, seen=None):
    """Route on the Host header + path: the URL itself carries the pinned IP."""

    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        key = f"{request.url.scheme}://{request.headers['host']}{request.url.raw_path.decode()}"
        return routes[key]

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_connects_to_the_vetted_ip_with_original_host_and_sni():
    seen: list[httpx.Request] = []
    client = _client({"https://public.example/a.png": httpx.Response(200, content=b"ok")}, seen)
    assert safe_get(client, "https://public.example/a.png", max_bytes=10).content == b"ok"
    assert seen[0].url.host == "93.184.216.34"
    assert seen[0].headers["host"] == "public.example"
    assert seen[0].extensions["sni_hostname"] == "public.example"


def test_redirect_to_metadata_is_blocked():
    client = _client(
        {"https://public.example/a.png": httpx.Response(302, headers={"location": "http://169.254.169.254/"})}
    )
    with pytest.raises(BlockedUrl):
        safe_get(client, "https://public.example/a.png", max_bytes=10)


def test_public_redirect_is_followed():
    client = _client(
        {
            "https://public.example/a.png": httpx.Response(301, headers={"location": "/b.png"}),
            "https://public.example/b.png": httpx.Response(200, content=b"ok"),
        }
    )
    assert safe_get(client, "https://public.example/a.png", max_bytes=10).content == b"ok"


def test_allow_host_checks_every_hop():
    """A preview fetch (`allow_host`) may not be redirected off its host list."""
    client = _client(
        {
            "https://public.example/a.png": httpx.Response(302, headers={"location": "https://v6.example/b.png"}),
            "https://v6.example/b.png": httpx.Response(200, content=b"ok"),
        }
    )
    with pytest.raises(BlockedUrl):
        safe_get(client, "https://public.example/a.png", max_bytes=10, allow_host=lambda h: h == "public.example")
    with pytest.raises(BlockedUrl):
        safe_get(client, "https://v6.example/b.png", max_bytes=10, allow_host=lambda h: h == "public.example")
    assert safe_get(client, "https://v6.example/b.png", max_bytes=10, allow_host=lambda h: h == "v6.example").content == b"ok"


def test_redirect_loop_is_capped():
    client = _client({"https://public.example/a": httpx.Response(302, headers={"location": "/a"})})
    with pytest.raises(BlockedUrl):
        safe_get(client, "https://public.example/a", max_bytes=10)


def test_body_past_the_cap_is_refused():
    client = _client({"https://public.example/big": httpx.Response(200, content=b"x" * 11)})
    with pytest.raises(ResponseTooLarge):
        safe_get(client, "https://public.example/big", max_bytes=10)


@pytest.mark.parametrize(
    "data,expected",
    [
        (b"\x89PNG\r\n\x1a\n" + b"0" * 8, "image/png"),
        (b"\xff\xd8\xff\xe0" + b"0" * 8, "image/jpeg"),
        (b"GIF89a" + b"0" * 8, "image/gif"),
        (b"RIFF0000WEBP" + b"0" * 4, "image/webp"),
        (b"%PDF-1.7" + b"0" * 8, "application/pdf"),
        (b"\x00\x00\x00\x18ftypisom", "video/mp4"),
        (b"\x00\x00\x00\x14ftypqt  ", "video/quicktime"),
        (b"\x00\x00\x00\x1cftypavif", "image/avif"),
        (b"\x00\x00\x00\x18ftypheic", None),
        (b"\x1a\x45\xdf\xa3" + b"0" * 8, "video/webm"),
        (b'{"openapi": "3.1.0"}', None),
        (b"<!doctype html><script>", None),
        (b"<svg xmlns=", None),
    ],
)
def test_sniff_media_type(data, expected):
    assert firebase_storage.sniff_media_type(data) == expected


def test_upload_from_url_refuses_metadata_without_exception(caplog):
    with caplog.at_level("WARNING"):
        assert firebase_storage.upload_from_url("ws", "http://metadata.google.internal/x") is None
    assert not any(r.exc_info for r in caplog.records)


def test_upload_from_url_refuses_json_dressed_as_an_image(monkeypatch):
    def fake_get(client, url, *, max_bytes):
        return safe_fetch.Fetched(200, httpx.Headers({"content-type": "image/png"}), b'{"a": 1}' * 50)

    monkeypatch.setattr(firebase_storage, "safe_get", fake_get)
    monkeypatch.setattr(firebase_storage.storage, "bucket", lambda *_: pytest.fail("must not store"))
    assert firebase_storage.upload_from_url("ws", "https://public.example/x.png") is None
