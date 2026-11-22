"""One HTTP/2 stream must not stall the whole connection (`app.h2_watchdog`).

The case: `PUT /uploads` refuses an upload with 429 without
reading its body. Hypercorn's single connection reader puts each body
chunk into the request's 10-slot ASGI queue, and with no one left to read it
the 11th chunk blocks the reader forever; unwatched, every later request on
that connection hangs until Cloud Run's 900 s timeout.

Real Hypercorn over a real socket, like `test_h2_closed_stream_data.py`.
"""

import asyncio
import json
import os
import socket
import subprocess
import sys
from pathlib import Path

import h2.config
import h2.connection
import h2.events
import h2.exceptions
from hypercorn.asyncio import serve
from hypercorn.config import Config
from hypercorn.protocol.h2 import H2Protocol

BODY = b"x" * (1024 * 1024)  # many more chunks than the 10-slot queue


async def app(scope, receive, send):
    if scope["type"] == "lifespan":
        while True:
            message = await receive()
            if message["type"] == "lifespan.startup":
                await send({"type": "lifespan.startup.complete"})
            elif message["type"] == "lifespan.shutdown":
                await send({"type": "lifespan.shutdown.complete"})
                return
    if scope["path"] == "/refuse":
        # Like `PUT /uploads` on 429: answer and return without reading the body,
        # after enough of it has arrived to fill the queue.
        await asyncio.sleep(0.5)
        status = 429
    else:
        status = 200
    await send({"type": "http.response.start", "status": status, "headers": [(b"content-length", b"2")]})
    await send({"type": "http.response.body", "body": b"ok"})


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _headers(method: str, path: str) -> list[tuple[str, str]]:
    return [(":method", method), (":path", path), (":scheme", "http"), (":authority", "localhost")]


async def _status_after_refused_upload(port: int) -> int | None:
    """Upload a big body that is refused unread, then GET on the same connection: the GET's status."""
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    conn = h2.connection.H2Connection(config=h2.config.H2Configuration(client_side=True))
    conn.initiate_connection()
    upload = conn.get_next_available_stream_id()
    conn.send_headers(upload, _headers("PUT", "/refuse"))
    writer.write(conn.data_to_send())

    sent = 0
    second: int | None = None
    statuses: dict[int, int] = {}
    loop = asyncio.get_running_loop()
    deadline = loop.time() + 6
    try:
        while loop.time() < deadline:
            # Small frames, as many as flow control allows: each is one queue item.
            while sent < len(BODY):
                try:
                    window = min(conn.local_flow_control_window(upload), 1024)
                except h2.exceptions.StreamClosedError:
                    sent = len(BODY)
                    break
                if window <= 0:
                    break
                chunk = BODY[sent : sent + window]
                try:
                    conn.send_data(upload, chunk, end_stream=sent + len(chunk) >= len(BODY))
                    sent += len(chunk)
                except h2.exceptions.StreamClosedError:
                    sent = len(BODY)
            if upload in statuses and second is None:
                second = conn.get_next_available_stream_id()
                conn.send_headers(second, _headers("GET", "/next"), end_stream=True)
            writer.write(conn.data_to_send())
            await writer.drain()
            if second is not None and second in statuses:
                break
            try:
                data = await asyncio.wait_for(reader.read(65536), timeout=0.2)
            except asyncio.TimeoutError:
                continue
            if not data:
                break
            for event in conn.receive_data(data):
                if isinstance(event, h2.events.ResponseReceived):
                    statuses[event.stream_id] = int(dict(event.headers)[b":status"])
                elif isinstance(event, h2.events.DataReceived):
                    conn.acknowledge_received_data(event.flow_controlled_length, event.stream_id)
            writer.write(conn.data_to_send())
    finally:
        writer.close()
    return statuses.get(second) if second is not None else None


async def _seconds_until_closed(port: int, path: str) -> float | None:
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    conn = h2.connection.H2Connection(config=h2.config.H2Configuration(client_side=True))
    conn.initiate_connection()
    conn.send_headers(conn.get_next_available_stream_id(), _headers("GET", path), end_stream=True)
    writer.write(conn.data_to_send())
    await writer.drain()
    loop = asyncio.get_running_loop()
    start = loop.time()
    try:
        while loop.time() - start < 10:
            try:
                data = await asyncio.wait_for(reader.read(65536), timeout=0.5)
            except asyncio.TimeoutError:
                continue
            if not data:
                return loop.time() - start
    except (ConnectionResetError, BrokenPipeError):
        return loop.time() - start
    finally:
        writer.close()
    return None


async def _serve(client, *args):
    port = _free_port()
    config = Config()
    config.bind = [f"127.0.0.1:{port}"]
    config.graceful_timeout = 1
    shutdown = asyncio.Event()
    server = asyncio.create_task(serve(app, config, shutdown_trigger=shutdown.wait))
    await asyncio.sleep(0.5)
    try:
        return await client(port, *args)
    finally:
        shutdown.set()
        try:
            await asyncio.wait_for(server, timeout=5)
        except asyncio.TimeoutError:
            server.cancel()


def test_a_request_after_an_unread_refused_upload_is_answered():
    import app.h2_patch  # noqa: F401 — both, as `app.main` loads them in production
    import app.h2_watchdog  # noqa: F401

    assert asyncio.run(_serve(_status_after_refused_upload)) == 200


def test_a_stuck_read_aborts_the_connection(monkeypatch):
    import app.h2_watchdog as watchdog

    monkeypatch.setattr(watchdog, "HANDLE_TIMEOUT_S", 1.0)
    original = H2Protocol._handle_events

    async def stuck(self, events):
        for event in events:
            if isinstance(event, h2.events.RequestReceived) and (b":path", b"/stuck") in event.headers:
                await asyncio.sleep(3600)
        await original(self, events)

    monkeypatch.setattr(H2Protocol, "_handle_events", stuck)
    closed_after = asyncio.run(_serve(_seconds_until_closed, "/stuck"))
    assert closed_after is not None and closed_after < 4, closed_after


_WORKER_CHECK = """
import json
from hypercorn.utils import load_application
load_application("app.main:app", 0)  # what Hypercorn's spawned worker does first
from hypercorn.asyncio.task_group import TaskGroup
from hypercorn.asyncio.tcp_server import TCPServer
from hypercorn.protocol.h2 import H2Protocol
print(json.dumps([
    getattr(f, "__antwork_patched__", False)
    for f in (TaskGroup.spawn_app, TCPServer._read_data, H2Protocol._handle_events)
]))
"""


def test_patches_are_loaded_in_the_serving_worker():
    # Hypercorn's default `workers = 1` serves from a *spawned* child: it gets
    # the config pickled and imports only the application, never
    # `app.hypercorn_config`. Patches imported by the config alone passed an
    # in-process version of this test while production ran without them
    # (#3204). So: a fresh interpreter that loads only the app.
    agent_service = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [sys.executable, "-c", _WORKER_CHECK],
        cwd=agent_service,
        env={**os.environ, "PYTHONPATH": str(agent_service)},
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, result.stderr[-2000:]
    assert json.loads(result.stdout.strip().splitlines()[-1]) == [True, True, True]
