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
FROM node:20-alpine AS mcp-apps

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
# Pinned to 3.12, the version the gRPC stack under firebase-admin (grpcio +
# google-cloud-firestore) ships tested wheels for and the floor this project
# targets (pyproject requires-python >=3.12, ruff target-version py312). On
# 3.14 that stack ran on untested wheels and mis-encoded the `(default)`
# database id, which reached Firestore as `%28default%29` and poisoned the
# process-wide client with `INVALID_ARGUMENT` for the life of the container.
# ---------------------------------------------------------------------------
FROM python:3.12-slim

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

# Install dependencies from pyproject.toml (cached layer)
# Create a minimal package so pip install . works without app code
COPY pyproject.toml .
RUN mkdir -p app && touch app/__init__.py && \
    pip install --no-cache-dir . && \
    rm -rf app

# Copy application code
COPY app/ ./app/

# Overlay the built iframes. .dockerignore excludes app/mcp/apps/*/dist from
# the context above, so these come only from the mcp-apps stage — a stale
# local dist/ can never end up in the image.
COPY --from=mcp-apps /out/ ./app/mcp/apps/

ENV PORT=8080

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
