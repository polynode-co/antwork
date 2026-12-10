"""Fetch a caller-supplied URL without letting it reach our own network.

`add_media(url=...)` and the workspace `logoUrl` both make this
service GET whatever URL a user hands it. Unchecked, that is a server-side request forgery: a URL pointing at `metadata.google.internal`, `169.254.169.254` or `127.0.0.1:8080` would try to read the service account's token, with only the metadata server's `Metadata-Flavor` header requirement in the way.

So every such fetch goes through `safe_get`, which:
  - allows only http(s) on the default ports,
  - resolves the host and refuses it unless EVERY address is public,
  - connects to the address it just vetted, not to a fresh lookup — the URL's
    host is swapped for the IP, with the original name kept in the `Host`
    header and as the TLS SNI/certificate name. A DNS record that flips to a
    private address between the check and the connect (rebinding) therefore
    has nothing to flip,
  - follows redirects itself, re-checking each hop, because a public URL that
    302s to the metadata server is the oldest bypass there is,
  - streams the body and stops at `max_bytes`, so a huge file costs at most
    the cap in memory rather than being read whole and then rejected.
"""

from __future__ import annotations

import ipaddress
import socket
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from urllib.parse import urljoin

import httpx

_ALLOWED_SCHEMES = frozenset({"http", "https"})
_MAX_REDIRECTS = 5


class BlockedUrl(ValueError):
    """The URL points somewhere this service must not fetch from.

    A refusal of the caller's input, not a defect of ours: log it, never
    report it as an `$exception`.
    """


class ResponseTooLarge(ValueError):
    """The body ran past `max_bytes`. The caller's file, not our defect."""


@dataclass(frozen=True)
class Fetched:
    status_code: int
    headers: httpx.Headers
    content: bytes


def _is_public(addr: str) -> bool:
    ip = ipaddress.ip_address(addr.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def resolve_public(url: str) -> tuple[httpx.URL, str]:
    """Validate *url* and return it with one vetted public IP to dial.

    Parsed with httpx, the same parser that makes the request, so the host we
    check is the host we connect to. Raises `BlockedUrl` otherwise.
    """
    try:
        parsed = httpx.URL(url)
    except (httpx.InvalidURL, ValueError, TypeError) as exc:
        raise BlockedUrl(f"Malformed URL: {exc}") from exc
    if parsed.scheme not in _ALLOWED_SCHEMES:
        raise BlockedUrl(f"Scheme {parsed.scheme!r} is not allowed")
    if parsed.port is not None:
        raise BlockedUrl(f"Port {parsed.port} is not allowed")
    host = parsed.host
    if not host:
        raise BlockedUrl("URL has no host")
    try:
        infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as exc:
        raise BlockedUrl(f"Host {host!r} does not resolve") from exc
    addrs = [info[4][0] for info in infos]
    if not addrs or not all(_is_public(a) for a in addrs):
        raise BlockedUrl(f"Host {host!r} resolves to a non-public address")
    return parsed, addrs[0].split("%", 1)[0]


def _host_of(url: str) -> str:
    """*url*'s host as httpx parses it, or "" for one that will not parse."""
    try:
        return httpx.URL(url).host
    except (httpx.InvalidURL, ValueError, TypeError):
        # error-reporting: log-only — an unparseable URL has no host; resolve_public refuses it too.
        return ""


def check_url(url: str) -> None:
    """Raise `BlockedUrl` unless *url* is http(s) to a public host."""
    resolve_public(url)


@contextmanager
def safe_stream(
    client: httpx.Client, url: str, *, allow_host: Callable[[str], bool] | None = None
) -> Iterator[httpx.Response]:
    """GET *url* as `safe_get` does, yielding the final response unread.

    For a caller that must not hold the body: it reads `iter_bytes()` itself
    and enforces its own size cap on the running total. Every redirect hop is
    vetted the same way; the response is closed on exit. Raises `BlockedUrl`
    for a refused hop and lets httpx errors propagate. *allow_host*, when
    given, must also accept every hop's host name.
    """
    for _ in range(_MAX_REDIRECTS + 1):
        if allow_host is not None and not allow_host(_host_of(url)):
            raise BlockedUrl("Host is not one this fetch may read")
        parsed, ip = resolve_public(url)
        request = client.build_request(
            "GET",
            parsed.copy_with(host=ip),
            headers={"Host": parsed.netloc.decode("ascii")},
            extensions={"sni_hostname": parsed.host},
        )
        resp = client.send(request, stream=True, follow_redirects=False)
        try:
            location = resp.headers.get("location")
            if resp.is_redirect and location:
                url = urljoin(str(parsed), location)
                continue
            yield resp
            return
        finally:
            resp.close()
    raise BlockedUrl(f"More than {_MAX_REDIRECTS} redirects")


def safe_get(
    client: httpx.Client, url: str, *, max_bytes: int, allow_host: Callable[[str], bool] | None = None
) -> Fetched:
    """GET *url*, pinned to vetted IPs, checking every redirect hop.

    Raises `BlockedUrl` for a refused hop, `ResponseTooLarge` past
    `max_bytes`, and lets httpx errors propagate.
    """
    with safe_stream(client, url, allow_host=allow_host) as resp:
        body = bytearray()
        for chunk in resp.iter_bytes():
            body += chunk
            if len(body) > max_bytes:
                raise ResponseTooLarge(f"Body exceeds {max_bytes} bytes")
        return Fetched(resp.status_code, resp.headers, bytes(body))
