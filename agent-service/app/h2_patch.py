"""Hypercorn HTTP/2: body data for a stream that is already closed is dropped, not fatal.

When a route answers before reading the request body (`PUT /uploads` refusing
with 429, an expired ticket, a body over the limit), the client keeps sending
that body. Hypercorn 0.18's `DataReceived` branch looks the stream up with
`self.streams[stream_id]` and raises `KeyError` once it has closed. The error
ends the connection's reader while the socket stays open, so every later
request Cloud Run multiplexes onto that connection is never read and hangs
until the 900 s request timeout (504).

Hypercorn's own `StreamEnded` branch already treats this case as "response
sent before full request received, nothing to do". This does the same for
`DataReceived`: the data is acknowledged, so the connection's flow-control
window is returned, and dropped. Imported by `app.main`, which Hypercorn's
serving worker loads before it accepts a connection (not by
`app.hypercorn_config`: that only runs in the parent process, #3204).

Reported upstream: https://github.com/pgjones/hypercorn/issues/389. Delete this
module once a Hypercorn release fixes it (`tests/test_h2_closed_stream_data.py`
still passes without the patch).
"""

import h2.events
from hypercorn.protocol.h2 import H2Protocol

_original_handle_events = H2Protocol._handle_events


async def _handle_events(self: H2Protocol, events: list[h2.events.Event]) -> None:
    # One at a time: a stream can close partway through a batch, and data for
    # it later in the same batch must be dropped too.
    dropped = False
    for event in events:
        if isinstance(event, h2.events.DataReceived) and event.stream_id not in self.streams:
            self.connection.acknowledge_received_data(event.flow_controlled_length, event.stream_id)
            dropped = True
        else:
            await _original_handle_events(self, [event])
    if dropped:
        # Return the window for the dropped data now, not with the next response.
        await self._flush()


_handle_events.__antwork_patched__ = True  # type: ignore[attr-defined]
H2Protocol._handle_events = _handle_events  # type: ignore[method-assign]
