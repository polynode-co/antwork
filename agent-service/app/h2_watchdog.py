"""Hypercorn HTTP/2: one stream can no longer stall the whole connection.

Cloud Run multiplexes many requests onto one h2c connection to the container,
and Hypercorn 0.18 reads it with a single reader. For each chunk of a request
body the reader awaits `app_put`, a put into that request's ASGI queue (10
slots, `max_app_queue_size`). When a handler answers without reading its body
(`PUT /uploads` refusing with 429 when too many uploads run at once), nothing
ever takes from that queue again: the 11th chunk blocks the reader forever.
Every later request on the connection is then never read and hangs until the
900 s request timeout (504) without a single log line from the app.

A burst of refused uploads is enough: the requests on that instance (`/mcp`,
`/oauth/token`, even `/robots.txt`) then time out until Cloud Run replaces it.
`app.h2_patch` fixes the related case of data arriving after the stream has
closed; this is the window before it closes.

Two changes:

1. `spawn_app`'s `put` stops waiting once the app has returned or its stream
   has closed (`http.disconnect`, which Hypercorn sends from inside the app's
   last `send`, so it too waited on the full queue): unread body chunks are
   dropped, and a reader blocked on one is released. While the app runs and
   the stream is open, a full queue still applies back-pressure, as before.
2. A safety net for the next unknown cause: if handling one read takes over
   `HANDLE_TIMEOUT_S`, or raises, the reader logs it (with a traceback, so it
   becomes an `$exception`) and aborts the connection. Cloud Run then opens a
   new connection, and the streams on the old one fail at once instead of
   after 15 minutes.

Imported by `app.main`, next to `app.h2_patch` (the serving worker loads it;
`app.hypercorn_config` only runs in the parent process, #3204). Worth reporting
upstream with `tests/test_h2_watchdog.py`'s reproduction.
"""

import asyncio
import logging
from functools import partial
from ssl import SSLError
from typing import Any

from hypercorn.asyncio.task_group import TaskGroup, _handle
from hypercorn.asyncio.tcp_server import MAX_RECV, TCPServer
from hypercorn.events import Closed, RawData

logger = logging.getLogger("app.h2_watchdog")

# Handling one read is parsing frames and handing them to request queues: well
# under a second, plus back-pressure from a request that reads slowly. A minute
# means the connection is stuck.
HANDLE_TIMEOUT_S = 60.0


# 1. A finished app takes no more messages.


async def _spawn_app(self: TaskGroup, app: Any, config: Any, scope: Any, send: Any) -> Any:
    queue: asyncio.Queue = asyncio.Queue(config.max_app_queue_size)
    finished = asyncio.Event()

    async def tracked_app(*args: Any) -> None:
        # Set when the app returns, before Hypercorn's `send(None)` cleanup,
        # which itself puts `http.disconnect` and must not block either.
        try:
            await app(*args)
        finally:
            finished.set()

    def _call_soon(func: Any, *args: Any) -> Any:
        future = asyncio.run_coroutine_threadsafe(func(*args), self._loop)
        return future.result()

    self.spawn(
        _handle,
        tracked_app,
        config,
        scope,
        queue.get,
        send,
        partial(self._loop.run_in_executor, None),
        _call_soon,
    )

    async def put(message: Any) -> None:
        if finished.is_set():
            return
        if message.get("type") == "http.disconnect":
            # The stream is closed: body chunks still queued will never be
            # needed. Hypercorn sends this from inside the app's own last
            # `send` (the response ended), before the app returns, so waiting
            # for room here would wait on the app, which waits on this.
            while not queue.empty():
                queue.get_nowait()
            queue.put_nowait(message)
            finished.set()  # releases a reader blocked on a body chunk
            return
        if not queue.full():
            queue.put_nowait(message)
            return
        putter = asyncio.ensure_future(queue.put(message))
        waiter = asyncio.ensure_future(finished.wait())
        try:
            await asyncio.wait({putter, waiter}, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in (putter, waiter):
                if not task.done():
                    task.cancel()

    return put


_spawn_app.__antwork_patched__ = True  # type: ignore[attr-defined]
TaskGroup.spawn_app = _spawn_app  # type: ignore[method-assign]


# 2. A stuck or failed reader aborts the connection.


def _abort(server: TCPServer) -> None:
    transport = server.writer.transport
    if transport is not None and not transport.is_closing():
        transport.abort()


async def _close_protocol(server: TCPServer) -> None:
    # Ends the connection's streams so their tasks finish. The protocol may be
    # in a broken state, so a failure here changes nothing.
    try:
        await asyncio.wait_for(server.protocol.handle(Closed()), HANDLE_TIMEOUT_S)
    except Exception:  # noqa: BLE001
        # error-reporting: log-only — the abort that matters already happened
        # and was reported; this is best-effort cleanup of a broken connection.
        logger.warning("h2 watchdog: closing the protocol after an abort failed")


async def _read_data(self: TCPServer) -> None:
    while not self.reader.at_eof():
        try:
            data = await asyncio.wait_for(self.reader.read(MAX_RECV), self.config.read_timeout)
        except (ConnectionError, OSError, asyncio.TimeoutError, TimeoutError, SSLError):
            # error-reporting: log-only — the peer closed or went quiet, which
            # is how every connection ends (Hypercorn's own handling).
            break
        try:
            await asyncio.wait_for(self.protocol.handle(RawData(data)), HANDLE_TIMEOUT_S)
        except (asyncio.TimeoutError, TimeoutError):
            # Reported (`$exception`): a stuck connection is a defect to find.
            logger.exception(
                "h2 watchdog: handling a read took over %ss; aborting the connection",
                HANDLE_TIMEOUT_S,
                extra={"event": "h2_connection_aborted", "reason": "handle_timeout"},
            )
            _abort(self)
            await _close_protocol(self)
            return
        except Exception:
            logger.exception(
                "h2 watchdog: the connection reader failed; aborting the connection",
                extra={"event": "h2_connection_aborted", "reason": "handle_error"},
            )
            _abort(self)
            await _close_protocol(self)
            return

    await self.protocol.handle(Closed())


_read_data.__antwork_patched__ = True  # type: ignore[attr-defined]
TCPServer._read_data = _read_data  # type: ignore[method-assign]
