"""`PUT /uploads/{token}`: one file, streamed to storage and attached to posts.

The one-call upload for a client that holds a file in a shell or a code-
execution sandbox. `add_media(upload=...)` mints the ticket; the client runs

    curl -sS -X PUT --data-binary @<file> '<uploadUrl>'

and this route stores the bytes, registers the media item and appends it to
every post the ticket names. The JSON it answers with is the whole result, so
the sandbox's curl prints the outcome and the model needs no second call.

Before this existed the same job took three Antwork calls and a PUT to
storage.googleapis.com, which Claude's sandbox blocks until the user allows
all of Google Cloud Storage.

Auth is the ticket alone (`app/uploads/tickets.py`), an opaque id looked up in
Firestore: the client holding the file is not the MCP client and has no bearer. `MCPRoutingMiddleware` only
intercepts `/mcp`, so nothing upstream asks for one here.

The body is streamed, never buffered whole: the first bytes decide the type
(`classify_media_head`), the per-type cap applies to the running total, and the
bytes go to a GCS resumable upload in `STREAM_CHUNK_BYTES` pieces. A stream
that goes over its cap, or a client that disconnects, cancels the session and
leaves nothing in the bucket. Requests over 32 MiB need HTTP/2 end to end,
because Cloud Run caps HTTP/1 request bodies at 32 MiB.

Two clocks bound one upload: the address must be used within
`UPLOAD_TICKET_TTL` (10 minutes, checked when the PUT arrives), and the PUT
must finish within `UPLOAD_REQUEST_TIMEOUT` (Cloud Run's 15 minutes). A PUT
past the second is cut by the platform with a bare 408, so nothing below
answers it. Many large PUTs at once share the client's connection and meet it
together (#3537), so `add_media(upload=...)` tells the
client to ask for each address right before its upload and send one to three
at a time.

The owner's media storage (`checkMediaStorage` in Next.js, through the
internal `storage-check` route) is asked before the storage upload opens, with
the declared length, and again with the bytes actually received before the
upload is finalized, so a file over the plan's storage never lands in the
bucket. A refusal is `402 storage_limit_reached` with the `userMessage` and
`upgradeUrl` a model relays. The check fails open, as Next.js's does.

Error tiers: every refusal (bad, used or expired ticket, too big, wrong type,
storage full) is the caller's input and a log line; a storage or Firestore
failure is ours and goes through `logger.exception`.
"""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.requests import ClientDisconnect

from app.mcp import nextjs_client
from app.mcp.rate_limit import upload_limiter
from app.storage.firebase_storage import (
    MIN_MEDIA_BYTES,
    SNIFF_HEAD_BYTES,
    STREAM_CHUNK_BYTES,
    StreamingMediaUpload,
    UrlUploadFailure,
    classify_media_head,
    delete_stored_media,
    upload_size_cap_for_mime,
)
from app.uploads.tickets import (
    UPLOAD_TICKET_TTL,
    ExpiredTicket,
    InvalidTicket,
    UploadTicket,
    UsedTicket,
    consume_upload_ticket,
    get_upload_ticket,
)

logger = logging.getLogger(__name__)

router = APIRouter()

# The ceiling for any one request, whatever its type. Defaults to the store's
# own video/PDF cap; the per-type cap (`upload_size_cap_for_mime`) applies
# under it, so an image still stops at 10 MB.
UPLOAD_ENDPOINT_MAX_BYTES = int(
    os.environ.get("UPLOAD_ENDPOINT_MAX_BYTES") or upload_size_cap_for_mime("video/mp4") or 0
)

# Below this a recognised media file is a truncated upload.
_MIN_BYTES = MIN_MEDIA_BYTES

_NEW_URL = "Call `add_media` with `upload` for a new address."


def _mb(n: int) -> str:
    if n >= 1024 * 1024 * 1024:
        return f"{round(n / (1024 * 1024 * 1024))} GB"
    return f"{round(n / (1024 * 1024))} MB"


def _refuse(status: int, code: str, message: str, **extra: Any) -> JSONResponse:
    headers = extra.pop("headers", None)
    return JSONResponse(
        {"success": False, "error": code, "message": message, **extra},
        status_code=status,
        headers=headers,
    )


def _type_refusal(failure: UrlUploadFailure) -> JSONResponse:
    if failure.code == "not_a_file":
        message = "That is a web page, not a file. Send the image, video or PDF itself."
    else:
        message = (
            "That file is not a supported type. Supported: PNG, JPEG, GIF, WebP, "
            "AVIF, MP4, MOV, WebM and PDF (not SVG or HEIC)."
        )
    return _refuse(415, failure.code, message)


def _too_large(size: int | None, cap: int) -> JSONResponse:
    got = f" ({_mb(size)})" if size else ""
    return _refuse(
        413,
        "too_large",
        f"The file is too large{got}. The limit for this type is {_mb(cap)}: images "
        f"up to {_mb(upload_size_cap_for_mime('image/png') or 0)}, video and PDF up "
        f"to {_mb(upload_size_cap_for_mime('video/mp4') or 0)}. A smaller export, or "
        "the Media page of the antwork.io web app, are the other routes.",
        maxBytes=cap,
    )


STORAGE_LIMIT_CODE = "storage_limit_reached"


def _storage_limit_response(payload: dict[str, Any]) -> JSONResponse:
    """The owner's media storage is full: the plan's words, for the model to relay."""
    return _refuse(
        402,
        STORAGE_LIMIT_CODE,
        str(payload.get("message") or "The media storage included in this plan is full."),
        **{k: payload[k] for k in ("userMessage", "upgradeUrl", "usedBytes", "limitBytes") if k in payload},
    )


async def _storage_refusal(ticket: UploadTicket, size: int) -> JSONResponse | None:
    """`402 storage_limit_reached` when *size* more bytes would overfill the owner's storage."""
    try:
        await asyncio.to_thread(
            nextjs_client.check_media_storage, ticket.wid, actor_id=ticket.uid, size=size
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — the storage limit is the owner's plan,
        # answered with a code; any other refusal of the check fails open.
        if refusal.payload.get("error") == STORAGE_LIMIT_CODE:
            logger.info("[uploads] storage limit reached workspace=%s size=%d", ticket.wid, size)
            return _storage_limit_response(refusal.payload)
        logger.warning("[uploads] storage check refused (%s); not blocking", refusal.payload.get("error"))
    except Exception as exc:
        # error-reporting: log-only — fails open like `checkMediaStorage`; the
        # route reports its own failures, and one upload through is cheaper
        # than refusing a payer's.
        logger.warning("[uploads] storage check failed (%s); not blocking", type(exc).__name__)
    return None


def _declared_length(request: Request) -> int | None:
    raw = request.headers.get("content-length")
    try:
        return int(raw) if raw is not None else None
    except ValueError:
        # error-reporting: log-only — a malformed header is the client's; the
        # running total below still enforces the cap.
        return None


@router.api_route("/uploads/{token}", methods=["PUT", "POST"])
async def upload_file(token: str, request: Request) -> JSONResponse:
    """Store the request body as one media file and attach it to the ticket's posts.

    POST is accepted as well as PUT: `curl --data-binary` without `-X PUT`
    sends a POST, and refusing it would only cost the model a retry.
    """
    try:
        ticket = await asyncio.to_thread(get_upload_ticket, token)
    except UsedTicket:
        # error-reporting: log-only — the single-use rule working.
        logger.info("[uploads] ticket already used")
        return _refuse(410, "ticket_used", f"This upload address was already used. {_NEW_URL}")
    except ExpiredTicket:
        # error-reporting: log-only — an old address is the caller's, and the
        # refusal tells it to ask for a new one.
        logger.info("[uploads] expired ticket")
        return _refuse(410, "ticket_expired", f"This upload address has expired. {_NEW_URL}")
    except InvalidTicket:
        # error-reporting: log-only — a guessed or mangled address is caller
        # input (often a probe), never a line of ours.
        logger.warning("[uploads] invalid ticket")
        return _refuse(
            401,
            "invalid_ticket",
            f"This is not a valid upload address. Use the exact `uploadUrl` from `add_media`. {_NEW_URL}",
        )
    except Exception:
        logger.exception("[uploads] could not read the upload ticket")
        return _refuse(503, "ticket_check_failed", "The upload could not be checked. Try again.")

    wait = upload_limiter.retry_after(ticket.uid)
    if wait:
        logger.warning("[uploads] rate limited user=%s", ticket.uid)
        seconds = max(1, round(wait))
        return _refuse(
            429,
            "rate_limited",
            f"Too many failed uploads in a short time. Try again in {max(1, round(wait / 60))} minute(s).",
            retryAfterSeconds=seconds,
            nextStep=(
                f"Wait {seconds} seconds, then PUT the same file to this same address; it is "
                "still unused. Files already uploaded stay attached, so do not redo them."
            ),
            headers={"Retry-After": str(seconds)},
        )

    declared = _declared_length(request)
    if declared is not None and declared > UPLOAD_ENDPOINT_MAX_BYTES:
        logger.info("[uploads] declared %d bytes, over %d", declared, UPLOAD_ENDPOINT_MAX_BYTES)
        return _too_large(declared, UPLOAD_ENDPOINT_MAX_BYTES)

    response = await _stream_and_store(ticket, request, declared)
    if response.status_code == 200:
        # A stored file gives its slot back, as a URL fetch that stored one
        # does: a carousel's or story set's uploads never meet the limit, only
        # a run of refused or broken ones does.
        upload_limiter.release(ticket.uid)
    return response


async def _stream_and_store(
    ticket: UploadTicket, request: Request, declared: int | None
) -> JSONResponse:
    chunks = request.stream().__aiter__()
    head = bytearray()
    ended = False
    try:
        while len(head) < SNIFF_HEAD_BYTES:
            try:
                head += await chunks.__anext__()
            except StopAsyncIteration:
                # error-reporting: log-only — the end of the body, not a failure.
                ended = True
                break
    except ClientDisconnect:
        # error-reporting: log-only — the client hung up; nothing was stored.
        logger.info("[uploads] client went away before sending a file")
        return _refuse(400, "client_disconnected", "The upload was interrupted.")

    # Nothing at all is the one case decided before the type: an empty
    # `--data-binary @` path. Anything else is sniffed first, so a 6-byte text
    # file hears "not a supported type" rather than "truncated", and only a
    # real media header that stops short is called truncated.
    if ended and not head:
        return _refuse(400, "empty_file", "The request carried no file. Check the path after `@`.")
    content_type = classify_media_head(bytes(head))
    if isinstance(content_type, UrlUploadFailure):
        logger.info("[uploads] refused type (%s)", content_type.code)
        return _type_refusal(content_type)
    if ended and len(head) < _MIN_BYTES:
        return _refuse(400, "empty_file", "The request carried a truncated file.", size=len(head))

    cap = min(upload_size_cap_for_mime(content_type) or 0, UPLOAD_ENDPOINT_MAX_BYTES)
    if (declared is not None and declared > cap) or len(head) > cap:
        return _too_large(declared or len(head), cap)

    # Before a byte reaches storage: the declared length, or (unknown) whether
    # the library is full already.
    refused = await _storage_refusal(ticket, declared or 0)
    if refused:
        return refused

    try:
        upload = await asyncio.to_thread(StreamingMediaUpload, ticket.wid, content_type)
    except Exception:
        logger.exception("[uploads] could not open a storage upload")
        return _refuse(500, "storage_failed", "The file could not be stored. Try again.")

    pending = bytearray(head)
    total = len(head)
    try:
        while not ended:
            try:
                chunk = await chunks.__anext__()
            except StopAsyncIteration:
                # error-reporting: log-only — the end of the body, not a failure.
                break
            total += len(chunk)
            if total > cap:
                await asyncio.to_thread(upload.abort)
                logger.info("[uploads] stream passed the %d-byte cap for %s", cap, content_type)
                return _too_large(None, cap)
            pending += chunk
            if len(pending) >= STREAM_CHUNK_BYTES:
                await asyncio.to_thread(upload.write, bytes(pending))
                pending.clear()
        if total < _MIN_BYTES:
            await asyncio.to_thread(upload.abort)
            return _refuse(400, "empty_file", "The request carried a truncated file.")
        if total != declared:
            # The length was not declared (or not what arrived): ask with the
            # real size before anything is finalized.
            refused = await _storage_refusal(ticket, total)
            if refused:
                await asyncio.to_thread(upload.abort)
                return refused
        if pending:
            await asyncio.to_thread(upload.write, bytes(pending))
            pending.clear()
    except ClientDisconnect:
        # error-reporting: log-only — the client hung up mid-file; the partial
        # upload is cancelled and the address stays usable.
        await asyncio.to_thread(upload.abort)
        logger.info("[uploads] client went away after %d bytes", total)
        return _refuse(
            400,
            "client_disconnected",
            f"The upload was interrupted. Retry the same command within {UPLOAD_TICKET_TTL // 60} "
            f"minutes of asking for this address. After that: {_NEW_URL}",
        )
    except Exception:
        await asyncio.to_thread(upload.abort)
        logger.exception("[uploads] writing to storage failed")
        return _refuse(500, "storage_failed", "The file could not be stored. Try again.")

    # Spent only now, after the bytes arrived whole: an interrupted or
    # over-cap upload leaves the address usable. Two PUTs racing with the
    # same address both get here; the transaction lets one spend it.
    try:
        fresh = await asyncio.to_thread(consume_upload_ticket, ticket.id)
    except InvalidTicket:
        # error-reporting: log-only — the ticket document went away mid-upload
        # (its TTL ran); the caller asks for a new address.
        await asyncio.to_thread(upload.abort)
        logger.info("[uploads] ticket vanished before it was spent")
        return _refuse(410, "ticket_expired", f"This upload address has expired. {_NEW_URL}")
    except Exception:
        await asyncio.to_thread(upload.abort)
        logger.exception("[uploads] could not record the upload ticket")
        return _refuse(503, "ticket_check_failed", "The upload could not be checked. Try again.")
    if not fresh:
        await asyncio.to_thread(upload.abort)
        logger.info("[uploads] ticket already used")
        return _refuse(410, "ticket_used", f"This upload address was already used. {_NEW_URL}")

    try:
        url = await asyncio.to_thread(upload.finish)
    except Exception:
        await asyncio.to_thread(upload.abort)
        logger.exception("[uploads] finalizing the storage upload failed")
        return _refuse(500, "storage_failed", "The file could not be stored. Try again.")

    return await _register_and_attach(ticket, url, content_type, total)


async def _register_and_attach(
    ticket: UploadTicket, url: str, content_type: str, size: int
) -> JSONResponse:
    # Late import: `app.mcp.server` builds the whole tool registry, and the
    # helpers below are the ones every MCP upload path answers with.
    from app.mcp.server import _attach_to_posts, _measure_video_duration, details_result

    details = getattr(ticket, "details", None)

    duration_seconds = await _measure_video_duration(url, content_type)
    try:
        # The library record is the app's (`registerMedia`), as for every
        # other way a file enters the library; this endpoint moved the bytes.
        registered = await asyncio.to_thread(
            lambda: nextjs_client.register_media(
                ticket.wid,
                actor_id=ticket.uid,
                url=url,
                mime_type=content_type,
                duration_seconds=duration_seconds,
                size=size,
                **({"details": details} if details else {}),
            )
        )
        media_id, media_type = registered["mediaId"], registered["type"]
    except nextjs_client.InternalRefusal as refusal:
        if refusal.payload.get("error") != STORAGE_LIMIT_CODE:
            logger.exception("[uploads] registering the media item was refused")
            return _refuse(500, "register_failed", "The file was stored but could not be added to the library. Try again.")
        # error-reporting: log-only — the storage limit, met by a concurrent
        # upload after this one's checks. The file is not in the library, so it
        # does not stay in the bucket.
        logger.info("[uploads] storage limit reached at register workspace=%s", ticket.wid)
        await asyncio.to_thread(delete_stored_media, url)
        return _storage_limit_response(refusal.payload)
    except nextjs_client.InternalServerError as exc:
        # error-reporting: log-only — an error status from the app (its route
        # filed its own failure) or from the platform in front of it (a 502
        # or a timeout); the user is told to try again.
        logger.error("[uploads] registering the media item failed (status %s)", exc.status_code)
        return _refuse(500, "register_failed", "The file was stored but could not be added to the library. Try again.")
    except Exception:
        logger.exception("[uploads] registering the media item failed")
        return _refuse(500, "register_failed", "The file was stored but could not be added to the library. Try again.")

    result = await _attach_to_posts(ticket.wid, url, list(ticket.post_ids), updated_by=ticket.uid)
    logger.info(
        "[uploads] workspace=%s media=%s type=%s size=%d attached=%d not_attached=%d",
        ticket.wid, media_id, media_type, size, len(result["attached"]), len(result["notAttached"]),
    )
    return JSONResponse(
        {
            "success": True,
            "mediaId": media_id,
            "url": url,
            "type": media_type,
            "byteSize": size,
            **details_result(details, media_type),
            **result,
        }
    )
