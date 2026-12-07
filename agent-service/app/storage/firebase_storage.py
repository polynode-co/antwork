"""Firebase Storage operations for image upload."""

from __future__ import annotations

import json
import logging
import math
import os
import re
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, unquote, urlparse

import httpx
from firebase_admin import storage

from app.config import FIREBASE_STORAGE_BUCKET
from app.storage.safe_fetch import BlockedUrl, ResponseTooLarge, safe_get, safe_stream

# Upload ceilings, from the generated mirror of the web app's
# `platform-rules.json` (`uploadLimits`). One definition for the web's media
# page and routes and this module; edit the canonical JSON and run `npm run platform-rules`.
_UPLOAD_LIMITS: dict[str, int] = json.loads(
    (Path(__file__).resolve().parents[1] / "mcp" / "platform_rules.json").read_text()
)["uploadLimits"]

logger = logging.getLogger(__name__)

_FIREBASE_STORAGE_HOST = "firebasestorage.googleapis.com"


def _emulator_origin() -> str | None:
    """The Storage emulator's origin under `npm run dev:emu`, else None.

    `STORAGE_EMULATOR_HOST` comes from `scripts/lib/emulators.js`
    (`http://127.0.0.1:9199`); google-cloud-storage reads the same variable.
    """
    host = os.environ.get("STORAGE_EMULATOR_HOST", "").strip().rstrip("/")
    if not host:
        return None
    return host if "://" in host else f"http://{host}"


_emulator_client = None


def _bucket(name: str | None = None):
    """A bucket on the Storage this process uses.

    On the emulator, a client with anonymous credentials: the emulator checks
    none, and a fresh clone has no Application Default Credentials for
    `firebase_admin.storage` to load. Nothing then reaches a real bucket.
    """
    global _emulator_client
    if _emulator_origin() is None:
        return storage.bucket(name)
    if _emulator_client is None:
        from google.auth.credentials import AnonymousCredentials
        from google.cloud import storage as gcs

        _emulator_client = gcs.Client(
            project=os.environ.get("GOOGLE_CLOUD_PROJECT") or "demo-project",
            credentials=AnonymousCredentials(),
        )
    return _emulator_client.bucket(name or FIREBASE_STORAGE_BUCKET)


def download_url(bucket_name: str, storage_path: str, token: str | None = None) -> str:
    """The Firebase download URL of one object, on the emulator under `dev:emu`."""
    origin = _emulator_origin() or f"https://{_FIREBASE_STORAGE_HOST}"
    base = f"{origin}/v0/b/{bucket_name}/o/{quote(storage_path, safe='')}?alt=media"
    return f"{base}&token={token}" if token else base


def is_download_url(url: str) -> bool:
    """Whether `url` is a Firebase download URL of the Storage this process uses."""
    try:
        parsed = urlparse(url or "")
    except ValueError:
        # error-reporting: log-only — an unparseable string is simply not one.
        return False
    if parsed.scheme == "https" and (parsed.hostname or "").lower() == _FIREBASE_STORAGE_HOST and not parsed.port:
        return True
    origin = _emulator_origin()
    return origin is not None and f"{parsed.scheme}://{parsed.netloc}" == origin


def _attach_download_token(blob) -> str | None:
    """Mint a Firebase Storage download token and persist it on blob metadata.

    The Firebase JS SDK does this automatically on every upload — the token
    becomes the `?token=…` query param that lets unauthenticated clients
    fetch the file. The Python Admin SDK does NOT do this, so URLs returned
    from agent-service uploads would be unreadable to anyone without
    credentials: the model, the user clicking the link, a platform publisher.

    Returns the minted token, or None if the metadata write failed (e.g. SA
    lacks storage.objects.update). Callers should handle the None case by
    returning a non-tokenized URL — `ensure_firebase_token` will fix it on
    read via a signed URL.

    None on the Storage emulator, which refuses the metadata patch: there
    `storage.rules` already serves `workspaces/**` without a token.
    """
    if _emulator_origin() is not None:
        return None
    try:
        token = str(uuid.uuid4())
        blob.metadata = {"firebaseStorageDownloadTokens": token}
        blob.patch()
        return token
    except Exception:
        # error-reporting: log-only — the read-time fallback in
        # `ensure_firebase_token` mints the token on demand, so this recovers.
        #
        # `exc_info=True` was removed rather than kept: the bridge in
        # `analytics/errors.py` is installed at level=ERROR, so `logging`
        # discards a WARNING before `emit` ever runs. Carrying a traceback here
        # reported nothing and read as though it did.
        logger.warning("Failed to attach download token to blob; relying on read-time fallback")
        return None


# Don't pull a video over this to measure it; its length stays unknown.
_VIDEO_DOWNLOAD_CAP = 60 * 1024 * 1024


def probe_video_duration_seconds(url: str) -> float | None:
    """Video length in seconds, read with ffprobe. None when it can't be read.

    Recorded on the media doc at upload so the publish guards can enforce the
    platform's duration cap without downloading anything. Until this existed,
    length was measured only inside the web app's publishers — after the post
    was written, scheduled, dispatched and the bytes pulled down — so an
    over-long clip came back as a failed post minutes later, addressed to
    nobody. One prd user hit that on a 4:23 video against YouTube Shorts' 3:00.

    Returns None for every uncertainty: no ffprobe, a blob we cannot read, a
    container it does not understand, a non-finite result. Callers must treat
    None as "do not block" — refusing a valid video because we could not
    measure it is worse than the late rejection this replaces.
    """
    if not url or not is_download_url(url):
        return None

    m = re.search(r"/o/([^?]+)", url)
    if not m:
        return None
    storage_path = unquote(m.group(1))
    bucket_match = re.search(r"/b/([^/]+)/o/", url)
    bucket_name = bucket_match.group(1) if bucket_match else FIREBASE_STORAGE_BUCKET

    import shutil
    import subprocess
    import tempfile

    if not shutil.which("ffprobe"):
        # ffprobe ships with ffmpeg, which the Dockerfile installs. Missing it
        # means local dev without ffmpeg; the length simply stays unknown.
        logger.info("probe_video_duration: ffprobe not on PATH; length unknown for %s", storage_path)
        return None

    try:
        bucket = _bucket(bucket_name)
        blob = bucket.blob(storage_path)
        blob.reload()
        if blob.size and blob.size > _VIDEO_DOWNLOAD_CAP:
            logger.info(
                "probe_video_duration: skipping %s (size %d > %d cap)",
                storage_path, blob.size, _VIDEO_DOWNLOAD_CAP,
            )
            return None
        raw = blob.download_as_bytes()
    except Exception as exc:
        # error-reporting: log-only — an unmeasured video is a supported state,
        # not a defect. The publisher still checks length from the bytes.
        logger.warning("probe_video_duration: could not read %s: %s", storage_path, exc)
        return None

    tmp_path: str | None = None
    try:
        # A temp file rather than stdin: an MP4 with its moov atom at the end
        # (the common phone-export shape) cannot be parsed without seeking
        # back.
        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
            tmp.write(raw)
            tmp_path = tmp.name

        result = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                tmp_path,
            ],
            capture_output=True,
            timeout=30,
        )
        if result.returncode != 0:
            logger.info(
                "probe_video_duration: ffprobe rc=%d for %s — length unknown",
                result.returncode, storage_path,
            )
            return None

        seconds = float(result.stdout.decode("utf-8", "replace").strip())
        # "N/A" parses as a ValueError; inf and 0 are ffprobe's way of saying it
        # does not know either.
        if not math.isfinite(seconds) or seconds <= 0:
            return None
        return seconds
    except (ValueError, subprocess.TimeoutExpired, OSError) as exc:
        # error-reporting: log-only — same contract as above.
        logger.warning("probe_video_duration: ffprobe failed for %s: %s", storage_path, exc)
        return None
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                # error-reporting: log-only — best-effort cleanup of our own
                # temp file. Cloud Run's filesystem is per-instance and
                # ephemeral, so a leaked temp file dies with the container.
                pass


def ensure_firebase_token(url: str) -> str:
    """Return a fetch-ready URL for a Firebase Storage object.

    Used at MCP-server response time so a media URL in a tool result opens
    for whoever follows it, with no credentials of their own.

    Strategy: prefer v4 signed URLs because they work regardless of bucket
    config (Uniform Bucket-Level Access, no public ACL, no Firebase rule
    coverage). Fall back to the `firebaseStorageDownloadTokens` metadata
    path only if signing isn't available (no SA signing creds in this env).

    Idempotent: URLs that already carry `?token=…` and non-Firebase URLs
    are returned unchanged. `storage.googleapis.com` URLs are also left
    alone — they're either already-signed or expected-public.
    """
    if not url or "firebasestorage.googleapis.com" not in url:
        return url
    if "token=" in url:
        return url

    m = re.search(r"/o/([^?]+)", url)
    if not m:
        return url
    storage_path = unquote(m.group(1))

    # Extract bucket from the URL itself — some legacy uploads may live in a
    # different bucket than FIREBASE_STORAGE_BUCKET.
    bucket_match = re.search(r"/b/([^/]+)/o/", url)
    bucket_name = bucket_match.group(1) if bucket_match else FIREBASE_STORAGE_BUCKET

    try:
        bucket = _bucket(bucket_name)
        blob = bucket.blob(storage_path)
    except Exception:
        logger.exception("ensure_firebase_token: bucket/blob lookup failed for %s", url)
        return url

    # Path 1: v4 signed URL. Works regardless of bucket rules / UBLA / ACLs.
    # Requires the SA to be able to sign blobs — typically Cloud Run + ADC +
    # `roles/iam.serviceAccountTokenCreator` on the SA, or a JSON key file.
    # Local gcloud user creds CANNOT sign (no private key); that path silently
    # falls through to the metadata token below (debug log, no traceback —
    # this is expected, not an error).
    try:
        from datetime import timedelta
        return blob.generate_signed_url(
            version="v4",
            expiration=timedelta(hours=24),
            method="GET",
        )
    except AttributeError:
        # error-reporting: log-only — raised by google-cloud-storage when creds
        # lack a private key (user creds via `gcloud auth application-default
        # login`). Expected on local dev; path 2 below is the fallback.
        logger.debug("ensure_firebase_token: SA can't sign; trying metadata token for %s", storage_path)
    except Exception:
        # error-reporting: log-only — path 2 below is the fallback for exactly
        # this, and it is the normal outcome wherever the SA cannot sign.
        # `exc_info` dropped: WARNING never reaches the PostHog bridge.
        logger.warning("ensure_firebase_token: signing failed for %s; trying metadata token", url)

    # Path 2: read or mint a `firebaseStorageDownloadTokens` metadata entry.
    # Requires storage.objects.{get,update} on the SA.
    try:
        blob.reload()
        existing = (blob.metadata or {}).get("firebaseStorageDownloadTokens")
        if existing:
            token = existing.split(",")[0]
        else:
            token = str(uuid.uuid4())
            blob.metadata = {**(blob.metadata or {}), "firebaseStorageDownloadTokens": token}
            blob.patch()
        sep = "&" if "?" in url else "?"
        return f"{url}{sep}token={token}"
    except Exception:
        # error-reporting: log-only — the original URL still resolves for any
        # object a caller can already read; this only skips the token suffix.
        # `exc_info` dropped: WARNING never reaches the PostHog bridge.
        logger.warning("ensure_firebase_token: token fallback failed for %s — returning original URL", url)
        return url


# A link is fetched whole into memory (`safe_get` buffers the body) before it
# is stored, on a service with 1 GiB of RAM, so this path stays well under the
# store's own 1 GB video cap. Bigger files go through the upload endpoint
# (`add_media(upload=...)`, streamed) or the web app's Media page; the
# `too_large` refusal says so.
_UPLOAD_MAX_BYTES = _UPLOAD_LIMITS["urlFetchBytes"]


def sniff_media_type(data: bytes) -> str | None:
    """MIME type of a supported image, video or PDF, read from its magic bytes.

    Returns None for anything else, SVG included: an SVG can carry script, and
    nothing we publish to accepts one.
    """
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:5] == b"%PDF-":
        return "application/pdf"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "video/webm"
    if data[4:8] == b"ftyp":
        brand = data[8:12]
        if brand in (b"avif", b"avis"):
            return "image/avif"
        if brand in (b"heic", b"heix", b"hevc", b"heim", b"heis", b"mif1", b"msf1"):
            return None  # HEIC/HEIF: not something any platform takes
        if brand == b"qt  ":
            return "video/quicktime"
        return "video/mp4"
    return None


_IMAGE_MAX_BYTES = _UPLOAD_LIMITS["imageBytes"]


@dataclass(frozen=True)
class UrlUploadFailure:
    """Why a URL could not become a stored media file.

    `code` is stable and machine-readable; `status` is the remote's HTTP
    status when that is the reason. Every one of these is the caller's link
    (or the remote host), never a line of ours, so they are log lines only.
    """

    code: str
    status: int | None = None
    size: int | None = None
    max_size: int | None = None
    # `private_link` / `folder_link`: whose drive (google_drive, google_docs, dropbox, onedrive).
    provider: str | None = None
    # `private_link` for a Google Drive folder link (not a file): the folder is not public.
    folder: bool = False
    # Google Drive `private_link`: why Drive withheld it (`driveWithheldReason` in
    # share-links.ts): restricted, not_found or quota_exceeded; None when unsaid.
    reason: str | None = None


def _url_host_only(url: str) -> str:
    """The hostname of `url`, for logs. The path and query can be a signed
    URL's credential, so they are never logged."""
    try:
        return (urlparse(url).hostname or "").lower() or "<no host>"
    except ValueError:
        # error-reporting: log-only — an unparseable URL has no host to log.
        return "<unparseable>"


def _looks_like_html(data: bytes) -> bool:
    head = data[:512].lstrip().lower()
    return head.startswith((b"<!doctype html", b"<html", b"<head", b"<body")) or b"<html" in head


# Enough of a file to sniff it: the magic numbers need 12 bytes, and telling a
# web page from an unknown type looks at the first 512.
SNIFF_HEAD_BYTES = 512

# Below this a recognised media file is a truncated one: no image, video or
# PDF we can publish fits in fewer bytes.
MIN_MEDIA_BYTES = 100


def classify_media_head(head: bytes) -> str | UrlUploadFailure:
    """The MIME type a file's first bytes say it is, or why it is refused."""
    content_type = sniff_media_type(head)
    if content_type is None:
        return UrlUploadFailure("not_a_file" if _looks_like_html(head) else "unsupported_type")
    return content_type


def classify_media_bytes(
    data: bytes,
    *,
    max_video_pdf_bytes: int,
) -> str | UrlUploadFailure:
    """The sniffed MIME type of *data*, or why it cannot be stored.

    The bytes decide what this is, never a caller's Content-Type or file name.
    Taken on the remote's word, JSON and HTML could be stored in the public media bucket as "images".

    Images are held to the image cap; video and PDF to *max_video_pdf_bytes*,
    which is the ceiling of whichever path carried the bytes (a link fetch, or
    one direct request).
    """
    # Order matters: no bytes at all is `empty_file`; anything else is typed
    # first, so a short non-media file is `unsupported_type` / `not_a_file`
    # and only a recognised media header below the minimum is truncated.
    if not data:
        return UrlUploadFailure("empty_file", size=0)
    content_type = classify_media_head(data)
    if isinstance(content_type, UrlUploadFailure):
        return content_type

    is_pdf = content_type == "application/pdf"
    is_video = content_type.startswith("video/")
    max_size = max_video_pdf_bytes if (is_pdf or is_video) else _IMAGE_MAX_BYTES
    if len(data) < MIN_MEDIA_BYTES:
        return UrlUploadFailure("empty_file", size=len(data))
    if len(data) > max_size:
        return UrlUploadFailure("too_large", size=len(data), max_size=max_size)
    return content_type


@dataclass(frozen=True)
class StoredMedia:
    """A file now in the workspace's media folder."""

    url: str
    content_type: str
    size: int


def store_bytes(
    workspace_id: str,
    data: bytes,
    *,
    prefix: str = "upload",
    max_video_pdf_bytes: int = _UPLOAD_MAX_BYTES,
) -> StoredMedia | UrlUploadFailure:
    """Sniff, check and store *data* under the workspace's media folder.

    Returns the stored object's download URL and sniffed type, or a
    `UrlUploadFailure` naming why not. For a caller already holding the whole
    file (a link fetch, `fetch_and_upload_from_url`); the upload endpoint
    streams instead, through `StreamingMediaUpload`.

    A storage failure is ours, so it is reported (`logger.exception`) and
    comes back as `storage_failed`; every other refusal is the caller's file.
    """
    checked = classify_media_bytes(data, max_video_pdf_bytes=max_video_pdf_bytes)
    if isinstance(checked, UrlUploadFailure):
        return checked
    content_type = checked

    # From the sniffed type, never a name: a `.svg` or `.html` path on a PNG
    # would otherwise name the stored object after the caller's claim. The
    # random suffix keeps two uploads in the same millisecond apart.
    ext = _MIME_TO_EXT.get(content_type, "bin")
    file_name = f"{prefix}-{int(time.time() * 1000)}-{uuid.uuid4().hex[:8]}.{ext}"
    storage_path = f"workspaces/{workspace_id}/media/{file_name}"

    try:
        bucket = _bucket(FIREBASE_STORAGE_BUCKET)
        blob = bucket.blob(storage_path)
        blob.upload_from_string(data, content_type=content_type)
    except Exception:
        logger.exception("store_bytes: upload to %s failed", storage_path)
        return UrlUploadFailure("storage_failed")
    token = _attach_download_token(blob)

    logger.info("store_bytes: stored %d bytes (%s) at %s", len(data), content_type, storage_path)
    return StoredMedia(download_url(bucket.name, storage_path, token), content_type, len(data))


def delete_stored_media(url: str) -> None:
    """Remove a workspace media object this service stored, by its download URL.

    For a file stored and then refused by the library (the media storage
    limit met by a concurrent upload). Best-effort: a URL that is not a
    workspace media object, or a delete that fails, is logged and left.
    """
    match = re.search(r"/o/([^?]+)", url or "")
    path = unquote(match.group(1)) if match else ""
    if not path.startswith("workspaces/") or "/media/" not in path:
        logger.warning("delete_stored_media: not a workspace media object")
        return
    try:
        _bucket(FIREBASE_STORAGE_BUCKET).blob(path).delete()
    except Exception as exc:
        # error-reporting: log-only — an orphaned object costs storage, not the
        # user; the refusal the caller returns is what matters.
        logger.warning("delete_stored_media: %s not deleted (%s)", path, type(exc).__name__)


def fetch_and_upload_from_url(
    workspace_id: str,
    source_url: str,
    *,
    prefix: str = "logo",
    admit: Callable[[int], bool] | None = None,
) -> str | UrlUploadFailure:
    """Download a media file from *source_url* and upload it to Firebase Storage.

    Supports images, PDFs, and videos. Returns the public download URL, or a
    `UrlUploadFailure` naming why not, so a caller can tell the user (or the
    model) what to do about it instead of a generic "failed".

    *admit*, when given, is asked with the downloaded size before anything is
    stored; `False` answers `storage_limit_reached` (the media storage limit,
    whose refusal the caller holds) and stores nothing.
    """
    host = _url_host_only(source_url)
    try:
        with httpx.Client(timeout=60) as client:
            resp = safe_get(client, source_url, max_bytes=_UPLOAD_MAX_BYTES)
        if resp.status_code != 200:
            # error-reporting: log-only — a user-supplied URL that answers
            # non-200 is their link, not a line of our code.
            logger.warning("upload_from_url: %s -> %d", host, resp.status_code)
            return UrlUploadFailure("remote_http_error", status=resp.status_code)

        if admit is not None and not admit(len(resp.content)):
            # error-reporting: log-only — the owner's plan, answered with a code.
            logger.info("upload_from_url: %s refused (storage_limit_reached)", host)
            return UrlUploadFailure("storage_limit_reached", size=len(resp.content))

        # Size limits: the URL-fetch cap for PDFs/videos, the image cap for images.
        stored = store_bytes(workspace_id, resp.content, prefix=prefix)
        if isinstance(stored, UrlUploadFailure):
            if stored.code != "storage_failed":
                logger.warning("upload_from_url: %s refused (%s)", host, stored.code)
            return stored

        logger.info("Uploaded media from %s to Storage", host)
        return stored.url
    except ResponseTooLarge:
        # error-reporting: log-only — the caller's file is over the cap.
        logger.warning("upload_from_url: %s exceeds %d bytes", host, _UPLOAD_MAX_BYTES)
        return UrlUploadFailure("too_large", max_size=_UPLOAD_MAX_BYTES)
    except BlockedUrl as exc:
        # error-reporting: log-only — a refused URL is the caller's input
        # (often a deliberate probe), and each one filing an `$exception`
        # would hand the repair loop a PR to write per attempt.
        logger.warning("upload_from_url: refused %s: %s", host, exc)
        return UrlUploadFailure("blocked_url")
    except httpx.TimeoutException as exc:
        # error-reporting: log-only — a slow third-party host.
        logger.warning("upload_from_url: fetch timed out for %s: %s", host, type(exc).__name__)
        return UrlUploadFailure("fetch_timeout")
    except httpx.HTTPError as exc:
        # error-reporting: log-only — fetch of an arbitrary third-party URL.
        logger.warning("upload_from_url: fetch failed for %s: %s", host, type(exc).__name__)
        return UrlUploadFailure("fetch_failed")
    except Exception:
        logger.exception("Failed to upload file from %s", host)
        return UrlUploadFailure("storage_failed")


def upload_from_url(
    workspace_id: str,
    source_url: str,
    *,
    prefix: str = "logo",
) -> str | None:
    """`fetch_and_upload_from_url` for callers that only need the URL or None."""
    result = fetch_and_upload_from_url(workspace_id, source_url, prefix=prefix)
    return result if isinstance(result, str) else None


def _declared_length(resp: httpx.Response) -> int | None:
    """The response's Content-Length, or None when absent or not a number.

    Only ever a hint: the running total is what holds a stream to its cap.
    """
    raw = resp.headers.get("content-length")
    try:
        return int(raw) if raw is not None else None
    except ValueError:
        # error-reporting: log-only — a malformed header is the host's; the
        # running total still enforces the cap.
        return None


def _abort_quietly(upload: StreamingMediaUpload | None) -> None:
    if upload is not None:
        upload.abort()


def stream_url_to_storage(
    workspace_id: str,
    source_url: str,
    *,
    prefix: str = "upload",
    admit: Callable[[int], bool] | None = None,
    deadline: float | None = None,
) -> StoredMedia | UrlUploadFailure:
    """Stream the file at *source_url* straight into the workspace media folder.

    For `add_media(file=...)`, whose ChatGPT attachment can be a video or PDF
    up to `videoPdfBytes`: unlike `fetch_and_upload_from_url`, the body is
    never held whole. The first bytes decide the type (`classify_media_head`),
    the per-type cap (`upload_size_cap_for_mime`) applies to the declared
    length and then to the running total, and the bytes go to a GCS resumable
    upload `STREAM_CHUNK_BYTES` at a time, as `PUT /uploads/{token}` does.

    *admit* is asked with the declared length before storage opens (when the
    host sends one) and with the real size before the object is finalized;
    `False` answers `storage_limit_reached`. *deadline* is a
    `time.monotonic()` value: past it the transfer stops with
    `transfer_timeout`. Every refusal or failure after storage opened cancels
    the upload, so nothing partial is left in the bucket.
    """
    host = _url_host_only(source_url)
    upload: StreamingMediaUpload | None = None

    def late() -> bool:
        return deadline is not None and time.monotonic() > deadline

    try:
        with httpx.Client(timeout=30) as client, safe_stream(client, source_url) as resp:
            if resp.status_code != 200:
                # error-reporting: log-only — the host's answer, not our code.
                logger.warning("stream_url_to_storage: %s -> %d", host, resp.status_code)
                return UrlUploadFailure("remote_http_error", status=resp.status_code)
            declared = _declared_length(resp)
            chunks = resp.iter_bytes()
            head = bytearray()
            ended = False
            while len(head) < SNIFF_HEAD_BYTES:
                try:
                    head += next(chunks)
                except StopIteration:
                    # error-reporting: log-only — the end of the body, not a failure.
                    ended = True
                    break
            if not head:
                return UrlUploadFailure("empty_file", size=0)
            content_type = classify_media_head(bytes(head))
            if isinstance(content_type, UrlUploadFailure):
                logger.warning("stream_url_to_storage: %s refused (%s)", host, content_type.code)
                return content_type
            if ended and len(head) < MIN_MEDIA_BYTES:
                return UrlUploadFailure("empty_file", size=len(head))
            cap = upload_size_cap_for_mime(content_type) or _MAX_BYTES_IMAGE
            if (declared is not None and declared > cap) or len(head) > cap:
                logger.info("stream_url_to_storage: %s declared %s bytes over %d", host, declared, cap)
                return UrlUploadFailure("too_large", size=declared or len(head), max_size=cap)
            if admit is not None and declared is not None and not admit(declared):
                # error-reporting: log-only — the owner's plan, answered with a code.
                return UrlUploadFailure("storage_limit_reached", size=declared)

            upload = StreamingMediaUpload(workspace_id, content_type, prefix=prefix)
            pending = bytearray(head)
            total = len(head)
            for chunk in () if ended else chunks:
                total += len(chunk)
                if total > cap:
                    _abort_quietly(upload)
                    logger.info("stream_url_to_storage: %s passed the %d-byte cap", host, cap)
                    return UrlUploadFailure("too_large", max_size=cap)
                if late():
                    _abort_quietly(upload)
                    logger.warning("stream_url_to_storage: %s too slow, stopped at %d bytes", host, total)
                    return UrlUploadFailure("transfer_timeout", size=declared)
                pending += chunk
                if len(pending) >= STREAM_CHUNK_BYTES:
                    upload.write(bytes(pending))
                    pending.clear()
            if total < MIN_MEDIA_BYTES:
                _abort_quietly(upload)
                return UrlUploadFailure("empty_file", size=total)
            if admit is not None and total != declared and not admit(total):
                _abort_quietly(upload)
                return UrlUploadFailure("storage_limit_reached", size=total)
            if pending:
                upload.write(bytes(pending))
            url = upload.finish()
        logger.info("stream_url_to_storage: stored %d bytes (%s) from %s", total, content_type, host)
        return StoredMedia(url, content_type, total)
    except BlockedUrl as exc:
        # error-reporting: log-only — a refused redirect hop is the host's.
        logger.warning("stream_url_to_storage: refused %s: %s", host, exc)
        _abort_quietly(upload)
        return UrlUploadFailure("blocked_url")
    except httpx.TimeoutException as exc:
        # error-reporting: log-only — a slow third-party host; the partial upload is cancelled.
        logger.warning("stream_url_to_storage: fetch timed out for %s: %s", host, type(exc).__name__)
        _abort_quietly(upload)
        return UrlUploadFailure("fetch_timeout")
    except httpx.HTTPError as exc:
        # error-reporting: log-only — the host dropped the download; the partial upload is cancelled.
        logger.warning("stream_url_to_storage: fetch failed for %s: %s", host, type(exc).__name__)
        _abort_quietly(upload)
        return UrlUploadFailure("fetch_failed")
    except Exception:
        logger.exception("stream_url_to_storage: storing the file from %s failed", host)
        _abort_quietly(upload)
        return UrlUploadFailure("storage_failed")


# ---------------------------------------------------------------------------
# Upload caps and the streaming writer behind `PUT /uploads/{ticket}`
# (`app/uploads/router.py`). The caps mirror the supported-types list in the
# `add_media` docstring and the web's (`src/lib/media/upload-limits.ts`).
# ---------------------------------------------------------------------------

_ALLOWED_UPLOAD_MIMES_IMAGE = frozenset(
    {"image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"}
)
_ALLOWED_UPLOAD_MIMES_VIDEO = frozenset({"video/mp4", "video/quicktime", "video/webm"})
_ALLOWED_UPLOAD_MIMES_DOC = frozenset({"application/pdf"})

_MAX_BYTES_IMAGE = _UPLOAD_LIMITS["imageBytes"]
# The same number as MAX_VIDEO_PDF_UPLOAD_BYTES in
# src/lib/media/upload-limits.ts, which carries the reasoning. Both read
# `uploadLimits` from the platform rules.
_MAX_BYTES_VIDEO_PDF = _UPLOAD_LIMITS["videoPdfBytes"]

_MIME_TO_EXT = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/webm": "webm",
    "application/pdf": "pdf",
}


def upload_size_cap_for_mime(mime_type: str) -> int | None:
    """Return the byte cap for *mime_type*, or None if the type isn't allowed.

    Exposed (no underscore) so the MCP tools can call it directly to return
    structured size-limit errors without re-deriving the cap.
    """
    if mime_type in _ALLOWED_UPLOAD_MIMES_IMAGE:
        return _MAX_BYTES_IMAGE
    if mime_type in _ALLOWED_UPLOAD_MIMES_VIDEO or mime_type in _ALLOWED_UPLOAD_MIMES_DOC:
        return _MAX_BYTES_VIDEO_PDF
    return None


# GCS resumable uploads take chunks in multiples of 256 KiB. 8 MiB keeps a
# request's memory to about one chunk however large the file is.
STREAM_CHUNK_BYTES = 8 * 1024 * 1024


class StreamingMediaUpload:
    """One file written to the workspace media folder as it arrives.

    For `PUT /uploads/{token}`, which must never hold a 1 GB video in memory:
    the bytes go to a GCS resumable upload session `STREAM_CHUNK_BYTES` at a
    time. Synchronous (the storage client is); the endpoint runs each call in a
    worker thread.

    `finish()` finalizes the object and returns its download URL. `abort()`
    cancels the session and deletes anything that was written, for a stream
    that went over its cap or a client that went away. Until `finish()`, a
    resumable session has created no object, so an abandoned upload leaves
    nothing in the bucket for anyone to find.
    """

    def __init__(self, workspace_id: str, content_type: str, *, prefix: str = "upload"):
        ext = _MIME_TO_EXT.get(content_type, "bin")
        self.content_type = content_type
        self.storage_path = (
            f"workspaces/{workspace_id}/media/"
            f"{prefix}-{int(time.time() * 1000)}-{uuid.uuid4().hex[:8]}.{ext}"
        )
        self._bucket = _bucket(FIREBASE_STORAGE_BUCKET)
        self._blob = self._bucket.blob(self.storage_path)
        self._writer = self._blob.open(
            "wb",
            chunk_size=STREAM_CHUNK_BYTES,
            content_type=content_type,
            ignore_flush=True,
        )
        self.size = 0

    def write(self, data: bytes) -> None:
        self._writer.write(data)
        self.size += len(data)

    def finish(self) -> str:
        self._writer.close()
        token = _attach_download_token(self._blob)
        logger.info(
            "StreamingMediaUpload: stored %d bytes (%s) at %s",
            self.size, self.content_type, self.storage_path,
        )
        return download_url(self._bucket.name, self.storage_path, token)

    def abort(self) -> None:
        try:
            self._writer.terminate()
        except Exception:
            # error-reporting: log-only — an unfinished resumable session
            # creates no object and expires on its own after a week.
            logger.warning("StreamingMediaUpload: could not cancel the session for %s", self.storage_path)
        try:
            self._blob.delete()
        except Exception:
            # error-reporting: log-only — the usual outcome: no object was
            # ever finalized, so there is nothing to delete (404).
            logger.info("StreamingMediaUpload: nothing to delete at %s", self.storage_path)
