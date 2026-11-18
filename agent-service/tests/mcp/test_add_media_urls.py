"""`add_media(urls=[...])`: a carousel's links in one call (2026-11-09).

Agents attached slides one `add_media(url=...)` call at a time (several calls per
conversation). These pin that the links are fetched in order as single calls
would be, attached as one ordered set only when every link stored a file, and
that a host refusing 401/403 is not asked again for its other links.
"""

from __future__ import annotations

import pytest

from app.analytics import mcp_results
from app.mcp import context, server
from app.storage.firebase_storage import UrlUploadFailure

WID = "ws-1"


def _stored(n: int) -> dict:
    return {
        "success": True,
        "url": f"https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2F{n}.png",
        "mediaId": f"m{n}",
        "type": "image",
    }


@pytest.fixture
def env(monkeypatch):
    scopes = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    user = context._user_id.set("u-urls")
    server.url_fetch_limiter._hits.clear()
    calls: dict[str, list] = {"fetched": [], "reuse": [], "attached": []}
    answers: dict[str, dict] = {}

    async def wid(_w):
        return WID

    async def via_next(wid, url, post_ids, *, reuse_only=False):
        if reuse_only:
            calls["reuse"].append(url)
            return None
        calls["fetched"].append(url)
        return dict(answers[url])

    async def attach(wid, url, post_ids, *, updated_by):
        calls["attached"].append((list(url) if isinstance(url, list) else [url], list(post_ids)))
        return {"attached": list(post_ids), "notAttached": [], "publishBlockers": {}}

    async def stamp(result, _wid):
        return result

    monkeypatch.setattr(server, "_resolve_wid", wid)
    monkeypatch.setattr(server, "_add_from_url_via_next", via_next)
    monkeypatch.setattr(server, "_attach_to_posts", attach)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    try:
        yield calls, answers
    finally:
        server.url_fetch_limiter._hits.clear()
        context._user_id.reset(user)
        context._scopes.reset(scopes)


def _refused(status: int, host: str = "cdn.example.com") -> dict:
    return server._url_upload_failure_response(UrlUploadFailure("remote_http_error", status=status), host=host)


async def test_all_stored_attaches_the_set_in_order(env):
    calls, answers = env
    links = [f"https://a.example.com/{i}.png" for i in range(3)]
    for i, link in enumerate(links):
        answers[link] = _stored(i)
    out = await server.add_media(urls=links, attach_to_post_ids=["p1"])
    assert out["success"] is True
    assert calls["fetched"] == links
    assert out["mediaIds"] == ["m0", "m1", "m2"]
    assert [r["sourceUrl"] for r in out["results"]] == links
    assert calls["attached"] == [([_stored(i)["url"] for i in range(3)], ["p1"])]
    assert out["attached"] == ["p1"]


async def test_stored_links_do_not_spend_the_url_limit(env):
    _calls, answers = env
    links = [f"https://a.example.com/{i}.png" for i in range(10)]
    for i, link in enumerate(links):
        answers[link] = _stored(i)
    for _ in range(5):
        assert (await server.add_media(urls=links))["success"] is True
    assert not server.url_fetch_limiter._hits.get("u-urls")


async def test_one_failure_attaches_nothing_and_keeps_the_others(env):
    calls, answers = env
    links = ["https://a.example.com/0.png", "https://b.example.com/x", "https://a.example.com/2.png"]
    answers[links[0]] = _stored(0)
    answers[links[1]] = server._url_upload_failure_response(UrlUploadFailure("not_a_file"))
    answers[links[2]] = _stored(2)
    out = await server.add_media(urls=links, attach_to_post_ids=["p1"])
    assert calls["fetched"] == links
    assert calls["attached"] == []
    assert out["code"] == "not_a_file"
    assert out["failedCount"] == 1
    assert out["storedMediaIds"] == ["m0", "m2"]
    assert out["attached"] == []
    assert out["notAttached"][0]["reason"] == "incomplete_media_set"
    # Scores like the same link's refusal alone.
    assert mcp_results.ToolOutcome(ok=False, code=out["code"], message=out["error"]).expected


async def test_a_host_that_refused_is_not_asked_again(env):
    calls, answers = env
    links = [f"https://cdn.example.com/{i}.png" for i in range(4)] + ["https://other.example.com/x.png"]
    answers[links[0]] = _refused(403)
    answers[links[-1]] = _stored(9)
    out = await server.add_media(urls=links, attach_to_post_ids=["p1"])
    assert calls["fetched"] == [links[0], links[-1]]
    assert calls["reuse"] == links[1:4]
    skipped = out["results"][1:4]
    assert all(r["skipped"] and r["code"] == "remote_http_error" and r["httpStatus"] == 403 for r in skipped)
    assert "cdn.example.com" in out["nextStep"]
    assert out["failedCount"] == 4
    # One blocking host costs one slot, not four.
    assert len(server.url_fetch_limiter._hits["u-urls"]) == 1


async def test_cap_dedupe_and_exclusive_source(env):
    calls, answers = env
    too_many = [f"https://a.example.com/{i}.png" for i in range(11)]
    assert (await server.add_media(urls=too_many))["error"] == "invalid_arguments"
    assert (await server.add_media(url="https://a.example.com/0.png", urls=too_many[:2]))["error"] == "invalid_arguments"
    answers[too_many[0]] = _stored(0)
    out = await server.add_media(urls=[too_many[0], too_many[0], " "])
    assert calls["fetched"] == [too_many[0]]
    assert out["mediaIds"] == ["m0"]


def test_host_refusal_next_step_points_to_file_and_upload():
    for status in (401, 403):
        out = _refused(status, host="canva.com")
        assert out["code"] == "remote_http_error"
        assert out["httpStatus"] == status
        assert "canva.com" in out["nextStep"]
        assert "add_media(file=...)" in out["nextStep"]
        assert "add_media(upload={})" in out["nextStep"]
    assert "nextStep" not in _refused(404)


# --- a public Google Drive folder link (2026-11-18) ---

FOLDER = "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr?usp=sharing"


def _folder(n: int, total: int | None = None) -> dict:
    links = [f"https://drive.google.com/file/d/f{i}xxxxxxxxxx/view" for i in range(n)]
    return {"_folder": {"links": links, "names": [f"slide {i}" for i in range(n)], "total": total or n}}


async def test_public_folder_adds_its_files_in_order_and_attaches_them(env):
    calls, answers = env
    answers[FOLDER] = _folder(3)
    for i in range(3):
        answers[f"https://drive.google.com/file/d/f{i}xxxxxxxxxx/view"] = _stored(i)
    out = await server.add_media(url=FOLDER, attach_to_post_ids=["p1"])
    assert out["success"] is True
    assert out["mediaIds"] == ["m0", "m1", "m2"]
    assert out["folder"] == {"filesInFolder": 3, "filesTaken": 3, "names": ["slide 0", "slide 1", "slide 2"]}
    assert "folderNote" not in out
    assert calls["attached"] == [([_stored(i)["url"] for i in range(3)], ["p1"])]
    # The listing stored nothing, so it does not hold a URL-limit slot.
    assert server.url_fetch_limiter.peek("u-urls") == 0


async def test_a_bigger_folder_says_how_many_were_left(env):
    calls, answers = env
    answers[FOLDER] = _folder(2, total=14)
    for i in range(2):
        answers[f"https://drive.google.com/file/d/f{i}xxxxxxxxxx/view"] = _stored(i)
    out = await server.add_media(url=FOLDER)
    assert out["folder"]["filesInFolder"] == 14
    assert "first 2 by name" in out["folderNote"]


async def test_a_folder_inside_urls_is_refused_alone(env):
    calls, answers = env
    answers[FOLDER] = _folder(2)
    answers["https://a.example.com/0.png"] = _stored(0)
    out = await server.add_media(urls=[FOLDER, "https://a.example.com/0.png"])
    assert out["code"] == "folder_link"
    assert "goes alone in `url`" in out["error"]


def test_folder_refusals_say_folder():
    private = server._url_upload_failure_response(UrlUploadFailure("private_link", provider="google_drive", folder=True))
    assert "did not hand over the folder" in private["error"]
    empty = server._url_upload_failure_response(UrlUploadFailure("empty_folder", provider="google_drive", folder=True))
    assert empty["code"] == "empty_folder"
    assert "empty_folder" in mcp_results._EXPECTED_CODES
