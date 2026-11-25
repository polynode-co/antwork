"""A post id cut to its first characters reads as shortened, not as a deleted post (#3423).

prd 2026-11: AI clients passed get_post the first 8 characters of a post id,
and every one matched exactly one real post. "Deleted or never existed" was
the wrong answer; the right one asks for the full id.
"""

from __future__ import annotations

import pytest

from app.mcp import nextjs_client, server

FULL_ID = "aB3dE5fG7hJ9kL1mN3pQ"
assert len(FULL_ID) == server._POST_ID_LENGTH


@pytest.fixture
def wired(monkeypatch):
    """A workspace whose post-read route refuses every id, as it does for a prefix."""

    async def resolve(_w=None, *_a):
        return "ws-a"

    async def workspaces():
        return [{"id": "ws-a", "name": "Alpha"}]

    def read_post(wid, *, actor_id, post_id):
        raise nextjs_client.InternalRefusal({"error": "post_not_found"})

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "get_user_workspaces", workspaces)
    monkeypatch.setattr(server, "get_post_by_id", lambda pid: None)
    monkeypatch.setattr(server, "get_posts_replacing", lambda pid, wid: [])
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "get_user_identity", lambda uid: {"email": "me@example.com"})
    monkeypatch.setattr(nextjs_client, "read_post", read_post)


async def test_get_post_on_an_8_character_prefix_asks_for_the_full_id(wired):
    out = await server.get_post(post_id=FULL_ID[:8])
    assert out["error"] == "Post not found."
    assert "Deleted or never existed" not in out["hint"]
    assert "shortened" in out["hint"]
    assert "full id" in out["hint"]
    assert "list_posts" in out["nextStep"]


async def test_a_full_length_unknown_id_keeps_today_s_answer(wired):
    out = await server.get_post(post_id=FULL_ID)
    assert out["error"] == "Post not found."
    assert out["hint"].startswith(server._NOT_FOUND["hint"])
    assert "shortened" not in out["hint"]


async def test_the_other_post_tools_share_it(wired):
    out = await server._single_target(FULL_ID[:8], None)
    assert out["error"] == "Post not found."
    assert "shortened" in out["hint"]


@pytest.mark.parametrize(
    "post_id",
    [
        "nope",  # too short to be a prefix anyone made
        "1234567890123456789",  # a network's own numeric id (X, TikTok)
        "old-draft",  # not a Firestore id at all
        FULL_ID,
    ],
)
def test_only_a_letters_and_digits_id_shorter_than_a_post_id_counts(post_id):
    assert server._shortened_post_id(post_id) is None


def test_the_answer_says_nothing_about_whether_the_post_exists():
    # The same answer for any prefix, so it cannot tell a caller which exist.
    one = server._shortened_post_id("aB3dE5fG")
    other = server._shortened_post_id("zZ9yY8xX")
    assert {k: v.replace("zZ9yY8xX", "aB3dE5fG") for k, v in other.items()} == one
