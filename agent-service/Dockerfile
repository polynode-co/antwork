# ---------------------------------------------------------------------------
# Stage 1 — MCP App iframes
#
# Each app under app/mcp/apps/<name>/ (calendar, posts-table, post-preview,
# media-gallery, connections-panel) is a Vite project that builds to a single
# dist/mcp-app.html, which server.py serves as a ui://antwork/...html resource.
# Directories prefixed with _ (e.g. _shared) are shared modules imported via
# ../../_shared/, not deployable apps.
#
# This used to be a `build-mcp-apps` Cloud Build step running the five
# `npm ci` + `vite build` pairs sequentially, on every agent build — including
# Python-only changes, which are most of them. As a Docker stage it depends
# only on the apps directory, so a Python change now restores it from cache.
# The five builds also run concurrently rather than one after another.
# ---------------------------------------------------------------------------
FROM node:24-alpine AS mcp-apps

WORKDIR /build

COPY app/mcp/apps/ ./apps/

RUN set -e; \
    ls -d ./apps/*/ | grep -v '/_[^/]*/$' \
      | xargs -P 5 -I{} sh -c 'cd "$0" && npm ci --prefer-offline --no-audit --fund=false && npm run build' {}; \
    mkdir -p /out; \
    for dir in ./apps/*/; do \
      name="$(basename "$dir")"; \
      [ -d "$dir/dist" ] || continue; \
      mkdir -p "/out/$name"; \
      cp -r "$dir/dist" "/out/$name/dist"; \
    done

# ---------------------------------------------------------------------------
# Stage 2 — runtime
#
# Pinned by digest, not by the `python:3.14-slim` tag, which floats: the tag can
# be republished between two builds, and a floating base is one more input that
# can change under an unchanged commit.
#
# To move Python deliberately: `docker buildx imagetools inspect python:3.14-slim`
# and paste the new digest here.
# ---------------------------------------------------------------------------
FROM python:3.14-slim@sha256:83ff1d245a3d57d04152252d3ef9cb361494d0b3395abd65a5ebe91c401c8e83

WORKDIR /app

# The deploy this image came from. `app/analytics` puts it on every event as
# `$release`, which is what ties a PostHog issue back to the commit that
# introduced it. Absent locally, where it degrades to "unknown".
ARG COMMIT_SHA
ENV COMMIT_SHA=$COMMIT_SHA

# ffmpeg is used to extract first-frame thumbnails from videos in the
# workspace media library — see extract_video_thumbnail_data_url. Without
# it, the picker iframe falls back to a "VIDEO" placeholder for any video
# the client didn't pre-thumbnail at upload time.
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
# the working directory (uvicorn puts it on sys.path), never from site-packages,
# so installing it here would only bake a copy that the COPY below shadows.
COPY --from=ghcr.io/astral-sh/uv:0.12.5 /uv /usr/local/bin/uv

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# Ahead of /usr/local/bin so `uvicorn` resolves to the locked venv, not to any
# interpreter-level install.
ENV PATH="/app/.venv/bin:$PATH"

# Copy application code
COPY app/ ./app/

# Overlay the built iframes. .dockerignore excludes app/mcp/apps/*/dist from
# the context above, so these come only from the mcp-apps stage — a stale
# local dist/ can never end up in the image.
COPY --from=mcp-apps /out/ ./app/mcp/apps/

ENV PORT=8080

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
