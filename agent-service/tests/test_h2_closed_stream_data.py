"""A response sent before its request body is read must not wedge the HTTP/2 connection.

Cloud Run reaches the agent over one shared h2c connection. When
`PUT /uploads` refuses a large video with 429 before reading it, the rest of
the body keeps arriving for a stream Hypercorn has already closed. Unpatched,
its `DataReceived` branch raises `KeyError`, the connection's reader dies with
the socket still open, and every later request on that connection hangs until
Cloud Run's 900 s timeout (504). `app.h2_patch` drops data for closed streams
and still acknowledges it, as Hypercorn's own `StreamEnded` branch does.

This runs real Hypercorn over a real socket: a body larger than the stream
window, answered early, then a second request on the same connection.
"""

import asyncio
import socket

import h2.config
import h2.connection
import h2.events
import h2.exceptions
import pytest
from hypercorn.asyncio import serve
from hypercorn.config import Config

BODY = b"x" * (1024 * 1024)  # well over the 64 KiB default stream window


async def refuse_without_reading(scope, receive, send):
    """An ASGI app that answers before reading the body, as `/uploads` does on a 429."""
    if scope["type"] == "lifespan":
        while True:
            message = await receive()
            if message["type"] == "lifespan.startup":
                await send({"type": "lifespan.startup.complete"})
            elif message["type"] == "lifespan.shutdown":
                await send({"type": "lifespan.shutdown.complete"})
                return
    status = 429 if scope["path"] == "/upload" else 200
    await send({"type": "http.response.start", "status": status, "headers": [(b"content-length", b"2")]})
    await send({"type": "http.response.body", "body": b"ok"})


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def _exchange(port: int) -> int | None:
    """Upload a big body (refused early), then GET on the same connection: the GET's status."""
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    conn = h2.connection.H2Connection(config=h2.config.H2Configuration(client_side=True))
    conn.initiate_connection()
    writer.write(conn.data_to_send())

    def headers(method: str, path: str) -> list[tuple[str, str]]:
        return [(":method", method), (":path", path), (":scheme", "http"), (":authority", "localhost")]

    upload = conn.get_next_available_stream_id()
    conn.send_headers(upload, headers("PUT", "/upload"))
    writer.write(conn.data_to_send())

    sent = 0
    second: int | None = None
    statuses: dict[int, int] = {}
    loop = asyncio.get_running_loop()
    deadline = loop.time() + 5
    while loop.time() < deadline:
        # Keep sending the upload body as far as flow control allows, even
        # after the 429 (the client does not know yet), then ask for /next.
        if sent < len(BODY):
            try:
                window = min(conn.local_flow_control_window(upload), conn.max_outbound_frame_size)
            except h2.exceptions.StreamClosedError:
                window, sent = 0, len(BODY)
            if window > 0:
                chunk = BODY[sent : sent + window]
                try:
                    conn.send_data(upload, chunk, end_stream=sent + len(chunk) >= len(BODY))
                    sent += len(chunk)
                except h2.exceptions.StreamClosedError:
                    sent = len(BODY)
        if upload in statuses and second is None:
            second = conn.get_next_available_stream_id()
            conn.send_headers(second, headers("GET", "/next"), end_stream=True)
        writer.write(conn.data_to_send())
        await writer.drain()
        if second is not None and second in statuses:
            break
        try:
            data = await asyncio.wait_for(reader.read(65536), timeout=0.3)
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
    writer.close()
    return statuses.get(second) if second is not None else None


async def _run(port: int) -> int | None:
    config = Config()
    config.bind = [f"127.0.0.1:{port}"]
    shutdown = asyncio.Event()
    server = asyncio.create_task(serve(refuse_without_reading, config, shutdown_trigger=shutdown.wait))
    await asyncio.sleep(0.5)
    try:
        return await _exchange(port)
    finally:
        shutdown.set()
        await asyncio.wait_for(server, timeout=5)


def test_a_request_after_an_early_refusal_is_answered():
    import app.h2_patch  # noqa: F401 — what `hypercorn_config` loads in production

    assert asyncio.run(_run(_free_port())) == 200


@pytest.mark.parametrize("_", [None])
def test_patch_is_loaded_by_the_server_config(_):
    from hypercorn.protocol.h2 import H2Protocol

    import app.hypercorn_config  # noqa: F401

    assert getattr(H2Protocol._handle_events, "__antwork_patched__", False)
