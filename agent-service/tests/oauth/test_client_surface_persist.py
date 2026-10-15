"""`last_client_surface` is written once per pod per client, and only when known."""

import asyncio

import app.main as main


def setup_function() -> None:
    main._CLIENT_SURFACE_WRITTEN.clear()


def _run(monkeypatch, client_id: str, name: str | None) -> list[tuple[str, str]]:
    calls: list[tuple[str, str]] = []
    monkeypatch.setattr(main, "set_client_surface", lambda c, s: calls.append((c, s)))
    asyncio.run(main._remember_client_surface(client_id, name))
    return calls


def test_writes_the_app_once_per_client(monkeypatch) -> None:
    assert _run(monkeypatch, "c1", "claude-code") == [("c1", "claude_code")]
    assert _run(monkeypatch, "c1", "claude-code") == []


def test_rewrites_when_the_app_changes(monkeypatch) -> None:
    _run(monkeypatch, "c1", "claude-ai")
    assert _run(monkeypatch, "c1", "claude-code") == [("c1", "claude_code")]


def test_skips_unknown_and_unrecognised_names(monkeypatch) -> None:
    assert _run(monkeypatch, "c1", None) == []
    assert _run(monkeypatch, "c1", "THALA") == []
