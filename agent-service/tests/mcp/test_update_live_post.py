"""update_post on a published post: `text` alone goes to Next.js, which edits
the live post where the platform allows it; anything else is still refused.
"""

from __future__ import annotations

from app.mcp import server

LIVE = {"id": "p1", "workspaceId": "ws1", "status": "published", "platform": "linkedin"}


def _wire(monkeypatch, scopes_ok: bool = True):
    sent: list[dict] = []
    scopes: list[str] = []

    async def resolve(_wid):
        return "ws1"

    async def via_next(post, wid, post_id, **kwargs):
        sent.append({"post_id": post_id, **kwargs})
        return {"success": True, "postId": post_id, "updatedFields": ["text"], "editedLive": True}

    def require(scope):
        scopes.append(scope)
        if not scopes_ok:
            raise RuntimeError("missing scope")

    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(LIVE))
    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "_update_post_via_next", via_next)
    monkeypatch.setattr(server, "require_scope", require)
    return sent, scopes


async def test_text_alone_edits_the_live_post_with_the_publish_scope(monkeypatch):
    sent, scopes = _wire(monkeypatch)

    out = await server.update_post_tool(post_id="p1", text="Fixed typo")

    assert out["editedLive"] is True
    assert "publish" in scopes
    assert sent[0]["text"] == "Fixed typo" and sent[0]["reschedule"] is False
    assert all(sent[0][k] is None for k in ("hashtags", "status", "scheduled_for", "account_id"))


async def test_anything_beside_text_is_still_refused(monkeypatch):
    sent, _ = _wire(monkeypatch)

    out = await server.update_post_tool(post_id="p1", text="Fixed", hashtags=["ai"])

    assert out["error"] == "post_already_published"
    assert "LinkedIn" in out["message"]
    assert sent == []


async def test_no_text_is_refused(monkeypatch):
    sent, _ = _wire(monkeypatch)

    out = await server.update_post_tool(post_id="p1", goal="Promote")

    assert out["error"] == "post_already_published"
    assert sent == []


async def test_a_youtube_visibility_change_names_youtube_studio(monkeypatch):
    # "Make the published video public": Antwork's YouTube scopes upload but
    # cannot edit, so the refusal points at the video in YouTube Studio.
    sent, _ = _wire(monkeypatch)
    video = {
        **LIVE,
        "platform": "youtube",
        "platformStatus": {"youtube": {"status": "success", "postId": "vid123", "publishedUrl": "https://youtu.be/vid123"}},
    }
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(video))

    out = await server.update_post_tool(post_id="p1", platform_options={"privacyStatus": "public"})

    assert out["error"] == "post_already_published"
    assert out["canChangeInAntwork"] == ["thumbnail"]
    assert "thumbnailUrl" in out["nextStep"]
    assert out["manualEdit"]["url"] == "https://studio.youtube.com/video/vid123/edit"
    assert "visibility" in out["message"] and "second post" in out["message"]
    assert "Only if they want it replaced" in out["nextStep"]
    assert out["liveUrl"] == "https://youtu.be/vid123"
    assert sent == []


def test_the_guidance_matches_the_platform_rules():
    from app.mcp import platform_rules

    reel = platform_rules.published_edit_guidance("instagram", "1789", "https://www.instagram.com/reel/abc/")
    assert reel["canChangeInAntwork"] == []
    assert reel["manualEdit"]["url"] == "https://www.instagram.com/reel/abc/"
    assert reel["message"].startswith("Antwork cannot change anything on a live Instagram post. To change it, use the Instagram app")
    youtube = platform_rules.published_edit_guidance("youtube", "vid123")
    assert youtube["canChangeInAntwork"] == ["thumbnail"]
    assert youtube["message"].startswith("On YouTube Antwork can change the live post's thumbnail. Anything else is changed in YouTube Studio")
    linkedin = platform_rules.published_edit_guidance("linkedin")
    assert linkedin["canChangeInAntwork"] == ["text"]
    assert linkedin["message"].startswith("On LinkedIn Antwork can change only the live post's text, sent alone. Anything else")


async def test_a_youtube_title_and_captions_go_to_next_as_platform_options(monkeypatch):
    # #2766: on a live YouTube video the title, description, captions and
    # playlist change through Next.js, which checks the youtube.force-ssl gate.
    sent, scopes = _wire(monkeypatch)
    video = {**LIVE, "platform": "youtube", "platformStatus": {"youtube": {"status": "success", "postId": "vid123"}}}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(video))
    options = {"title": "New title", "captions": [{"language": "ar", "srt": "1\n00:00:01,000 --> 00:00:02,000\nhi"}]}

    out = await server.update_post_tool(post_id="p1", platform_options=options)

    assert out["editedLive"] is True
    assert "publish" in scopes
    assert sent[0]["platform_options"] == options and sent[0]["text"] is None


async def test_a_youtube_refusal_names_the_live_platform_options(monkeypatch):
    sent, _ = _wire(monkeypatch)
    video = {**LIVE, "platform": "youtube", "platformStatus": {"youtube": {"status": "success", "postId": "vid123"}}}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(video))

    out = await server.update_post_tool(post_id="p1", platform_options={"title": "T", "privacyStatus": "public"})

    assert out["error"] == "post_already_published"
    assert "captions" in out["nextStep"] and "youtube_manage_unavailable" in out["nextStep"]
    assert sent == []


async def test_a_youtube_thumbnail_alone_goes_to_next_as_a_live_change(monkeypatch):
    # #3568: a published video's (or Short's) custom thumbnail, which needs only
    # youtube.upload; Next.js checks the image and calls thumbnails.set.
    sent, scopes = _wire(monkeypatch)
    video = {**LIVE, "platform": "youtube", "platformStatus": {"youtube": {"status": "success", "postId": "vid123"}}}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(video))
    options = {"thumbnailUrl": "https://cdn.example.com/thumb.jpg"}

    out = await server.update_post_tool(post_id="p1", platform_options=options)

    assert out["editedLive"] is True
    assert "publish" in scopes
    assert sent[0]["platform_options"] == options and sent[0]["text"] is None


async def test_youtube_tags_and_spoken_language_change_live_too(monkeypatch):
    # #2947: tags and defaultAudioLanguage join the live video's changes.
    sent, _ = _wire(monkeypatch)
    video = {**LIVE, "platform": "youtube", "platformStatus": {"youtube": {"status": "success", "postId": "vid123"}}}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(video))
    options = {"tags": ["solar", "home battery"], "defaultAudioLanguage": "es"}

    out = await server.update_post_tool(post_id="p1", platform_options=options)

    assert out["editedLive"] is True
    assert sent[0]["platform_options"] == options
