"""Skills over MCP (`app/mcp/skills.py`, #3530 step 1).

Driven through the real `/mcp` middleware and session manager, on both wire
revisions: a 2026-07-28 client that speaks the skills extension lists, gets and
reads the plugin's skills; every other client sees today's server unchanged
(the regression this file exists for).

GitHub is never called: the catalog's fetch is replaced with a tarball built
here in the shape codeload.github.com serves.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import tarfile
from pathlib import Path

import anyio
import pytest

from app.analytics import mcp_sdk
from app.main import MCPRoutingMiddleware
from app.mcp import server, skills

_TOKEN_DATA = {"userId": "user-1", "scopes": [], "clientId": None}

CALENDAR_MD = (
    "---\n"
    "name: antwork-calendar\n"
    "description: Plan and batch-schedule a content calendar.\n"
    "---\n\n# Calendar\n\nUse `templates/content-calendar.md`.\n"
).encode()
TEMPLATE_MD = "# Content calendar — week of {date}\n".encode()
# YAML reads ` #` as a comment: the entry must carry what a YAML parser reads,
# not the raw line, or the host's frontmatter check fails.
VIRAL_MD = (
    "---\nname: antwork-viral\n"
    'description: Study posts like "top posts on #hashtag" and write variations.\n'
    "---\n\n# Viral\n"
).encode()


def _tarball(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for path, data in files.items():
            info = tarfile.TarInfo(f"antwork-skills-main/{path}")
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return buf.getvalue()


REPO = {
    "README.md": b"# not a skill\n",
    "skills/antwork-calendar/SKILL.md": CALENDAR_MD,
    "skills/antwork-calendar/templates/content-calendar.md": TEMPLATE_MD,
    "skills/antwork-viral/SKILL.md": VIRAL_MD,
    # Left out: the frontmatter name is not the folder's.
    "skills/misnamed/SKILL.md": b"---\nname: other\ndescription: x\n---\n",
    # Left out: no SKILL.md.
    "skills/notes/README.md": b"notes\n",
}


@pytest.fixture(autouse=True)
def _no_firestore_for_analytics(monkeypatch):
    monkeypatch.setattr(mcp_sdk, "_is_internal", lambda uid: False)


@pytest.fixture
def fetches(monkeypatch):
    """The served catalog, fresh per test; returns the list of fetch calls."""
    calls: list[int] = []

    async def fetch() -> bytes:
        calls.append(1)
        return _tarball(REPO)

    monkeypatch.setattr(skills.cache, "_fetch", fetch)
    monkeypatch.setattr(skills.cache, "_catalog", None)
    monkeypatch.setattr(skills.cache, "_next_refresh", 0.0)
    return calls


def _modern_body(method: str, params: dict) -> dict:
    return {
        "jsonrpc": "2.0",
        "id": 7,
        "method": method,
        "params": {
            **params,
            "_meta": {
                "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientInfo": {"name": "claude-ai", "version": "1.0"},
                "io.modelcontextprotocol/clientCapabilities": {"extensions": {skills.EXTENSION_ID: {}}},
            },
        },
    }


def _scope(payload: dict, protocol: bytes) -> dict:
    headers = [
        (b"host", b"api.antwork.io"),
        (b"content-type", b"application/json"),
        (b"accept", b"application/json, text/event-stream"),
        (b"mcp-protocol-version", protocol),
    ]
    if protocol == b"2026-07-28":
        headers.append((b"mcp-method", payload["method"].encode()))
        # The 2026-07-28 transport mirrors a resource read's URI into a header.
        if payload["method"] == "resources/read":
            headers.append((b"mcp-name", payload["params"]["uri"].encode()))
    return {
        "type": "http",
        "method": "POST",
        "path": "/mcp",
        "raw_path": b"/mcp",
        "root_path": "",
        "http_version": "1.1",
        "scheme": "https",
        "query_string": b"",
        "server": ("api.antwork.io", 443),
        "client": ("203.0.113.1", 1234),
        "headers": headers,
    }


async def _post(payload: dict, protocol: bytes = b"2026-07-28") -> dict:
    from mcp.server.transport_security import TransportSecuritySettings

    server.mcp.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    body = json.dumps(payload).encode()
    delivered = False

    async def receive():
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    out = {"body": b""}

    async def send(message):
        if message["type"] == "http.response.body":
            out["body"] += message.get("body", b"") or b""

    async with server.mcp.session_manager.run():
        with anyio.move_on_after(5):
            await MCPRoutingMiddleware(app=None)._handle_authenticated(
                _scope(payload, protocol), receive, send, _TOKEN_DATA
            )
    return json.loads(out["body"])


def _sha(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


# --- a 2026-07-28 client with the extension ---------------------------------


async def test_discover_declares_the_extension_and_resources(fetches):
    result = (await _post(_modern_body("server/discover", {})))["result"]
    assert result["capabilities"]["extensions"][skills.EXTENSION_ID] == {}
    assert "resources" in result["capabilities"]
    # Discovery alone downloads nothing.
    assert fetches == []


async def test_list_returns_each_skill_with_a_complete_manifest(fetches):
    result = (await _post(_modern_body("skills/list", {})))["result"]
    assert result["resultType"] == "complete"
    assert result["ttlMs"] > 0 and result["cacheScope"] == "public"
    by_name = {s["frontmatter"]["name"]: s for s in result["skills"]}
    assert set(by_name) == {"antwork-calendar", "antwork-viral"}

    calendar = by_name["antwork-calendar"]
    assert calendar["uri"] == "skill://antwork-calendar/SKILL.md"
    assert calendar["frontmatter"] == {
        "name": "antwork-calendar",
        "description": "Plan and batch-schedule a content calendar.",
    }
    assert calendar["resources"] == [
        {"uri": "skill://antwork-calendar/SKILL.md", "digest": _sha(CALENDAR_MD), "size": len(CALENDAR_MD)},
        {
            "uri": "skill://antwork-calendar/templates/content-calendar.md",
            "digest": _sha(TEMPLATE_MD),
            "size": len(TEMPLATE_MD),
        },
    ]
    assert by_name["antwork-viral"]["frontmatter"]["description"] == 'Study posts like "top posts on'


async def test_get_answers_one_skill_and_refuses_an_unknown_one(fetches):
    got = (await _post(_modern_body("skills/get", {"uri": "skill://antwork-calendar/SKILL.md"})))["result"]
    assert got["resultType"] == "complete"
    assert got["skill"]["uri"] == "skill://antwork-calendar/SKILL.md"
    assert got["ttlMs"] > 0 and got["cacheScope"] == "public"

    unknown = await _post(_modern_body("skills/get", {"uri": "skill://antwork-poster/SKILL.md"}))
    assert unknown["error"]["code"] == -32602


async def test_read_returns_the_exact_bytes_the_manifest_describes(fetches):
    for uri, data in (
        ("skill://antwork-calendar/SKILL.md", CALENDAR_MD),
        ("skill://antwork-calendar/templates/content-calendar.md", TEMPLATE_MD),
    ):
        result = (await _post(_modern_body("resources/read", {"uri": uri})))["result"]
        (content,) = result["contents"]
        assert content["uri"] == uri
        assert content["mimeType"] == "text/markdown"
        assert content["text"].encode("utf-8") == data
    # One download served every call.
    assert len(fetches) == 1


async def test_an_unlisted_skill_file_is_unknown(fetches):
    result = await _post(_modern_body("resources/read", {"uri": "skill://antwork-calendar/secret.md"}))
    assert result["error"]["code"] == -32602


async def test_skill_files_stay_out_of_resources_list(fetches):
    result = (await _post(_modern_body("resources/list", {})))["result"]
    assert not any(r["uri"].startswith("skill://") for r in result["resources"])


async def test_github_down_lists_nothing_and_does_not_retry_at_once(monkeypatch):
    calls: list[int] = []

    async def down() -> bytes:
        calls.append(1)
        raise OSError("unreachable")

    monkeypatch.setattr(skills.cache, "_fetch", down)
    monkeypatch.setattr(skills.cache, "_catalog", None)
    monkeypatch.setattr(skills.cache, "_next_refresh", 0.0)
    for _ in range(2):
        result = (await _post(_modern_body("skills/list", {})))["result"]
        assert result["skills"] == []
    assert calls == [1]


async def test_a_failed_refresh_keeps_the_last_good_copy():
    now = [0.0]
    ok = [True]

    async def fetch() -> bytes:
        if not ok[0]:
            raise OSError("unreachable")
        return _tarball(REPO)

    cache = skills.CatalogCache(fetch=fetch, clock=lambda: now[0])
    first = await cache.get()
    ok[0] = False
    now[0] += skills._TTL_S + 1
    assert await cache.get() == first


# --- everyone else: today's server, unchanged -------------------------------


async def test_legacy_initialize_has_no_extensions_and_the_same_instructions(fetches):
    payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-11-25",
            "capabilities": {},
            "clientInfo": {"name": "openai-mcp", "version": "1.0.0"},
        },
    }
    result = (await _post(payload, protocol=b"2025-11-25"))["result"]
    assert "extensions" not in result["capabilities"]
    assert result["instructions"] == server.mcp.instructions
    assert "skill://" not in result["instructions"]


@pytest.mark.parametrize("method,params", [("skills/list", {}), ("skills/get", {"uri": "skill://antwork-calendar/SKILL.md"})])
async def test_legacy_clients_get_method_not_found_for_skills(fetches, method, params):
    payload = {"jsonrpc": "2.0", "id": 2, "method": method, "params": params}
    result = await _post(payload, protocol=b"2025-11-25")
    assert result["error"]["code"] == -32601
    assert fetches == []


async def test_legacy_clients_cannot_read_skill_files(fetches):
    payload = {"jsonrpc": "2.0", "id": 3, "method": "resources/read", "params": {"uri": "skill://antwork-calendar/SKILL.md"}}
    result = await _post(payload, protocol=b"2025-11-25")
    assert "error" in result
    assert fetches == []


def test_the_tool_list_does_not_change_with_skills():
    names = {t.name for t in server.mcp._tool_manager.list_tools()}
    assert not any("skill" in n for n in names)


# --- the flag -----------------------------------------------------------------


@pytest.mark.parametrize(
    "env,expected",
    [
        ({"APP_ENV": "prd"}, False),
        ({"APP_ENV": "dev"}, True),
        ({}, True),
        ({"APP_ENV": "prd", "MCP_SKILLS_ENABLED": "1"}, True),
        ({"APP_ENV": "dev", "MCP_SKILLS_ENABLED": "0"}, False),
    ],
)
def test_on_outside_prd_unless_the_flag_says_otherwise(monkeypatch, env, expected):
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("MCP_SKILLS_ENABLED", raising=False)
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    assert skills.skills_enabled() is expected
    assert bool(skills.extensions()) is expected


# --- the plugin's real skills, when the repo is checked out next to this one --


def _plugin_skills_dir() -> Path | None:
    """antwork-skills' `skills/`, at ANTWORK_SKILLS_DIR or beside the checkout."""
    from_env = os.environ.get("ANTWORK_SKILLS_DIR")
    if from_env:
        return Path(from_env, "skills") if Path(from_env, "skills").is_dir() else None
    # Walk up: worktrees sit a few levels below the checkout.
    for parent in Path(__file__).resolve().parents[2:8]:
        candidate = parent.parent / "antwork-skills" / "skills"
        if candidate.is_dir():
            return candidate
    return None


_PLUGIN = _plugin_skills_dir()


@pytest.mark.skipif(_PLUGIN is None, reason="polynode-co/antwork-skills is not checked out (ANTWORK_SKILLS_DIR)")
def test_every_plugin_skill_is_served():
    assert _PLUGIN is not None
    tree = {
        d.name: {str(p.relative_to(d)): p.read_bytes() for p in d.rglob("*") if p.is_file()}
        for d in _PLUGIN.iterdir()
        if d.is_dir()
    }
    catalog = skills.build_catalog(tree)
    assert {s.name for s in catalog.skills} == {d for d, files in tree.items() if "SKILL.md" in files}
