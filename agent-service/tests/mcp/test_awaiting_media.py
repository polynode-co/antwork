"""A ChatGPT send that waits for its image (#3555, `src/lib/posts/awaiting-media.ts`).

The routes hold the send; the agent only says the caller is ChatGPT
(`awaitMedia`) and relays what an added image did (`awaitingSend`). Other
clients send exactly what they sent before.
"""

from __future__ import annotations

import pytest

from app.mcp import context, nextjs_client, server


@pytest.fixture
def sent(monkeypatch):
    calls: list[tuple[str, dict]] = []

    def publish(wid, post_id, tiktok_settings=None, **kwargs):
        calls.append(("publish", kwargs))
        return {"success": True}

    def schedule(wid, post_id, scheduled_for, tiktok_settings=None, **kwargs):
        calls.append(("schedule", kwargs))
        return {"success": True}

    monkeypatch.setattr(nextjs_client, "publish_post", publish)
    monkeypatch.setattr(nextjs_client, "schedule_post", schedule)
    return calls


@pytest.mark.parametrize("client, expected", [("openai-mcp", True), ("claude-ai", False), (None, False)])
async def test_only_chatgpt_sends_ask_to_wait_for_the_image(sent, client, expected):
    context.set_client_name(client)
    try:
        await server._queue_publish("ws-1", "p1", None)
        await server._queue_schedule("ws-1", "p1", "2026-12-01T10:00:00Z", None)
    finally:
        context.set_client_name(None)
    for _kind, kwargs in sent:
        assert kwargs.get("await_media", False) is expected


def test_the_client_puts_await_media_on_the_route_body(monkeypatch):
    bodies: list[dict] = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, **kw: bodies.append(payload) or {})
    nextjs_client.publish_post("ws-1", "p1", actor_id="u1", await_media=True)
    nextjs_client.schedule_post("ws-1", "p1", "2026-12-01T10:00:00Z", actor_id="u1", await_media=True)
    nextjs_client.publish_post("ws-1", "p1", actor_id="u1")
    assert [b.get("awaitMedia") for b in bodies] == [True, True, None]


async def test_an_added_image_says_what_the_held_send_did(monkeypatch):
    outcome = {"postId": "p1", "sent": True, "status": "publishing", "message": "publishing now"}
    monkeypatch.setattr(
        nextjs_client,
        "attach_media",
        lambda *a, **kw: {"attached": ["p1"], "notAttached": [], "publishBlockers": {}, "awaitingSend": [outcome]},
    )
    result = await server._append_media_via_next("ws-1", ["https://x/a.png"], ["p1"], updated_by="u1")
    assert result["awaitingSend"] == [outcome]


def test_a_held_send_reads_as_a_guard_refusal_and_an_expected_outcome():
    from app.analytics import mcp_results

    assert "awaiting_media" in server._GUARD_CODES
    assert "awaiting_media" in mcp_results._EXPECTED_CODES


def test_chatgpt_upload_note_says_an_approved_send_waits_for_the_image():
    note = server.CHATGPT_UPLOAD_NOTE
    assert "held for the image" in note and "`mediaUrl`" in note
