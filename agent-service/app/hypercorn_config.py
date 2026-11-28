"""Hypercorn settings for Cloud Run (`hypercorn --config python:app.hypercorn_config`).

Hypercorn, not uvicorn, because it speaks HTTP/2 cleartext (h2c). With the
Cloud Run port named `h2c` (the infrastructure repo), requests reach the
container over HTTP/2 and Cloud Run's 32 MiB HTTP/1 request cap no longer
applies, so `PUT /uploads/{token}` can stream a 1 GB video in one request. It
still serves HTTP/1.1, so the image runs the same before and after that switch.
"""

import logging

# The HTTP/2 patches (`app.h2_patch`, `app.h2_watchdog`) are NOT imported
# here: this module only runs in Hypercorn's parent process, while connections
# are served by a spawned worker that receives the config pickled. `app.main`
# imports them, since the worker loads it (#3204).

bind = ["0.0.0.0:8080"]

# Logger objects, not "-": Hypercorn then writes through them as-is, so its
# records propagate to the root JSON handler from `app/logging_config.py`
# instead of a plain-text stderr handler of its own. No access log: Cloud Run
# already records every request, and it was the noisiest source in the service.
errorlog = logging.getLogger("hypercorn.error")
accesslog = None

# Cloud Run sends SIGTERM and allows 10 s before SIGKILL.
graceful_timeout = 8

# Cloud Run's front end holds connections open between requests; a 5 s idle
# timeout (the default) would close them under it and add reconnects.
keep_alive_timeout = 620

# No request cap per connection (Hypercorn's default is 1000). Over HTTP/2,
# Hypercorn 0.18 enforces the cap by calling h2's `close_connection()` the
# moment request 1001 arrives: that sends GOAWAY naming request 1001 as
# accepted, and moves h2 to its CLOSED state, where every later send raises a
# `ProtocolError` that Hypercorn swallows. So request 1001's response, and
# any other still being written, is dropped. The stream ends on our side, the
# connection goes idle with nothing left to send, and `keep_alive_timeout`
# closes it 620 s later: Cloud Run answers that request 503 (#3552). Cloud
# Run's front end recycles its connections itself.
keep_alive_max_requests = 2**62

# Matches Cloud Run's 100 concurrent streams per HTTP/2 client connection.
h2_max_concurrent_streams = 100
