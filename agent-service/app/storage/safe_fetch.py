"""Fetch a caller-supplied URL without letting it reach our own network.

`upload_media(image_url=...)` and the workspace `logoUrl` both make this
service GET whatever URL a user hands it. Unchecked, that is a server-side request forgery: a URL pointing at `metadata.google.internal`, `169.254.169.254` or `127.0.0.1:8080` would try to read the service account's token, with only the metadata server's `Metadata-Flavor` header requirement in the way.

So every such fetch goes through `safe_get`, which:
  - allows only http(s) on the default ports,
  - resolves the host and refuses it unless EVERY address is public,
  - follows redirects itself, re-checking each hop, because a public URL
    that 302s to the metadata server is the oldest bypass there is.

Residual gap, known: httpx resolves the name again when it connects, so a
DNS record that flips between our check and the connect (rebinding) is not
covered. Closing that needs a transport that dials the vetted IP; the check
here removes every direct and redirect-based path.
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urljoin, urlsplit

import httpx

_ALLOWED_SCHEMES = frozenset({"http", "https"})
_ALLOWED_PORTS = frozenset({None, 80, 443})
_MAX_REDIRECTS = 5


class BlockedUrl(ValueError):
    """The URL points somewhere this service must not fetch from.

    A refusal of the caller's input, not a defect of ours: log it, never
    report it as an `$exception`.
    """


def _is_public(addr: str) -> bool:
    ip = ipaddress.ip_address(addr.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def check_url(url: str) -> None:
    """Raise `BlockedUrl` unless *url* is http(s) to a public host."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError as exc:
        raise BlockedUrl(f"Malformed URL: {exc}") from exc
    if parts.scheme.lower() not in _ALLOWED_SCHEMES:
        raise BlockedUrl(f"Scheme {parts.scheme!r} is not allowed")
    if port not in _ALLOWED_PORTS:
        raise BlockedUrl(f"Port {port} is not allowed")
    host = parts.hostname
    if not host:
        raise BlockedUrl("URL has no host")
    try:
        infos = socket.getaddrinfo(host, port or 443, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as exc:
        raise BlockedUrl(f"Host {host!r} does not resolve") from exc
    addrs = {info[4][0] for info in infos}
    if not addrs or not all(_is_public(a) for a in addrs):
        raise BlockedUrl(f"Host {host!r} resolves to a non-public address")


def safe_get(client: httpx.Client, url: str) -> httpx.Response:
    """GET *url* with *client*, checking the target of every hop.

    *client* must be built with `follow_redirects=False` (the httpx default);
    this function does the following itself. Raises `BlockedUrl` for a
    refused hop and lets httpx errors propagate.
    """
    for _ in range(_MAX_REDIRECTS + 1):
        check_url(url)
        resp = client.get(url, follow_redirects=False)
        location = resp.headers.get("location")
        if not resp.is_redirect or not location:
            return resp
        resp.close()
        url = urljoin(url, location)
    raise BlockedUrl(f"More than {_MAX_REDIRECTS} redirects")
