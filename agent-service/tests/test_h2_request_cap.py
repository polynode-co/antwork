"""Every request on a long-lived HTTP/2 connection gets its response (#3552).

Hypercorn caps requests per connection (`keep_alive_max_requests`, 1000 by
default). Over HTTP/2 it enforces the cap the moment the next request arrives:
h2's `close_connection()` sends GOAWAY naming that request as accepted and
moves the connection to CLOSED, where its response can no longer be sent and
the failure is swallowed. The client keeps waiting: Cloud Run waits the
620 s `keep_alive_timeout` and answers 503.

Real Hypercorn over a real socket, like `test_h2_watchdog.py`.
"""

import asyncio
import socket

import h2.config
import h2.connection
import h2.events
from hypercorn.asyncio import serve
from hypercorn.config import Config

BATCH = 100  # Hypercorn's (and Cloud Run's) concurrent streams per connection


async def app(scope, receive, send):
    if scope["type"] == "lifespan":
        while True:
            message = await receive()
            if message["type"] == "lifespan.startup":
                await send({"type": "lifespan.startup.complete"})
            elif message["type"] == "lifespan.shutdown":
                await send({"type": "lifespan.shutdown.complete"})
                return
    if scope["path"] == "/slow":
        # Any real handler awaits something (Firestore, the MCP SDK) before it
        # answers; the GOAWAY goes out during that await.
        await asyncio.sleep(0.05)
    await send({"type": "http.response.start", "status": 200, "headers": [(b"content-length", b"2")]})
    await send({"type": "http.response.body", "body": b"ok"})


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _headers(path: str) -> list[tuple[str, str]]:
    return [(":method", "GET"), (":path", path), (":scheme", "http"), (":authority", "localhost")]


async def _unanswered(port: int, requests: int) -> list[int]:
    """Send `requests` requests on one connection (the last one slow); the streams left unanswered."""
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    conn = h2.connection.H2Connection(config=h2.config.H2Configuration(client_side=True))
    conn.initiate_connection()
    ended: set[int] = set()
    unanswered: list[int] = []
    loop = asyncio.get_running_loop()
    try:
        sent = 0
        while sent < requests:
            batch = []
            for _ in range(min(BATCH, requests - sent)):
                sent += 1
                stream_id = conn.get_next_available_stream_id()
                conn.send_headers(stream_id, _headers("/slow" if sent == requests else "/"), end_stream=True)
                batch.append(stream_id)
            writer.write(conn.data_to_send())
            await writer.drain()
            deadline = loop.time() + 2
            while not ended.issuperset(batch) and loop.time() < deadline:
                try:
                    data = await asyncio.wait_for(reader.read(65536), timeout=0.3)
                except asyncio.TimeoutError:
                    continue
                if not data:
                    break
                for event in conn.receive_data(data):
                    if isinstance(event, h2.events.StreamEnded):
                        ended.add(event.stream_id)
                    elif isinstance(event, h2.events.DataReceived):
                        conn.acknowledge_received_data(event.flow_controlled_length, event.stream_id)
                writer.write(conn.data_to_send())
            unanswered += [stream_id for stream_id in batch if stream_id not in ended]
            if unanswered:
                break
    finally:
        writer.close()
    return unanswered


async def _serve(config: Config, requests: int) -> list[int]:
    port = _free_port()
    config.bind = [f"127.0.0.1:{port}"]
    config.graceful_timeout = 1
    shutdown = asyncio.Event()
    server = asyncio.create_task(serve(app, config, shutdown_trigger=shutdown.wait))
    await asyncio.sleep(0.5)
    try:
        return await _unanswered(port, requests)
    finally:
        shutdown.set()
        try:
            await asyncio.wait_for(server, timeout=5)
        except asyncio.TimeoutError:
            server.cancel()


def test_the_request_over_hypercorns_cap_is_dropped():
    # The failure itself, with a small cap: request 4 (stream 7) is accepted and
    # never answered, and so is every response still in flight beside it.
    config = Config()
    config.keep_alive_max_requests = 3
    assert 7 in asyncio.run(_serve(config, 4))


def test_request_1001_on_one_connection_is_answered_with_our_config():
    config = Config.from_object("app.hypercorn_config")
    assert asyncio.run(_serve(config, 1001)) == []
