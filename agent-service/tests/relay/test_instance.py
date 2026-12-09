"""The relay's outbound calls: URL rules, the SSRF guard, the probe and its refusals."""

from __future__ import annotations

import httpx
import pytest

from app.relay import instance
from app.relay.instance import InstanceError, normalize_instance_url

from .conftest import API_KEY, ENDPOINT, initialize_answer


class TestNormalize:
    @pytest.mark.parametrize(
        "raw, expected",
        [
            ("https://antwork.example.org", "https://antwork.example.org/mcp"),
            ("https://antwork.example.org/", "https://antwork.example.org/mcp"),
            ("https://antwork.example.org/mcp", "https://antwork.example.org/mcp"),
            ("  https://Antwork.Example.org/mcp/  ", "https://antwork.example.org/mcp"),
            ("https://example.org/antwork", "https://example.org/antwork/mcp"),
        ],
    )
    def test_accepts_an_https_origin_or_mcp_url(self, raw, expected):
        assert normalize_instance_url(raw) == expected

    @pytest.mark.parametrize(
        "raw",
        [
            "http://antwork.example.org/mcp",
            "https://antwork.example.org:8443/mcp",
            "https://user:pw@antwork.example.org/mcp",
            "https://antwork.example.org/mcp?x=1",
            "https://antwork.example.org/mcp#frag",
            "ftp://antwork.example.org",
            "antwork.example.org",
            "",
            None,
            "https://" + "a" * 3000 + ".org",
        ],
    )
    def test_refuses_anything_else(self, raw):
        with pytest.raises(InstanceError) as err:
            normalize_instance_url(raw)
        assert err.value.reason == "invalid_url"


class TestSsrfGuard:
    @pytest.mark.parametrize(
        "host",
        [
            "metadata.google.internal",
            "localhost",
            "internal.example.org",
            "cgnat.example.org",
            "mixed.example.org",
            "mapped.example.org",
            "127.0.0.1",
            "169.254.169.254",
            "10.0.0.1",
            "[::1]",
            "[fd00:ec2::254]",
        ],
    )
    async def test_a_non_public_host_is_never_dialled(self, remote, host):
        with pytest.raises(InstanceError) as err:
            await instance.probe(f"https://{host}/mcp", API_KEY)
        assert err.value.reason == "blocked_host"
        assert remote.requests == []

    async def test_an_unknown_host_is_refused(self, remote):
        with pytest.raises(InstanceError) as err:
            await instance.probe("https://nowhere.invalid/mcp", API_KEY)
        assert err.value.reason == "blocked_host"

    async def test_dials_the_vetted_address_with_the_name_kept(self, remote):
        await instance.probe(ENDPOINT, API_KEY)
        request = remote.requests[-1]
        assert request.url.host == "93.184.216.34"
        assert request.url.scheme == "https"
        assert request.headers["host"] == "antwork.example.org"
        assert request.extensions["sni_hostname"] == "antwork.example.org"

    async def test_a_redirect_is_not_followed(self, remote):
        remote.handler = lambda request: httpx.Response(307, headers={"location": "https://169.254.169.254/"})
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "redirected"
        assert len(remote.requests) == 1

    async def test_an_oversized_answer_stops_at_the_cap(self, remote, monkeypatch):
        monkeypatch.setattr(instance, "PROBE_MAX_BYTES", 1024)
        remote.handler = lambda request: httpx.Response(200, content=b"x" * 5000)
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "response_too_large"

    async def test_a_timeout_is_its_own_reason(self, remote):
        def slow(request):
            raise httpx.ReadTimeout("slow", request=request)

        remote.handler = slow
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "timeout"

    async def test_a_connection_failure_is_unreachable(self, remote):
        def refused(request):
            raise httpx.ConnectError("refused", request=request)

        remote.handler = refused
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "unreachable"


class TestProbe:
    async def test_returns_the_version_and_sends_the_key_only_as_bearer(self, remote):
        assert await instance.probe(ENDPOINT, API_KEY) == "1.0.4"
        request = remote.requests[-1]
        assert request.headers["authorization"] == f"Bearer {API_KEY}"
        assert remote.last_json()["method"] == "initialize"
        assert API_KEY not in request.content.decode()

    async def test_reads_an_sse_answer(self, remote):
        remote.handler = lambda request: httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=b'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"Antwork","version":"1.2.0"}}}\n\n',
        )
        assert await instance.probe(ENDPOINT, API_KEY) == "1.2.0"

    @pytest.mark.parametrize("status", [401, 403])
    async def test_a_refused_key(self, remote, status):
        remote.handler = lambda request: httpx.Response(status)
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "key_rejected"

    async def test_another_server(self, remote):
        remote.handler = lambda request: initialize_answer(name="Something else")
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "not_antwork"

    async def test_not_json(self, remote):
        remote.handler = lambda request: httpx.Response(200, text="<html>hello</html>")
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "not_antwork"

    async def test_a_missing_endpoint(self, remote):
        remote.handler = lambda request: httpx.Response(404)
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "not_antwork"

    @pytest.mark.parametrize("version", ["1.0.3", "0.9.9", "dev", ""])
    async def test_an_old_version(self, remote, version):
        remote.handler = lambda request: initialize_answer(version=version)
        with pytest.raises(InstanceError) as err:
            await instance.probe(ENDPOINT, API_KEY)
        assert err.value.reason == "version_too_old"
        assert instance.MIN_INSTANCE_VERSION_TEXT in err.value.message()


class TestMessages:
    @pytest.mark.parametrize(
        "reason",
        ["invalid_url", "invalid_key", "blocked_host", "unreachable", "timeout", "redirected",
         "not_antwork", "key_rejected", "key_revoked", "version_too_old", "response_too_large",
         "bad_response", "unavailable"],
    )
    def test_every_refusal_says_what_to_do_and_links_the_docs(self, reason):
        text = InstanceError(reason, host="antwork.example.org").message()
        assert text.endswith(f"Help: {instance.DOCS_URL}")
        assert "#connect-your-instance" in text
        assert API_KEY not in text


class TestForward:
    async def test_forwards_only_the_mcp_headers_and_the_instance_key(self, remote):
        remote.handler = lambda request: httpx.Response(
            200, json={"jsonrpc": "2.0", "id": 7, "result": {}}, headers={"mcp-session-id": "s1", "set-cookie": "a=b"}
        )
        answer = await instance.forward(
            ENDPOINT,
            API_KEY,
            b'{"jsonrpc":"2.0","id":7,"method":"tools/list"}',
            {
                "content-type": "application/json",
                "accept": "application/json, text/event-stream",
                "mcp-protocol-version": "2025-06-18",
                "authorization": "Bearer the-clients-own-antwork-token",
                "cookie": "session=1",
                "x-forwarded-for": "203.0.113.9",
            },
        )
        request = remote.requests[-1]
        assert request.headers["authorization"] == f"Bearer {API_KEY}"
        assert "cookie" not in request.headers
        assert "x-forwarded-for" not in request.headers
        assert request.headers["mcp-protocol-version"] == "2025-06-18"
        assert answer.status_code == 200
        assert answer.headers == {"content-type": "application/json", "mcp-session-id": "s1"}
