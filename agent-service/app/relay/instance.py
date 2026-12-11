"""Talking to a self-hosted Antwork instance: the URL rules, the probe, the relay call.

Every outbound request here goes to a host a stranger typed into a form, so it
is treated as hostile:

- https only, on the default port, with no credentials, query or fragment in
  the URL (`normalize_instance_url`);
- the host is resolved and refused unless every address is public: private,
  loopback, link-local (the metadata server), CGNAT, multicast and reserved
  ranges all fail, IPv4-mapped IPv6 included (`safe_fetch.resolve_public`);
- the connection goes to the address just vetted, with the name kept for the
  `Host` header and the TLS certificate check, so a DNS answer that changes
  between the check and the connect (rebinding) has nothing to change;
- redirects are never followed: a redirect is an error that asks for the final
  URL, so a public host cannot bounce the relay to an internal one;
- connect, read and total timeouts, and a cap on the response size, read as a
  stream so an oversized answer costs at most the cap;
- no proxy settings from the environment (`trust_env=False`), and nothing of
  the caller's own request (its token, cookies, addresses) is forwarded.

The API key is sent only as the `Authorization` header to the vetted host, and
never logged.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from dataclasses import dataclass

import httpx

from app.config import NEXTJS_PUBLIC_URL
from app.storage import safe_fetch

logger = logging.getLogger(__name__)

# The oldest instance the relay accepts: the MCP server version (`server.json`,
# `_SERVER_VERSION` in `app/mcp/server.py`) of the release that accepts REST API
# keys as `/mcp` Bearer tokens. Older servers ask for OAuth and cannot be relayed.
MIN_INSTANCE_VERSION = (1, 0, 4)
MIN_INSTANCE_VERSION_TEXT = ".".join(str(p) for p in MIN_INSTANCE_VERSION)

# The docs section every refusal links to (`docsSelfHosting.sections`, id
# `connect-your-instance`).
DOCS_URL = f"{NEXTJS_PUBLIC_URL}/docs/self-hosting#connect-your-instance"

# The probe is one small `initialize`; the relay waits as long as a tool can
# run on the instance (`publish_post` alone waits up to 25 seconds).
PROBE_TIMEOUT_SECONDS = 15.0
RELAY_TIMEOUT_SECONDS = 90.0
_CONNECT_TIMEOUT_SECONDS = 5.0

PROBE_MAX_BYTES = 256 * 1024
RELAY_MAX_RESPONSE_BYTES = 8 * 1024 * 1024

_USER_AGENT = "Antwork-Relay/1.0 (+https://antwork.io/docs/self-hosting)"

# Headers copied from the AI client's request to the instance, and back.
FORWARDED_REQUEST_HEADERS = ("content-type", "accept", "mcp-protocol-version", "mcp-session-id")
FORWARDED_RESPONSE_HEADERS = ("content-type", "mcp-session-id", "mcp-protocol-version")

_VERSION = re.compile(r"^(\d+)\.(\d+)\.(\d+)")


class InstanceError(Exception):
    """The instance could not be used. `reason` is a stable code, safe to count."""

    def __init__(self, reason: str, *, host: str = "", version: str = "") -> None:
        super().__init__(reason)
        self.reason = reason
        self.host = host
        self.version = version

    def message(self) -> str:
        """The sentence the person sees: what went wrong and what to do."""
        where = f" at {self.host}" if self.host else ""
        text = {
            "invalid_url": "That is not an instance URL the relay can use. Give your instance's MCP server URL: https, the default port, no username or query (for example https://mcp.example.com/mcp).",
            "invalid_key": "That is not an Antwork API key. Create one on your instance in Settings > Developer: it starts with ak_.",
            "blocked_host": f"Your instance{where} resolves to a private or reserved address. The relay only reaches instances on a public https address.",
            "unreachable": f"Your self-hosted Antwork{where} did not answer. Check that it is running and reachable over https from the internet, then try again.",
            "timeout": f"Your self-hosted Antwork{where} took too long to answer. Check that it is running, then try again.",
            "redirected": f"Your instance{where} answered with a redirect. Give the final MCP server URL, the one that answers without redirecting.",
            "not_antwork": f"The address{where} did not answer as an Antwork MCP server. Give your instance's MCP server URL, which usually ends in /mcp.",
            "key_rejected": f"Your self-hosted Antwork{where} refused this API key. Check that the key exists on that instance and is not revoked.",
            "key_revoked": f"Your self-hosted Antwork{where} refused the API key this connection uses, so Antwork deleted its copy. Create a new key on your instance, then reconnect Antwork in your AI app.",
            "version_too_old": f"Your instance{where} runs Antwork MCP server {self.version or 'an older version'}; the relay needs {MIN_INSTANCE_VERSION_TEXT} or newer. Upgrade the instance, then try again.",
            "response_too_large": f"Your instance{where} sent an answer larger than the relay carries ({RELAY_MAX_RESPONSE_BYTES // (1024 * 1024)} MB).",
            "bad_response": f"Your instance{where} sent an answer the relay could not read.",
            "unavailable": "The self-hosted relay is not available right now. Try again shortly.",
            "relay_off": "This Antwork connector no longer connects to self-hosted instances. To use your own Antwork, remove this connector in your AI app and add your instance's MCP server URL (for example https://mcp.example.com/mcp) as a custom connector. Nothing changed on your instance.",
        }.get(self.reason, "The self-hosted relay could not reach your instance.")
        return f"{text} Help: {DOCS_URL}"


def normalize_instance_url(raw: object) -> str:
    """The instance's MCP endpoint, `https://<host>[/<path>]/mcp`, or `InstanceError`.

    A bare origin gets `/mcp` appended, so both forms people copy work. Only the
    URL's shape is checked here; `_pinned_post` vets where it resolves.
    """
    if not isinstance(raw, str) or not raw.strip() or len(raw) > 2048:
        raise InstanceError("invalid_url")
    try:
        parsed = httpx.URL(raw.strip())
    except (httpx.InvalidURL, ValueError, TypeError) as exc:
        raise InstanceError("invalid_url") from exc
    if parsed.scheme != "https" or not parsed.host:
        raise InstanceError("invalid_url")
    if parsed.userinfo or parsed.port is not None or parsed.query or parsed.fragment:
        raise InstanceError("invalid_url")
    path = parsed.path.rstrip("/")
    if not path.endswith("/mcp"):
        path = f"{path}/mcp"
    return str(httpx.URL(scheme="https", host=parsed.host.lower(), path=path))


def instance_host(endpoint: str) -> str:
    """The host part, for messages to the person who owns it."""
    try:
        return httpx.URL(endpoint).host
    except (httpx.InvalidURL, ValueError, TypeError):
        # error-reporting: log-only — a message without the host is still a message.
        return ""


@dataclass(frozen=True)
class InstanceResponse:
    status_code: int
    headers: dict[str, str]
    content: bytes


_client: httpx.AsyncClient | None = None


def _http() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            # No HTTP(S)_PROXY or netrc from the environment: the vetted address
            # must be the one dialled.
            trust_env=False,
            follow_redirects=False,
            timeout=httpx.Timeout(RELAY_TIMEOUT_SECONDS, connect=_CONNECT_TIMEOUT_SECONDS),
            headers={"User-Agent": _USER_AGENT},
        )
    return _client


async def _pinned_post(
    endpoint: str,
    *,
    headers: dict[str, str],
    body: bytes,
    timeout: float,
    max_bytes: int,
) -> InstanceResponse:
    host = instance_host(endpoint)
    try:
        parsed, ip = await asyncio.to_thread(safe_fetch.resolve_public, endpoint)
    except safe_fetch.BlockedUrl as exc:
        raise InstanceError("blocked_host", host=host) from exc
    if parsed.scheme != "https":
        raise InstanceError("invalid_url", host=host)
    request = _http().build_request(
        "POST",
        parsed.copy_with(host=ip),
        headers={**headers, "Host": parsed.netloc.decode("ascii")},
        content=body,
        extensions={"sni_hostname": parsed.host},
    )

    async def send() -> InstanceResponse:
        response = await _http().send(request, stream=True, follow_redirects=False)
        try:
            if response.is_redirect:
                raise InstanceError("redirected", host=host)
            content = bytearray()
            # Decoded bytes, counted as they arrive: a compressed answer is held
            # to the cap after decompression, so a small bomb stays small.
            async for chunk in response.aiter_bytes():
                content += chunk
                if len(content) > max_bytes:
                    raise InstanceError("response_too_large", host=host)
            kept = {
                name: response.headers[name]
                for name in FORWARDED_RESPONSE_HEADERS
                if name in response.headers
            }
            return InstanceResponse(response.status_code, kept, bytes(content))
        finally:
            await response.aclose()

    try:
        return await asyncio.wait_for(send(), timeout=timeout)
    except (TimeoutError, httpx.TimeoutException) as exc:
        raise InstanceError("timeout", host=host) from exc
    except httpx.HTTPError as exc:
        # Connection refused, TLS failure (a certificate not valid for the
        # host), a reset: all "did not answer" to the person.
        raise InstanceError("unreachable", host=host) from exc


def _parse_version(text: object) -> tuple[int, int, int] | None:
    if not isinstance(text, str):
        return None
    match = _VERSION.match(text.strip())
    return tuple(int(p) for p in match.groups()) if match else None  # type: ignore[return-value]


def _first_message(response: InstanceResponse) -> object:
    """The JSON-RPC message in a JSON or a one-event SSE answer, or None."""
    text = response.content.decode("utf-8", errors="replace")
    content_type = response.headers.get("content-type", "")
    if "text/event-stream" in content_type:
        data = [line[5:].strip() for line in text.splitlines() if line.startswith("data:")]
        text = data[0] if data else ""
    try:
        return json.loads(text)
    except ValueError:
        # error-reporting: log-only — an unreadable answer is the instance's, reported as not_antwork.
        return None


def _auth_headers(api_key: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {api_key}"}


async def probe(endpoint: str, api_key: str) -> str:
    """Check that `endpoint` is an Antwork MCP server that accepts `api_key`.

    One `initialize` call with the key: it proves the endpoint, the key and the
    version at once, and changes nothing on the instance. Returns the server's
    version, or raises `InstanceError`.
    """
    host = instance_host(endpoint)
    body = json.dumps({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-06-18",
            "capabilities": {},
            "clientInfo": {"name": "Antwork relay", "version": "1.0"},
        },
    }).encode()
    response = await _pinned_post(
        endpoint,
        headers={
            **_auth_headers(api_key),
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        },
        body=body,
        timeout=PROBE_TIMEOUT_SECONDS,
        max_bytes=PROBE_MAX_BYTES,
    )
    if response.status_code in (401, 403):
        raise InstanceError("key_rejected", host=host)
    if response.status_code >= 400:
        raise InstanceError("not_antwork" if response.status_code in (404, 405) else "unreachable", host=host)
    message = _first_message(response)
    result = message.get("result") if isinstance(message, dict) else None
    server_info = result.get("serverInfo") if isinstance(result, dict) else None
    if not isinstance(server_info, dict) or server_info.get("name") != "Antwork":
        raise InstanceError("not_antwork", host=host)
    raw_version = server_info.get("version")
    version = _parse_version(raw_version)
    if version is None or version < MIN_INSTANCE_VERSION:
        raise InstanceError("version_too_old", host=host, version=str(raw_version or ""))
    return str(raw_version)


async def forward(endpoint: str, api_key: str, body: bytes, headers: dict[str, str]) -> InstanceResponse:
    """POST one MCP request to the instance with its key; the answer, unread and unchanged."""
    outgoing = {name: value for name, value in headers.items() if name in FORWARDED_REQUEST_HEADERS}
    outgoing.update(_auth_headers(api_key))
    return await _pinned_post(
        endpoint,
        headers=outgoing,
        body=body,
        timeout=RELAY_TIMEOUT_SECONDS,
        max_bytes=RELAY_MAX_RESPONSE_BYTES,
    )
