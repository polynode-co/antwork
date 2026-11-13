"""`get_performance` through the Next.js `performance-table` route gives the same tool results.

`PERFORMANCE_VIA_NEXT` moves the table `get_performance` builds from
`buildWorkspacePerformance`'s report out of this file into
`src/lib/metrics/performance-table.ts`. It ships OFF; this file proves
flipping it changes nothing the model sees.

`test/fixtures/performance-table-contract.json` holds reports and the calls.
`route` is written by `test/unit/internal-performance-table.test.ts` (the route
on the same report); `expected` here with `PERFORMANCE_CONTRACT_WRITE=1`, the
old Python shaping of that report.
"""

from __future__ import annotations

import copy
import json
import os
from pathlib import Path

import pytest

from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/performance-table-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
RECORD = os.environ.get("PERFORMANCE_CONTRACT_WRITE") == "1"
CASES = FIXTURE["cases"]


@pytest.fixture
def env(monkeypatch):
    async def resolve(_w=None):
        return FIXTURE["workspaceId"]

    async def stamp(payload, _wid, **_kwargs):
        return {**payload, "stamped": True}

    async def hint(payload, _wid, **_kwargs):
        return {**payload, "hinted": True}

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_with_first_draft_hint", hint)
    user = context._user_id.set(FIXTURE["actorId"])
    yield
    context._user_id.reset(user)


async def _run(monkeypatch, case, *, via_next: bool):
    calls = []

    def table(wid, *, actor_id, days, limit, platform=None, account_id=None, report=False, series=False):
        # The tool always asks for the report: the daily and follower tables and
        # the findings, as columns by default (#2871).
        assert report is True and account_id is None and series is True
        calls.append(("table", wid, actor_id, days, limit, platform))
        return copy.deepcopy(case["route"]["body"])

    monkeypatch.setattr(nextjs_client, "performance_table", table)
    return await server.get_performance(**case["args"]), calls


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_the_tool_answers_the_recorded_result(env, monkeypatch, case):
    assert "route" in case, "run PERFORMANCE_CONTRACT_WRITE=1 jest test/unit/internal-performance-table.test.ts"
    on, calls = await _run(monkeypatch, case, via_next=True)
    if RECORD:
        case["expected"] = on
    assert on == case["expected"], "the tool no longer answers what the fixture recorded"
    req = case["request"]
    assert calls == [("table", FIXTURE["workspaceId"], FIXTURE["actorId"], req["days"], req["limit"], req.get("platform"))]


def test_fixture_written():
    if RECORD:
        FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
    assert all("expected" in c for c in CASES), "run with PERFORMANCE_CONTRACT_WRITE=1"



def test_the_client_posts_to_the_table_route(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append((url, payload)) or {})
    nextjs_client.performance_table("ws1", actor_id="u1", days=7, limit=5, platform="x")
    assert sent[0][0].endswith("/api/internal/workspace/ws1/performance-table")
    assert sent[0][1] == {"actorId": "u1", "days": 7, "limit": 5, "platform": "x"}


def test_the_client_asks_for_the_report_and_one_account(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append(payload) or {})
    nextjs_client.performance_table("ws1", actor_id="u1", days=7, limit=5, account_id="acc_1", report=True)
    assert sent == [{"actorId": "u1", "days": 7, "limit": 5, "accountId": "acc_1", "report": True}]


async def test_the_report_passes_through_with_its_findings(env, monkeypatch):
    answer = {"schema": {"fields": []}, "rows": [], "rowCount": 0, "platformTotals": {},
              "daily": {"rows": []}, "followers": {"rows": []}, "findings": {"timezone": "UTC"}}
    seen = {}

    def table(wid, **kwargs):
        seen.update(kwargs)
        return copy.deepcopy(answer)

    monkeypatch.setattr(nextjs_client, "performance_table", table)
    result = await server.get_performance(account_id="acc_1", days=14)
    assert result["findings"] == {"timezone": "UTC"} and result["daily"] == {"rows": []}
    assert seen["account_id"] == "acc_1" and seen["days"] == 14 and seen["report"] is True
    assert seen["series"] is True
