"""Half an emoji never reaches a write or fails a result (prd 2026-11-01)."""

from __future__ import annotations

import json

from app.mcp import server, text_repair


def test_a_lone_surrogate_is_dropped_and_a_split_pair_joined():
    lone = json.loads('"Clip of the day \\ud83d end"')
    assert text_repair.repair_text(lone) == "Clip of the day  end"
    split = "a" + "\ud83d" + "\ude80" + "b"  # two code points that are one rocket
    assert text_repair.repair_text(split) == "a\U0001F680b"
    assert text_repair.repair_text("plain ok 🚀") == "plain ok 🚀"


def test_repair_walks_containers_and_leaves_clean_ones_as_they_are():
    clean = {"text": "ok", "tags": ["a", "b"], "n": 3}
    assert text_repair.repair(clean) is clean
    dirty = {"text": "x\ud83d", "variants": ["y\udc00"], "keep": (1, "z")}
    fixed = text_repair.repair(dirty)
    assert fixed == {"text": "x", "variants": ["y"], "keep": (1, "z")}
    json.dumps(fixed).encode("utf-8")  # serializes now


async def test_the_tool_wrapper_repairs_arguments_and_result(monkeypatch):
    seen = {}

    async def tool(text: str):
        seen["text"] = text
        return {"text": text + "\ud83d", "ok": True}

    monkeypatch.setattr(server.mcp_sdk, "record_tool_result", lambda result: None)
    wrapped = server._reporting_wrapper("create_post", tool)
    result = await wrapped(text="migrado \ud83d")
    assert seen["text"] == "migrado "
    assert result == {"text": "migrado ", "ok": True}
    json.dumps(result, ensure_ascii=False).encode("utf-8")


async def test_a_wrong_workspace_id_answers_with_the_workspaces_there_are(monkeypatch):
    async def none(_w):
        return None

    async def listed():
        return [{"id": "ws1", "name": "EXAMPLEWORKS"}, {"id": "ws2", "name": "Side"}]

    monkeypatch.setattr(server, "resolve_workspace_id", none)
    monkeypatch.setattr(server, "get_user_workspaces", listed)
    out = await server._resolve_wid("Exampleworks Brand")
    assert out["error"] == "Workspace not found or access denied."
    assert out["workspaces"] == [{"id": "ws1", "name": "EXAMPLEWORKS"}, {"id": "ws2", "name": "Side"}]
    assert "Exampleworks Brand" in out["hint"]


async def _resolve_among(monkeypatch, value, names):
    from app.mcp import context

    async def listed():
        return [{"id": f"ws{i}", "name": n} for i, n in enumerate(names)]

    async def no_default():
        return "ws-default"

    monkeypatch.setattr(context, "get_user_workspaces", listed)
    monkeypatch.setattr(context, "get_user_default_workspace_id", no_default)
    return await context.resolve_workspace_id(value)


async def test_a_name_spaced_differently_still_resolves(monkeypatch):
    """#3009: Cursor sent "Example Build" for a workspace named "examplebuild"."""
    assert await _resolve_among(monkeypatch, "Example Build", ["examplebuild", "Other"]) == "ws0"
    assert await _resolve_among(monkeypatch, "acme-inc", ["Acme Inc.", "Beta"]) == "ws0"


async def test_a_name_two_workspaces_share_once_normalised_is_still_refused(monkeypatch):
    assert await _resolve_among(monkeypatch, "acme inc", ["Acme-Inc", "ACME INC!", "Beta"]) is None
    assert await _resolve_among(monkeypatch, "  ", ["A", "B"]) is None


async def test_the_refusal_names_the_value_and_the_next_step(monkeypatch):
    async def none(_w):
        return None

    async def listed():
        return [{"id": "ws1", "name": "Mine"}]

    monkeypatch.setattr(server, "resolve_workspace_id", none)
    monkeypatch.setattr(server, "get_user_workspaces", listed)
    out = await server._resolve_wid("stale-id")
    assert "'stale-id'" in out["hint"]
    assert "leave `workspace_id` out" in out["hint"]
    assert out["workspaces"] == [{"id": "ws1", "name": "Mine"}]
