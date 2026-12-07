"""Storage on the local emulator under `npm run dev:emu`.

`STORAGE_EMULATOR_HOST` (set by `scripts/lib/emulators.js`) moves every bucket
call, and every download URL this service builds, onto the emulator, with no
credentials: a fresh clone has none, and nothing on the emulators may reach a
real bucket.
"""

from unittest.mock import MagicMock

from app.storage import firebase_storage as fs

GOOGLE = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fw%2Fmedia%2Fx.png?alt=media"
LOCAL = "http://127.0.0.1:9199/v0/b/b/o/workspaces%2Fw%2Fmedia%2Fx.png?alt=media"


def test_google_urls_without_the_emulator(monkeypatch):
    monkeypatch.delenv("STORAGE_EMULATOR_HOST", raising=False)
    assert fs.download_url("b", "workspaces/w/media/x.png") == GOOGLE
    assert fs.download_url("b", "workspaces/w/media/x.png", "t") == GOOGLE + "&token=t"
    assert fs.is_download_url(GOOGLE)
    assert not fs.is_download_url(LOCAL)
    assert not fs.is_download_url("https://firebasestorage.googleapis.com:8443/v0/b/b/o/x")
    assert not fs.is_download_url("http://firebasestorage.googleapis.com/v0/b/b/o/x")


def test_emulator_urls_under_dev_emu(monkeypatch):
    monkeypatch.setenv("STORAGE_EMULATOR_HOST", "http://127.0.0.1:9199")
    assert fs.download_url("b", "workspaces/w/media/x.png") == LOCAL
    assert fs.is_download_url(LOCAL)
    assert fs.is_download_url(GOOGLE)
    assert not fs.is_download_url("http://127.0.0.1:9198/v0/b/b/o/x")


def test_bucket_goes_to_the_emulator_without_credentials(monkeypatch):
    monkeypatch.setenv("STORAGE_EMULATOR_HOST", "http://127.0.0.1:9199")
    monkeypatch.setattr(fs, "_emulator_client", None)
    monkeypatch.setattr(fs.storage, "bucket", MagicMock(side_effect=AssertionError("firebase_admin bucket")))
    bucket = fs._bucket("antwork-test-bucket")
    assert bucket.name == "antwork-test-bucket"
    assert type(bucket.client._credentials).__name__ == "AnonymousCredentials"


def test_bucket_uses_firebase_admin_otherwise(monkeypatch):
    monkeypatch.delenv("STORAGE_EMULATOR_HOST", raising=False)
    sentinel = object()
    monkeypatch.setattr(fs.storage, "bucket", lambda name=None: sentinel)
    assert fs._bucket("b") is sentinel


def test_no_token_patch_on_the_emulator(monkeypatch):
    monkeypatch.setenv("STORAGE_EMULATOR_HOST", "http://127.0.0.1:9199")
    blob = MagicMock()
    assert fs._attach_download_token(blob) is None
    blob.patch.assert_not_called()
