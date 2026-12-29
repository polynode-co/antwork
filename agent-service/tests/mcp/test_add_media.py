"""`add_media`: every way of adding media is one call, onto any number of posts.

It replaced four tools on 2026-10-16: `upload_media` (a public URL),
`attach_chatgpt_file` (a ChatGPT attachment), `request_upload_url` (a one-time
address for curl) and `register_uploaded_media` (finishing a signed storage
upload, no longer needed since the upload endpoint streams any size). Library
items append through it too; `attach_media` stays only for setting the exact
list. These pin that each source still does what its old tool did, that the
sources are exclusive, and that the old names stay gone.
"""

from __future__ import annotations

import pytest

from app.analytics import mcp_results
from app.mcp import context, server
from app.storage import firebase_storage
from app.uploads import tickets

WID = "ws-1"
URL = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmedia%2Fa.png?alt=media&token=t"
URL2 = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmedia%2Fb.mp4?alt=media&token=u"
POSTS = {
    "p1": {"id": "p1", "workspaceId": WID, "platform": "linkedin", "status": "draft"},
    "p2": {"id": "p2", "workspaceId": WID, "platform": "instagram", "status": "scheduled"},
    "p-live": {"id": "p-live", "workspaceId": WID, "platform": "x", "status": "published"},
    "p-other": {"id": "p-other", "workspaceId": "ws-2", "platform": "x", "status": "draft"},
}
MEDIA = {
    "m-a": {"id": "m-a", "workspaceId": WID, "url": URL},
    "m-b": {"id": "m-b", "workspaceId": WID, "url": URL2},
    "m-other": {"id": "m-other", "workspaceId": "ws-2", "url": "https://elsewhere/x.png"},
}

REMOVED = ("upload_media", "attach_chatgpt_file", "request_upload_url", "register_uploaded_media")


@pytest.fixture
def env(monkeypatch):
    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    appended: list[tuple[str, tuple[str, ...]]] = []
    registered: list[dict] = []
    minted: list[tuple] = []

    async def wid(_w):
        return WID

    async def no_probe(url, mime):
        return None

    def register(wid, *, actor_id, url, **kw):
        registered.append({"wid": wid, "url": url, **kw})
        return {"mediaId": "m1", "type": "image"}

    def append(pid, urls, by):
        appended.append((pid, tuple([urls] if isinstance(urls, str) else urls)))

    def mint(wid, *, actor_id, post_ids, size=None, **kw):
        minted.append((actor_id, wid, list(post_ids or []), *([kw["details"]] if kw else [])))
        return {"ticketId": f"T{len(minted):042d}", **kw}

    monkeypatch.setattr(server, "_resolve_wid", wid)
    monkeypatch.setattr(server, "get_post_by_id", POSTS.get)
    monkeypatch.setattr(server, "get_media_by_id", MEDIA.get)
    monkeypatch.setattr(
        server, "get_media_types_by_url", lambda w, urls: {u: "image" for u in urls if u == URL and w == WID}
    )

    def attach(wid_, post_ids, media_urls, *, mode, actor_id):
        # The `post-media` route, as far as these tests need it: a post in
        # another workspace or already published is refused, the rest appended.
        out = {"attached": [], "notAttached": [], "publishBlockers": {}}
        for pid in post_ids:
            post = server.get_post_by_id(pid)
            if not post or post.get("workspaceId") != wid_:
                out["notAttached"].append({"postId": pid, "reason": "post_not_found", "message": f"Post {pid} is not in this workspace."})
            elif post.get("status") == "published":
                out["notAttached"].append({"postId": pid, "reason": "post_already_published", "message": "This post is already published; media cannot be added to it."})
            else:
                append(pid, media_urls, actor_id)
                out["attached"].append(pid)
        return out

    monkeypatch.setattr(server.nextjs_client, "attach_media", attach)
    monkeypatch.setattr(
        server.nextjs_client, "ingest_media", lambda w, u, *, actor_id: {"url": URL, "mediaId": "m1", "type": "image"}
    )
    monkeypatch.setattr(server.nextjs_client, "register_media", register)
    monkeypatch.setattr(server, "_measure_video_duration", no_probe)
    def stream_and_store(wid, source_url, *, prefix="upload", admit=None, deadline=None):
        # A ChatGPT attachment of 2048 bytes; the owner's storage is asked first.
        if admit is not None and not admit(2048):
            return server.UrlUploadFailure("storage_limit_reached", size=2048)
        return firebase_storage.StoredMedia(URL, "image/png", 2048)

    monkeypatch.setattr(server, "stream_url_to_storage", stream_and_store)
    monkeypatch.setattr(server.nextjs_client, "check_media_storage", lambda w, *, actor_id, size: None)
    monkeypatch.setattr(server.nextjs_client, "mint_upload_ticket", mint)
    server.url_fetch_limiter._hits.clear()
    try:
        yield {"appended": appended, "registered": registered, "minted": minted}
    finally:
        context._scopes.reset(token)


def _chatgpt_file(download_url="https://files.oaiusercontent.com/file-abc?sig=x"):
    return server.ChatGptFile(
        download_url=download_url, file_id="file-abc", mime_type="image/png", file_name="a.png"
    )


async def _file(**kw):
    return await server.add_media(file=_chatgpt_file(), **kw)


async def _url(**kw):
    return await server.add_media(url="https://example.com/a.png", **kw)


STORING = [_file, _url]


def _tools() -> dict:
    return {t.name: t for t in server.mcp._tool_manager.list_tools()}


# --- the tool list -----------------------------------------------------------


@pytest.mark.parametrize("name", REMOVED)
def test_the_four_tools_are_gone(name):
    assert name not in _tools()
    assert not hasattr(server, name)


def test_media_tools_are_four():
    media = {n for n in _tools() if "media" in n}
    assert media == {"add_media", "attach_media", "list_media", "delete_media"}


def test_annotations_scope_and_file_param():
    tool = _tools()["add_media"]
    a = tool.annotations
    assert a.title == "Add media"
    assert a.open_world_hint is True and a.read_only_hint is False and a.destructive_hint is False
    assert tool.meta == {"openai/fileParams": ["file"]}
    props = tool.parameters["properties"]
    assert set(props) == {
        "file", "url", "urls", "upload", "media_ids", "media_urls", "attach_to_post_ids", "workspace_id", "fit",
        "title", "description", "suggested_time",
    }
    assert "required" not in tool.parameters


def test_the_file_argument_accepts_null():
    # Advertised as a plain object, but a model filling unused arguments with
    # null must not fail a call that uses another source.
    model = _tools()["add_media"].fn_metadata.arg_model
    assert model.model_validate({"file": None, "url": "https://x/y"}).file is None


@pytest.mark.parametrize(
    "file",
    ["file_00000000aaaabbbbccccddddeeeeffff", "1000000001.mp4", {"file_id": "file_0000000008820ab"}],
)
async def test_a_file_reference_without_a_url_gets_the_refusal_not_a_schema_error(env, monkeypatch, file):
    # Seen from ChatGPT on 2026-10-29; validation used to fail the whole call.
    model = _tools()["add_media"].fn_metadata.arg_model
    parsed = model.model_validate({"file": file}).file
    assert parsed.download_url == ""
    monkeypatch.setattr(server, "stream_url_to_storage", lambda *a, **k: pytest.fail("must not fetch"))
    result = await server.add_media(file=parsed, attach_to_post_ids=["p1"])
    assert "did not send a fetchable file reference" in result["error"]
    assert result["recoverable"] is True


async def test_a_file_path_as_upload_gets_the_way_on_not_a_schema_error(env):
    # Claude Cowork, 2026-11-28 (#3546): pydantic refused the string before the
    # tool ran, and the model went looking for a tool that reads local files.
    model = _tools()["add_media"].fn_metadata.arg_model
    parsed = model.model_validate({"upload": "/tmp/my promo.mp4"}).upload
    assert parsed == "/tmp/my promo.mp4"
    result = await server.add_media(upload=parsed, attach_to_post_ids=["p1"])
    assert result["error"] == "upload_is_a_path"
    assert result["recoverable"] is True
    assert "add_media(upload={}, attach_to_post_ids=['p1'])" in result["nextStep"]
    assert "curl -sS -X PUT --data-binary @'/tmp/my promo.mp4' '<uploadUrl>'" in result["nextStep"]
    assert "p1" in result["mediaUrl"]
    assert env["minted"] == [] and env["registered"] == [] and env["appended"] == []
    outcome = mcp_results.ToolOutcome(ok=False, kind="tool_reported", code=result["error"])
    assert outcome.expected


async def test_a_file_path_with_no_post_points_at_the_library(env):
    result = await server.add_media(upload="clip.mp4", fit="crop")
    assert result["error"] == "upload_is_a_path"
    assert "attach_to_post_ids=[...]" in result["nextStep"] and "@clip.mp4" in result["nextStep"]
    assert "libraryUrl" in result and "mediaUrl" not in result
    assert env["minted"] == []


async def test_a_blank_upload_string_is_no_source(env):
    result = await server.add_media(upload="  ")
    assert result["error"] == "no_file_received"


def test_the_advertised_upload_schema_is_still_the_object():
    upload = _tools()["add_media"].parameters["properties"]["upload"]
    assert upload["default"] is None
    obj, null = upload["anyOf"]
    assert null == {"type": "null"}
    assert obj["type"] == "object" and set(obj["properties"]) == {"mime_type", "byte_size"}
    assert {"type": "string"} not in upload["anyOf"]


def test_the_advertised_file_schema_is_still_the_apps_sdk_shape():
    file_schema = _tools()["add_media"].parameters["properties"]["file"]
    assert file_schema["type"] == "object"
    assert set(file_schema["required"]) == {"download_url", "file_id"}


async def test_requires_the_media_scope(env):
    token = context._scopes.set(frozenset({"read", "write"}))
    try:
        with pytest.raises(Exception, match="media"):
            await _url()
    finally:
        context._scopes.reset(token)


# --- source validation -------------------------------------------------------


@pytest.mark.parametrize(
    "kwargs",
    [
        {"url": "https://x/a.png", "media_ids": ["m-a"]},
        {"url": "https://x/a.png", "upload": {}},
        {"upload": {}, "media_urls": [URL]},
    ],
)
async def test_exactly_one_source(env, kwargs):
    if "upload" in kwargs:
        kwargs = {**kwargs, "upload": server.UploadRequest(**kwargs["upload"])}
    result = await server.add_media(**kwargs)
    assert result["error"] == "invalid_arguments"
    for name in ("`file`", "`url`", "`upload`", "`media_ids`"):
        assert name in result["message"]
    assert env["registered"] == [] and env["minted"] == [] and env["appended"] == []


@pytest.mark.parametrize("kwargs", [{}, {"url": "   "}, {"media_ids": []}, {"workspace_id": WID}])
async def test_no_source_says_the_file_did_not_come_through(env, kwargs):
    # ChatGPT sends no source when the chat's file never reached the call
    # (a dead-end conversation): the answer is for the user.
    result = await server.add_media(**kwargs)
    assert result["error"] == "no_file_received"
    assert "did not come through" in result["nextStep"]
    assert "attach it again" in result["nextStep"]
    assert result["libraryUrl"].endswith("/media") or "media" in result["libraryUrl"]
    assert "mediaUrl" not in result
    assert env["registered"] == [] and env["minted"] == [] and env["appended"] == []


async def test_no_source_for_a_post_points_at_its_media_link(env):
    result = await server.add_media(attach_to_post_ids=["p1"])
    assert result["error"] == "no_file_received"
    assert "p1" in result["mediaUrl"]
    assert "libraryUrl" not in result


def test_no_file_received_is_an_expected_refusal():
    assert "no_file_received" in mcp_results._EXPECTED_CODES


async def test_two_sources_are_named_in_the_refusal(env):
    result = await server.add_media(file=_chatgpt_file(), url="https://x/a.png")
    assert "Got: file, url." in result["message"]


def test_invalid_arguments_is_an_expected_refusal():
    assert "invalid_arguments" in mcp_results._EXPECTED_CODES
    assert "media_not_found" in mcp_results._EXPECTED_CODES


# --- file and url: store, register, attach -------------------------------------


@pytest.mark.parametrize("call", STORING)
async def test_appends_to_every_listed_post(env, call):
    result = await call(attach_to_post_ids=["p1", "p2", "p1"])
    assert result["success"] is True and result["mediaId"] == "m1" and result["url"] == URL
    assert result["attached"] == ["p1", "p2"]
    assert result["notAttached"] == []
    assert env["appended"] == [("p1", (URL,)), ("p2", (URL,))]


@pytest.mark.parametrize("call", STORING)
async def test_a_target_fails_alone(env, call):
    result = await call(attach_to_post_ids=["p-live", "p1", "p-other"])
    assert result["attached"] == ["p1"]
    reasons = {n["postId"]: n["reason"] for n in result["notAttached"]}
    assert reasons == {"p-live": "post_already_published", "p-other": "post_not_found"}


@pytest.mark.parametrize("call", STORING)
async def test_no_posts_stores_only(env, call):
    result = await call()
    assert result["success"] is True and result["mediaId"] == "m1"
    assert "attached" not in result and env["appended"] == []


@pytest.mark.parametrize("call", STORING)
async def test_too_many_posts_is_refused_before_anything_is_stored(env, call):
    result = await call(attach_to_post_ids=[f"p{i}" for i in range(server._MAX_ATTACH_POSTS + 1)])
    assert result["error"] == "too_many_posts"
    assert env["registered"] == []


async def test_file_registers_its_declared_type_and_name(env):
    result = await _file()
    assert env["registered"][0]["mime_type"] == "image/png"
    assert result["fileName"] == "a.png"


# --- file: the ChatGPT host allowlist ----------------------------------------


@pytest.mark.parametrize(
    "download_url",
    [
        "chat_upload",
        "sediment://file_abc",
        "https://example.com/a.png",
        "https://evil.blob.core.windows.net/a.png",
        "http://files.oaiusercontent.com/a.png",
    ],
)
async def test_file_keeps_the_host_allowlist(env, monkeypatch, download_url):
    monkeypatch.setattr(server, "stream_url_to_storage", lambda *a, **k: pytest.fail("must not fetch"))
    result = await server.add_media(file=_chatgpt_file(download_url), attach_to_post_ids=["p1"])
    assert "did not send a fetchable file reference" in result["error"]
    assert result["recoverable"] is True
    assert result["mediaUrl"].endswith("focus=media")
    assert env["registered"] == []


async def test_file_from_openai_blob_storage_is_fetched(env):
    result = await server.add_media(
        file=_chatgpt_file("https://oaisdmntprdenmarkeast.blob.core.windows.net/f/a.png?sig=1")
    )
    assert result["success"] is True


async def test_file_store_failure_names_the_caps(env, monkeypatch):
    monkeypatch.setattr(server, "stream_url_to_storage", lambda *a, **k: server.UrlUploadFailure("too_large"))
    result = await _file()
    assert "10 MB for images, 1 GB for video and PDF" in result["error"]


async def test_file_over_the_video_cap_names_the_1_gb_limit(env, monkeypatch):
    cap = server.upload_size_cap_for_mime("video/mp4")
    monkeypatch.setattr(
        server,
        "stream_url_to_storage",
        lambda *a, **k: server.UrlUploadFailure("too_large", size=cap + 1, max_size=cap),
    )
    result = await _file()
    assert result["code"] == "too_large"
    assert "is 1 GB" in result["error"]
    assert env["registered"] == []


async def test_file_streams_with_a_deadline_and_records_the_sniffed_type(env, monkeypatch):
    seen: dict = {}

    def stream(wid, source_url, *, prefix, admit, deadline):
        seen.update(wid=wid, url=source_url, deadline=deadline)
        return firebase_storage.StoredMedia(URL, "video/mp4", 600 * 1024 * 1024)

    monkeypatch.setattr(server, "stream_url_to_storage", stream)
    result = await _file()
    assert result["success"] is True
    assert seen["url"].startswith("https://files.oaiusercontent.com/")
    assert seen["deadline"] is not None
    assert env["registered"][0]["size"] == 600 * 1024 * 1024
    assert env["registered"][0]["mime_type"] == "video/mp4"


async def test_a_transfer_the_call_gave_up_on_is_deleted_when_it_lands(env, monkeypatch):
    import asyncio
    import time

    deleted: list[str] = []
    monkeypatch.setattr(server, "_CHATGPT_FILE_SECONDS", -44.9)  # the outer wait: 0.1 s
    monkeypatch.setattr(server, "delete_stored_media", deleted.append)

    def slow_stream(*a, **k):
        time.sleep(0.3)
        return firebase_storage.StoredMedia(URL, "video/mp4", 5000)

    monkeypatch.setattr(server, "stream_url_to_storage", slow_stream)
    result = await _file(attach_to_post_ids=["p1"])
    assert result["code"] == "transfer_timeout"
    for _ in range(50):
        if deleted:
            break
        await asyncio.sleep(0.05)
    assert deleted == [URL]
    assert env["registered"] == [] and env["appended"] == []


async def test_file_too_slow_to_copy_routes_to_the_media_page(env, monkeypatch):
    monkeypatch.setattr(server, "stream_url_to_storage", lambda *a, **k: server.UrlUploadFailure("transfer_timeout"))
    result = await _file()
    assert result["code"] == "transfer_timeout"
    assert "Media page" in result["error"] and "nothing was stored" in result["error"]
    assert "transfer_timeout" in mcp_results._EXPECTED_CODES


# --- url: SSRF-safe fetch failures and the rate limit ---------------------------


async def test_url_is_rate_limited(env, monkeypatch):
    monkeypatch.setattr(server.url_fetch_limiter, "peek", lambda _uid: 120)
    monkeypatch.setattr(server.nextjs_client, "ingest_media", lambda w, u, *, actor_id, reuse_only: {"reuseMiss": True})
    result = await _url()
    assert "Too many URL uploads" in result["error"]
    assert "add_media(upload={})" in result["error"]
    # The exact wait, and that parallel calls before it are refused too (prd 2026-10-31).
    assert result["retryAfterSeconds"] == 120
    assert "parallel ones too" in result["hint"]


async def test_url_stored_in_the_last_day_is_reused_past_the_limit(env, monkeypatch):
    # Prd 2026-10-25: one OneDrive video re-attached every 30s, refused from the 21st time.
    monkeypatch.setattr(server.url_fetch_limiter, "peek", lambda _uid: 120)
    monkeypatch.setattr(server.url_fetch_limiter, "retry_after", lambda _uid: pytest.fail("a reuse is not a fetch"))
    calls = []

    def ingest(w, u, *, actor_id, reuse_only):
        calls.append(reuse_only)
        return {"url": URL, "mediaId": "m1", "type": "video", "reused": True}

    monkeypatch.setattr(server.nextjs_client, "ingest_media", ingest)
    result = await server.add_media(url="https://example.com/v.mp4", attach_to_post_ids=["p1"])
    assert calls == [True]
    assert result["reused"] is True and result["mediaId"] == "m1" and result["attached"] == ["p1"]


async def test_url_counts_only_a_fetch_that_stored_nothing(env, monkeypatch):
    # The slot is taken before every fetch and given back once a file is
    # stored (or reused): only failures stay counted (prd 2026-10-31).
    state = {"taken": 0, "released": 0}
    monkeypatch.setattr(server.url_fetch_limiter, "retry_after", lambda uid: state.__setitem__("taken", state["taken"] + 1) or 0.0)
    monkeypatch.setattr(server.url_fetch_limiter, "release", lambda uid: state.__setitem__("released", state["released"] + 1))
    for answer in (
        {"url": URL, "mediaId": "m1", "type": "image", "reused": True},
        {"url": URL, "mediaId": "m2", "type": "image"},
    ):
        monkeypatch.setattr(server.nextjs_client, "ingest_media", lambda w, u, *, actor_id, _a=answer: _a)
        await _url()
    assert state == {"taken": 2, "released": 2}
    monkeypatch.setattr(
        server.nextjs_client, "ingest_media",
        lambda w, u, *, actor_id: {"failure": {"code": "http_error", "status": 403}},
    )
    await _url()
    assert state == {"taken": 3, "released": 2}


# --- upload: a one-time address -------------------------------------------------


async def test_upload_returns_an_address_on_our_host(env):
    result = await server.add_media(upload=server.UploadRequest(), attach_to_post_ids=["p1", "p2", "p1"])
    assert result["uploadUrl"] == f"{server.AGENT_PUBLIC_URL}/uploads/T{1:042d}"
    assert "curl -sS -X PUT --data-binary @<local_path>" in result["instruction"]
    assert result["uploadUrl"] in result["instruction"]
    assert result["attachesTo"] == ["p1", "p2"]
    assert result["expiresInSeconds"] == tickets.UPLOAD_TICKET_TTL
    assert env["minted"] == [("test-user", WID, ["p1", "p2"])]
    assert "signedUrl" not in result and "gcsPath" not in result
    assert "storage.googleapis.com" not in str(result)


async def test_upload_says_to_send_several_large_files_a_few_at_a_time(env):
    # 17 videos PUT at once on 2026-11-27: 9 were cut at the 15-minute request
    # timeout with a 408 (#3537). Each address names both clocks and the batch.
    result = await server.add_media(upload=server.UploadRequest(mime_type="video/mp4"))
    assert "`severalFiles`" in result["instruction"]
    several = result["severalFiles"]
    assert "start within 10 minutes" in several and "finish within 15 minutes" in several
    assert "right before its own upload" in several and "one to three at a time" in several
    assert "408" in several and "add_media(upload=...) again" in several
    assert tickets.UPLOAD_REQUEST_TIMEOUT == 900


async def test_upload_accepts_a_plain_dict_through_the_tool(env):
    tool = _tools()["add_media"]
    args = tool.fn_metadata.arg_model.model_validate({"upload": {}})
    assert isinstance(args.upload, server.UploadRequest)


async def test_upload_large_video_also_uses_the_endpoint(env):
    result = await server.add_media(upload=server.UploadRequest(mime_type="video/mp4", byte_size=900 * 1024 * 1024))
    assert "/uploads/" in result["uploadUrl"]


async def test_upload_checks_a_declared_type_or_size(env):
    up = server.UploadRequest
    refused = await server.add_media(upload=up(mime_type="image/svg+xml"))
    assert refused["error"] == "unsupported_mime_type"
    assert "Unsupported mime_type" in refused["message"]
    image = await server.add_media(upload=up(mime_type="image/png", byte_size=11 * 1024 * 1024))
    assert image["error"] == "too_large"
    assert "11.0 MB, over the 10 MB" in image["message"] and "an image" in image["message"]
    assert (await server.add_media(upload=up(mime_type="video/mp4", byte_size=2 * 1024**3)))["error"] == "too_large"
    negative = await server.add_media(upload=up(byte_size=-1))
    assert negative["error"] == "invalid_arguments"
    assert "byte_size -1" in negative["message"]
    assert env["minted"] == []


async def test_upload_just_over_the_video_cap_names_both_sizes_and_the_way_on(env):
    """#3691: a 1,082,839,363-byte episode was refused as "max 1 GB", with no code."""
    refused = await server.add_media(
        upload=server.UploadRequest(mime_type="video/mp4", byte_size=1_082_839_363)
    )
    assert refused["error"] == "too_large"
    assert refused["byteSize"] == 1_082_839_363 and refused["maxBytes"] == 1024**3
    message = refused["message"]
    assert "1,032.7 MB, over the 1,024 MB (1 GB) limit for a video or PDF" in message
    assert "export or compress" in message and "call add_media again" in message
    assert "same limit" in message
    assert env["minted"] == []

    outcome = mcp_results._reported_error({"structuredContent": refused})
    assert outcome is not None and outcome.code == "too_large" and outcome.expected


@pytest.mark.parametrize("mime_type", ["application/x-subrip", "text/vtt", "Text/VTT; charset=utf-8"])
async def test_upload_of_a_caption_file_names_where_captions_go(env, mime_type):
    """#3026: an AI sent a video's `.srt`, read a list of media types, and published without captions."""
    refused = await server.add_media(upload=server.UploadRequest(mime_type=mime_type))
    assert refused["error"] == "unsupported_mime_type"
    assert "update_post" in refused["message"]
    assert 'platform_options={"captions": [{"language"' in refused["message"]
    assert "once it is published" in refused["message"]


async def test_a_link_to_a_caption_file_names_where_captions_go(env, monkeypatch):
    monkeypatch.setattr(
        server.nextjs_client, "ingest_media", lambda w, u, *, actor_id: {"failure": {"code": "unsupported_type"}}
    )
    captions = await server.add_media(url="https://files.example.com/video.es.srt?sig=1")
    assert captions["code"] == "unsupported_type"
    assert captions["error"] == server._CAPTIONS_HINT
    other = await server.add_media(url="https://files.example.com/logo.svg")
    assert other["code"] == "unsupported_type"
    assert "update_post" not in other["error"]


def test_a_caption_file_is_known_by_its_type_or_its_name():
    assert server._is_subtitle_file("application/x-subrip", None)
    assert server._is_subtitle_file("", "captions.VTT")
    assert not server._is_subtitle_file("video/mp4", "clip.mp4")
    assert not server._is_subtitle_file(None, None)
    refusal = server._with_captions_hint({"error": "x", "code": "unsupported_type"}, "", "es.srt")
    assert refusal["error"] == server._CAPTIONS_HINT
    # Only the type refusal: a caption file that was too large keeps its own message.
    assert server._with_captions_hint({"error": "x", "code": "too_large"}, "", "es.srt")["error"] == "x"


async def test_upload_reads_a_zero_byte_size_as_unknown(env):
    # Two refusals on 2026-10-18: an agent's placeholder 0, not a real size.
    result = await server.add_media(upload=server.UploadRequest(mime_type="image/png", byte_size=0))
    assert "/uploads/" in result["uploadUrl"]


async def test_upload_blocked_hint_names_our_host_and_the_fallback(env, monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")
    result = await server.add_media(upload=server.UploadRequest())
    hint = result["ifUploadBlocked"]
    assert "api.antwork.io" in hint and "storage.googleapis.com" not in hint
    assert "Settings > Capabilities" in hint and "`mediaUrl`" in hint
    assert result["libraryUrl"] == "https://antwork.io/workspace/ws-1/media"


async def test_upload_answer_says_a_web_page_cannot_send_it(env):
    # The agent service answers a browser's preflight for the upload address 400.
    instruction = (await server.add_media(upload=server.UploadRequest()))["instruction"]
    assert "A web page cannot send it" in instruction
    assert "save it to disk and PUT it with curl" in instruction
    assert "add_media(urls=[...])" in instruction and "`mediaUrl`" in instruction


async def test_upload_on_chatgpt_points_at_the_file_argument(env):
    # A ChatGPT sandbox cannot reach the upload address; `file` is the way in.
    context.set_client_name("openai-mcp")
    try:
        note = (await server.add_media(upload=server.UploadRequest()))["chatgpt"]
    finally:
        context.set_client_name(None)
    assert "add_media(file=...)" in note and "add_media(url=...)" in note
    context.set_client_name("claude-ai")
    try:
        assert "chatgpt" not in await server.add_media(upload=server.UploadRequest())
    finally:
        context.set_client_name(None)


async def test_upload_on_claude_ai_names_the_exact_setting(env):
    # A claude.ai user who asked for an upload address could never publish media.
    context.set_client_name("claude-ai")
    try:
        result = await server.add_media(upload=server.UploadRequest())
    finally:
        context.set_client_name(None)
    note = result["claudeAi"]
    assert "Allowed websites > Manage > add api.antwork.io" in note and "`mediaUrl`" in note
    assert "Allowed websites" in result["ifUploadBlocked"]
    context.set_client_name("claude-code")
    try:
        assert "claudeAi" not in await server.add_media(upload=server.UploadRequest())
    finally:
        context.set_client_name(None)


async def test_upload_on_claude_code_names_the_cloud_environment_setting(env):
    # A Claude Code cloud session or routine sets reachable domains in its
    # environment's network access, not in claude.ai's chat settings.
    context.set_client_name("claude-code")
    try:
        hint = (await server.add_media(upload=server.UploadRequest()))["ifUploadBlocked"]
    finally:
        context.set_client_name(None)
    assert "Claude Code cloud session or routine" in hint
    assert "Network access: Limited > Allowed domains > add api.antwork.io" in hint
    assert "told of the block" in hint and "`mediaUrl`" in hint
    other = (await server.add_media(upload=server.UploadRequest()))["ifUploadBlocked"]
    assert "Allowed domains" not in other and "told of the block" in other


def test_claude_ai_draft_that_needs_media_says_how_to_add_it():
    context.set_client_name("claude-ai")
    try:
        single = server._with_claude_ai_media_note({"postId": "p1", "mediaRequired": True})
        batch = server._with_claude_ai_media_note({"posts": [{"postId": "p1"}, {"postId": "p2", "mediaRequired": True}]})
        text_only = server._with_claude_ai_media_note({"postId": "p3"})
    finally:
        context.set_client_name(None)
    assert "Use the internet while making files" in single["claudeAiMedia"]
    assert "claudeAiMedia" in batch and "claudeAiMedia" not in text_only
    context.set_client_name("openai-mcp")
    try:
        assert "claudeAiMedia" not in server._with_claude_ai_media_note({"mediaRequired": True})
    finally:
        context.set_client_name(None)


async def test_upload_mint_failure_points_at_the_composer(env, monkeypatch):
    def broken(*_a, **_k):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(server.nextjs_client, "mint_upload_ticket", broken)
    result = await server.add_media(upload=server.UploadRequest())
    assert "`mediaUrl`" in result["error"] and "uploadUrl" not in result


async def test_upload_mint_timeout_is_retried_once(env, monkeypatch):
    calls = []

    def slow_then_fine(*_a, **_k):
        calls.append(1)
        if len(calls) == 1:
            raise server.nextjs_client.InternalServerError("Timed out after 10s (ReadTimeout)", 504)
        return {"ticketId": "tkt-2"}

    monkeypatch.setattr(server.nextjs_client, "mint_upload_ticket", slow_then_fine)
    result = await server.add_media(upload=server.UploadRequest())
    assert len(calls) == 2
    assert result["uploadUrl"].endswith("/uploads/tkt-2")


async def test_upload_mint_timing_out_twice_is_a_retryable_refusal(env, monkeypatch, caplog):
    def always_slow(*_a, **_k):
        raise server.nextjs_client.InternalServerError("Timed out after 10s (ReadTimeout)", 504)

    monkeypatch.setattr(server.nextjs_client, "mint_upload_ticket", always_slow)
    result = await server.add_media(upload=server.UploadRequest())
    assert result["error"] == "temporarily_unavailable" and result["retryable"] is True
    assert "uploadUrl" not in result
    # Logged without exc_info, so the logging bridge files no $exception.
    assert not any(r.exc_info for r in caplog.records if "upload ticket" in r.getMessage())


# --- library items: append, workspace-checked ---------------------------------


async def test_library_ids_append_to_several_posts(env):
    result = await server.add_media(media_ids=["m-a", "m-b", "m-a"], attach_to_post_ids=["p1", "p2"])
    assert result["success"] is True
    assert result["mediaUrls"] == [URL, URL2]
    assert result["attached"] == ["p1", "p2"]
    assert env["appended"] == [("p1", (URL, URL2)), ("p2", (URL, URL2))]
    assert env["registered"] == []


async def test_library_urls_are_checked_against_the_workspace(env):
    foreign = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-2%2Fmedia%2Fz.png?alt=media"
    result = await server.add_media(
        media_urls=[URL, URL2, foreign, "https://example.com/x.png"], attach_to_post_ids=["p1"]
    )
    # URL is a library doc; URL2 is in this workspace's storage; the rest are not ours.
    assert result["mediaUrls"] == [URL, URL2]
    assert result["notFound"] == [foreign, "https://example.com/x.png"]
    assert env["appended"] == [("p1", (URL, URL2))]


async def test_library_ids_from_another_workspace_are_not_found(env):
    result = await server.add_media(media_ids=["m-other", "nope"], attach_to_post_ids=["p1"])
    assert result["error"] == "media_not_found"
    assert result["notFound"] == ["m-other", "nope"]
    assert env["appended"] == []


async def test_library_items_need_a_post(env):
    result = await server.add_media(media_ids=["m-a"])
    assert result["error"] == "invalid_arguments"
    assert "attach_to_post_ids" in result["message"]


async def test_library_items_skip_published_posts(env):
    result = await server.add_media(media_ids=["m-a"], attach_to_post_ids=["p-live", "p1"])
    assert result["attached"] == ["p1"]
    assert result["notAttached"][0]["reason"] == "post_already_published"


# --- the description -----------------------------------------------------------


def test_description_is_short_and_names_every_source():
    desc = _tools()["add_media"].description
    for source in ("`file`", "`url`", "`upload`", "`media_ids`", "`media_urls`", "`attach_to_post_ids`"):
        assert source in desc
    assert "attach_media" in desc
    for gone in REMOVED:
        assert gone not in desc
    assert len(desc) < 2600


def test_attach_media_is_documented_as_setting_the_exact_list():
    desc = _tools()["attach_media"].description
    assert desc.startswith("Set the exact media list on a post: reorder, remove or clear.")
    assert "add_media" in desc


def test_no_tool_text_names_a_removed_tool():
    texts = [server.mcp.instructions or ""] + [t.description or "" for t in _tools().values()]
    for text in texts:
        for gone in REMOVED:
            assert gone not in text, gone


# --- the owner's media storage (`checkMediaStorage` in Next.js) ----------------

STORAGE_REFUSAL = {
    "error": "storage_limit_reached",
    "message": "A plan limit, not an error: tell the user `userMessage` as written, with its link, and do not retry.",
    "userMessage": "Your Free plan includes 1 GB of media storage across your workspaces, and this file would go past it.",
    "upgradeUrl": "https://antwork.io/billing?ref=mcp_storage",
    "usedBytes": 1073741824,
    "limitBytes": 1073741824,
}


def _refuse(*_a, **_k):
    raise server.nextjs_client.InternalRefusal(STORAGE_REFUSAL)


def _assert_storage_refusal(result):
    assert result["error"] == "storage_limit_reached"
    assert result["userMessage"] == STORAGE_REFUSAL["userMessage"]
    assert result["upgradeUrl"] == STORAGE_REFUSAL["upgradeUrl"]
    assert result["libraryUrl"].endswith("/media")


async def test_file_is_checked_with_its_size_before_it_is_stored_and_recorded_with_it(env, monkeypatch):
    checked: list[int] = []
    monkeypatch.setattr(
        server.nextjs_client, "check_media_storage", lambda w, *, actor_id, size: checked.append(size)
    )
    result = await _file()
    assert result["success"] is True
    assert checked == [2048]
    assert env["registered"][0]["size"] == 2048


async def test_file_past_the_storage_limit_is_refused_and_not_stored(env, monkeypatch):
    monkeypatch.setattr(server.nextjs_client, "check_media_storage", _refuse)
    result = await _file(attach_to_post_ids=["p1"])
    _assert_storage_refusal(result)
    assert env["registered"] == [] and env["appended"] == []


async def test_file_refused_at_register_is_removed_from_storage(env, monkeypatch):
    deleted: list[str] = []
    monkeypatch.setattr(server.nextjs_client, "register_media", _refuse)
    monkeypatch.setattr(server, "delete_stored_media", deleted.append)
    result = await _file(attach_to_post_ids=["p1"])
    _assert_storage_refusal(result)
    assert deleted == [URL]
    assert env["appended"] == []


async def test_url_past_the_storage_limit_relays_the_plan(env, monkeypatch):
    monkeypatch.setattr(server.nextjs_client, "ingest_media", _refuse)
    result = await _url(attach_to_post_ids=["p1"])
    _assert_storage_refusal(result)
    assert env["appended"] == []


async def test_upload_address_is_withheld_when_storage_is_full(env, monkeypatch):
    sizes: list = []

    def mint(wid, *, actor_id, post_ids, size=None):
        sizes.append(size)
        _refuse()

    monkeypatch.setattr(server.nextjs_client, "mint_upload_ticket", mint)
    result = await server.add_media(upload=server.UploadRequest(mime_type="video/mp4", byte_size=5000))
    _assert_storage_refusal(result)
    assert "uploadUrl" not in result
    # The model's declared size goes to the check.
    assert sizes == [5000]


def test_storage_refusals_are_expected_outcomes():
    from app.analytics import mcp_results

    assert "storage_limit_reached" in mcp_results._EXPECTED_CODES
