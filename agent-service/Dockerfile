# ---------------------------------------------------------------------------
# Runtime image
#
# Pinned by digest, not by the `python:3.14-slim` tag, which floats: the tag can
# be republished between two builds, and a floating base is one more input that
# can change under an unchanged commit.
#
# To move Python deliberately: `docker buildx imagetools inspect python:3.14-slim`
# and paste the new digest here.
# ---------------------------------------------------------------------------
FROM python:3.14-slim@sha256:51dafde81dbdb6ebde285137a295cf18a47ca95234fe388a343719cb97305b3d

WORKDIR /app

# The deploy this image came from. `app/analytics` puts it on every event as
# `$release`, which is what ties a PostHog issue back to the commit that
# introduced it. Absent locally, where it degrades to "unknown".
ARG COMMIT_SHA
ENV COMMIT_SHA=$COMMIT_SHA

# ffprobe (shipped in the ffmpeg package) measures a video's length at upload
# (probe_video_duration_seconds), which the publish guards check against each
# platform's duration cap.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Install dependencies from uv.lock — NOT from pyproject.toml.
#
# This used to be `pip install .`, which resolves pyproject.toml's `>=` ranges
# fresh from PyPI on every build. uv.lock was never copied into the image, so it
# governed local dev and CI (`uv sync`) while production ran whatever pip found
# that morning. CI and prod therefore tested different dependency sets, and the
# image could not be rebuilt reproducibly from a commit.
#
# A rebuild of an unchanged pyproject.toml can pick up a new release of the
# Google client libraries together (google-cloud-firestore, google-api-core,
# google-auth, google-cloud-core), and a mismatched set fails every Firestore
# read (`InvalidArgument: Invalid database id %28default%29` out of
# batch_get_documents), which takes /oauth/token down with it. Note firestore is
# not even a direct dependency — it arrives via firebase-admin, so nothing
# constrains it unless the lockfile does.
#
# `--frozen` fails the build rather than silently re-resolving, so a lockfile
# that drifts from pyproject.toml is a red build, not a surprise in production.
# `--no-install-project` installs dependencies only: the app is imported from
# the working directory (PYTHONPATH below), never from site-packages,
# so installing it here would only bake a copy that the COPY below shadows.
COPY --from=ghcr.io/astral-sh/uv:0.12.5 /uv /usr/local/bin/uv

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# Ahead of /usr/local/bin so `hypercorn` resolves to the locked venv, not to any
# interpreter-level install.
ENV PATH="/app/.venv/bin:$PATH"

# Copy application code
COPY app/ ./app/

ENV PORT=8080
# Hypercorn, unlike uvicorn, does not put the working directory on sys.path,
# so `app` (and `python:app.hypercorn_config`) would not import.
ENV PYTHONPATH=/app

CMD ["hypercorn", "--config", "python:app.hypercorn_config", "app.main:app"]
