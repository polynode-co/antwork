"""`create_workspace` leaves every check to `createWorkspaceForUser` and answers as before.

The write and the signup gate live in `createWorkspaceForUser`
(`src/lib/workspace-provisioning.ts`), the function the web's "Create
workspace" and `POST /api/v1/workspaces` call too, and the name rules in its
routes. Until 2026-10-24 this tool checked the name itself and pre-checked a
workspace allowance against an internal quota route; no plan caps workspaces
(`PLAN_LIMITS.workspaces` is null on every plan), so that check could never
refuse, and it is deleted with the route.

`test/fixtures/create-workspace-contract.json`: `expected` was recorded through
the old Python name checks before they were deleted; `route` by
`test/unit/internal-create-workspace.test.ts`. This requires the tool, fed
`route`, to send `request` and answer `expected`.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/create-workspace-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
CASES = FIXTURE["cases"]


def _route_answer(case):
    route = case["route"]
    if route["status"] >= 400:
        return nextjs_client.InternalRefusal(route["body"])
    return route["body"]


async def _run(monkeypatch, user_id, args, answer):
    context.set_user_context(user_id, ["write"])
    calls = []

    def create(uid, *, name=None, provision=False):
        calls.append({"userId": uid, "name": name, "provision": provision})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(nextjs_client, "create_workspace", create)
    context._workspaces_cache.set([{"id": "stale"}])
    return await server.create_workspace(**args), calls


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_the_tool_answers_the_recorded_result(monkeypatch, case):
    assert "route" in case, "run CREATE_WORKSPACE_CONTRACT_WRITE=1 jest test/unit/internal-create-workspace.test.ts"
    out, calls = await _run(monkeypatch, case["userId"], case["args"], _route_answer(case))
    assert out == case["expected"], "the tool no longer answers what the fixture recorded"
    assert calls == [{"userId": case["userId"], "name": case["request"]["name"], "provision": False}]
    if out.get("success"):
        assert context._workspaces_cache.get() is None, "a new workspace invalidates this request's list"


def test_the_allowance_pre_check_is_gone():
    """It could never refuse (every plan is uncapped); the quota route it read is deleted."""
    assert not hasattr(nextjs_client, "get_post_quota")


async def test_a_held_account_is_told_it_is_under_review(monkeypatch):
    """The one deliberate difference: the old path answered a held account with
    "Failed to create workspace. Please try again.", which the model retried."""
    refusal = nextjs_client.InternalRefusal(
        {"error": "account_under_review", "message": "This account is being reviewed and cannot create a workspace yet."}
    )
    out, _ = await _run(monkeypatch, "u1", {"name": "Brand"}, refusal)
    assert out == {
        "error": "account_under_review",
        "message": "This account is being reviewed and cannot create a workspace yet.",
    }


async def test_a_route_failure_reads_as_before(monkeypatch):
    for failure in (
        nextjs_client.InternalServerError("boom", 500),
        nextjs_client.InternalRefusal({"error": "something_new"}),
        RuntimeError("reset"),
    ):
        out, _ = await _run(monkeypatch, "u1", {"name": "Brand"}, failure)
        assert out == {"error": "Failed to create workspace. Please try again."}
