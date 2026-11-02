"""The URL limit counts only fetches that stored nothing.

Probing URLs through the service fails every fetch; moving a library in stores
every file. A flat count would stop a library move and slow a prober no more.
"""

from __future__ import annotations

import asyncio

import pytest

from app.mcp import context, server
from app.mcp.rate_limit import SlidingWindowLimiter


@pytest.fixture
def user():
    token = context._user_id.set("u-limit")
    server.url_fetch_limiter._hits.clear()
    try:
        yield "u-limit"
    finally:
        server.url_fetch_limiter._hits.clear()
        context._user_id.reset(token)


def _next(monkeypatch, answer, gate: asyncio.Event | None = None):
    async def via_next(wid, url, post_ids, *, reuse_only=False):
        if reuse_only:
            return None
        if gate:
            await gate.wait()
        return dict(answer)

    monkeypatch.setattr(server, "_add_from_url_via_next", via_next)


async def test_stored_files_never_count(monkeypatch, user):
    _next(monkeypatch, {"success": True, "url": "https://firebasestorage.googleapis.com/v0/b/x/o/v.mp4"})
    for i in range(50):
        out = await server._add_from_url("ws1", f"https://cdn.example.com/{i}.mp4", [])
        assert out.get("success") is True, i


async def test_failed_fetches_count_and_the_21st_is_refused(monkeypatch, user):
    _next(monkeypatch, {"error": "Could not connect to that host."})
    for i in range(20):
        assert "Could not connect" in (await server._add_from_url("ws1", f"http://10.0.0.{i}/", []))["error"]
    refused = await server._add_from_url("ws1", "http://10.0.0.99/", [])
    assert refused["error"].startswith("Too many URL uploads")
    assert "could not be stored" in refused["hint"]


async def test_parallel_calls_cannot_all_pass_an_empty_count(monkeypatch, user):
    gate = asyncio.Event()
    _next(monkeypatch, {"error": "refused"}, gate)
    calls = [asyncio.create_task(server._add_from_url("ws1", f"http://h/{i}", [])) for i in range(30)]
    await asyncio.sleep(0)
    gate.set()
    results = await asyncio.gather(*calls)
    assert sum(1 for r in results if r["error"].startswith("Too many URL uploads")) == 10


def test_release_gives_back_one_hit():
    lim = SlidingWindowLimiter(limit=2, window_seconds=600)
    assert lim.retry_after("k", now=0) == 0
    assert lim.retry_after("k", now=1) == 0
    assert lim.retry_after("k", now=2) > 0
    lim.release("k")
    assert lim.retry_after("k", now=3) == 0
    lim.release("missing")  # no-op
