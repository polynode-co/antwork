"""Antwork's workflow skills, served over MCP (`io.modelcontextprotocol/skills`).

A connected client that speaks the skills extension gets the same skills the
`antwork` plugin installs (calendar, repurpose, campaign, audit and the rest)
without installing anything. Spec: SEP-2640, the Beta revision at
https://github.com/modelcontextprotocol/ext-skills (against base revision
2026-07-28): `skills/list` and `skills/get` return each skill's frontmatter and
a manifest of its files with SHA-256 digests, and the files are read with
`resources/read` at `skill://<name>/<path>`.

**One source.** The skills live in the public polynode-co/antwork-skills repo,
which is also what the plugin, the skills CLI and the claude.ai ZIP install.
This module downloads that repo's `main` and serves its `skills/` folder as it
is, so a skill reads the same whichever way it arrived. Nothing is copied into
this repo, and a change there reaches connected clients within `_TTL_S`.

**Who sees it.** Only a 2026-07-28 connection, and only where `skills_enabled()`
(on outside prd until it is switched on there). A client that does not speak
the extension never calls `skills/list`; an older-protocol client (ChatGPT,
most IDEs) gets no `extensions` in its capabilities, `skills/*` answers
-32601 and `resources/read` of a `skill://` URI is unknown, exactly as before.
Tool descriptions and server instructions are the same for everyone, and
skill files stay out of `resources/list`, so no client's surface changes.

**Failure.** GitHub unreachable on the first fetch: the listing is empty, which
the spec allows ("hosts MUST NOT treat an empty listing as proof that a server
has no skills"), and the next try waits `_RETRY_S`. After one good fetch a
failed refresh keeps serving the last good copy.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import json
import logging
import os
import re
import tarfile
import time
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Any

import httpx
import yaml
from mcp import MCPError
from mcp.server.extension import Extension, MethodBinding
from mcp_types import (
    INVALID_PARAMS,
    BlobResourceContents,
    PaginatedRequestParams,
    ReadResourceResult,
    RequestParams,
    TextResourceContents,
)
from mcp_types.version import MODERN_PROTOCOL_VERSIONS

logger = logging.getLogger(__name__)

EXTENSION_ID = "io.modelcontextprotocol/skills"

#: The plugin repo's default branch, as one tarball (~100 KB, one request).
SOURCE_URL = "https://codeload.github.com/polynode-co/antwork-skills/tar.gz/refs/heads/main"
SKILLS_DIR = "skills"

#: How long one download is served before the next request refreshes it.
_TTL_S = 600
#: After a failed download, how long before trying GitHub again.
_RETRY_S = 60
_FETCH_TIMEOUT_S = 10.0
#: The whole tarball; the repo is ~100 KB, so this only stops a runaway body.
_MAX_ARCHIVE_BYTES = 8 * 1024 * 1024

# Per-skill caps. The spec's are 512 files and 16 MiB; Claude Code loads at
# most 100 KB per text file and 400 KB per skill, so a skill past those would
# list here and fail there. Serve only what every host loads.
_MAX_FILES = 512
_MAX_FILE_BYTES = 100 * 1024
_MAX_SKILL_BYTES = 400 * 1024

#: Agent Skills naming rule: lowercase letters, digits, single hyphens.
_NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_FRONTMATTER_RE = re.compile(r"\A---\r?\n(.*?)\r?\n---(?:\r?\n|\Z)", re.DOTALL)

_MODERN = frozenset(MODERN_PROTOCOL_VERSIONS)
_TEXT_TYPES = {".md": "text/markdown", ".txt": "text/plain", ".json": "application/json"}


def skills_enabled() -> bool:
    """`MCP_SKILLS_ENABLED` (1/0) when set; otherwise on everywhere but prd."""
    raw = os.getenv("MCP_SKILLS_ENABLED", "").strip().lower()
    if raw:
        return raw in ("1", "true", "yes", "on")
    return os.getenv("APP_ENV", "").strip().lower() != "prd"


# ---------------------------------------------------------------------------
# The catalog
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SkillFile:
    uri: str
    data: bytes
    mime_type: str

    @property
    def digest(self) -> str:
        return "sha256:" + hashlib.sha256(self.data).hexdigest()


@dataclass(frozen=True)
class Skill:
    name: str
    frontmatter: dict[str, Any]
    files: tuple[SkillFile, ...]  # SKILL.md first

    @property
    def uri(self) -> str:
        return f"skill://{self.name}/SKILL.md"

    def entry(self) -> dict[str, Any]:
        """The spec's `Skill` entry, identical in `skills/list` and `skills/get`."""
        return {
            "uri": self.uri,
            "frontmatter": self.frontmatter,
            "resources": [{"uri": f.uri, "digest": f.digest, "size": len(f.data)} for f in self.files],
        }


@dataclass(frozen=True)
class Catalog:
    skills: tuple[Skill, ...]

    def by_uri(self, uri: str) -> Skill | None:
        return next((s for s in self.skills if s.uri == uri), None)

    def file(self, uri: str) -> SkillFile | None:
        for skill in self.skills:
            for f in skill.files:
                if f.uri == uri:
                    return f
        return None


EMPTY = Catalog(skills=())


def parse_frontmatter(text: str) -> dict[str, Any] | None:
    """A SKILL.md's YAML frontmatter as a JSON object, or None when unusable.

    Parsed with a real YAML loader because the host parses it too and refuses a
    skill whose frontmatter differs from the entry by one field.
    """
    match = _FRONTMATTER_RE.match(text)
    if not match:
        return None
    try:
        data = yaml.safe_load(match.group(1))
        # A YAML timestamp or binary would not survive as JSON: no entry for it.
        json.dumps(data)
    except (yaml.YAMLError, TypeError, ValueError):
        # error-reporting: log-only — a skill with broken frontmatter is left out; the caller logs it.
        return None
    if not isinstance(data, dict):
        return None
    name, description = data.get("name"), data.get("description")
    if not (isinstance(name, str) and isinstance(description, str) and description.strip()):
        return None
    return data


def build_catalog(tree: dict[str, dict[str, bytes]]) -> Catalog:
    """Skills from `{skill_dir: {relative_path: bytes}}`; a skill that breaks a rule is left out."""
    skills: list[Skill] = []
    for dir_name in sorted(tree):
        files = tree[dir_name]
        skill_md = files.get("SKILL.md")
        if skill_md is None:
            continue
        try:
            frontmatter = parse_frontmatter(skill_md.decode("utf-8"))
        except UnicodeDecodeError:
            # error-reporting: log-only — not text; the warning below names the skill.
            frontmatter = None
        if frontmatter is None or frontmatter["name"] != dir_name or not _NAME_RE.match(dir_name) or len(dir_name) > 64:
            logger.warning("[skills] %s left out: SKILL.md frontmatter is missing, invalid or misnamed", dir_name)
            continue
        if (
            len(files) > _MAX_FILES
            or any(len(b) > _MAX_FILE_BYTES for b in files.values())
            or sum(len(b) for b in files.values()) > _MAX_SKILL_BYTES
        ):
            logger.warning("[skills] %s left out: over the per-skill size limits", dir_name)
            continue
        ordered = ["SKILL.md", *sorted(p for p in files if p != "SKILL.md")]
        skills.append(
            Skill(
                name=dir_name,
                frontmatter=frontmatter,
                files=tuple(
                    SkillFile(
                        uri=f"skill://{dir_name}/{path}",
                        data=files[path],
                        mime_type=_TEXT_TYPES.get(PurePosixPath(path).suffix.lower(), "application/octet-stream"),
                    )
                    for path in ordered
                ),
            )
        )
    return Catalog(skills=tuple(skills))


def tree_from_tarball(archive: bytes) -> dict[str, dict[str, bytes]]:
    """`skills/<dir>/<path>` files from a GitHub tarball, regular files only."""
    tree: dict[str, dict[str, bytes]] = {}
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for member in tar:
            if not member.isfile():
                continue
            # GitHub wraps everything in one `<repo>-<ref>/` folder.
            parts = PurePosixPath(member.name).parts[1:]
            if len(parts) < 3 or parts[0] != SKILLS_DIR or any(p in ("", ".", "..") for p in parts):
                continue
            if any(p.startswith(".") for p in parts[1:]):
                continue
            extracted = tar.extractfile(member)
            if extracted is None:
                continue
            tree.setdefault(parts[1], {})["/".join(parts[2:])] = extracted.read()
    return tree


# ---------------------------------------------------------------------------
# Fetching, cached per process
# ---------------------------------------------------------------------------

Fetcher = Callable[[], Awaitable[bytes]]


async def _download() -> bytes:
    async with httpx.AsyncClient(timeout=_FETCH_TIMEOUT_S, follow_redirects=True) as client:
        async with client.stream("GET", SOURCE_URL) as response:
            response.raise_for_status()
            body = bytearray()
            async for chunk in response.aiter_bytes():
                body.extend(chunk)
                if len(body) > _MAX_ARCHIVE_BYTES:
                    raise ValueError("skills archive is larger than expected")
            return bytes(body)


class CatalogCache:
    def __init__(self, fetch: Fetcher = _download, clock: Callable[[], float] = time.monotonic) -> None:
        self._fetch = fetch
        self._clock = clock
        self._catalog: Catalog | None = None
        self._next_refresh = 0.0
        self._lock = asyncio.Lock()

    async def get(self) -> Catalog:
        if self._clock() < self._next_refresh:
            return self._catalog or EMPTY
        async with self._lock:
            if self._clock() < self._next_refresh:
                return self._catalog or EMPTY
            try:
                catalog = build_catalog(tree_from_tarball(await self._fetch()))
            except Exception as exc:
                # error-reporting: log-only — a third-party fetch (GitHub); the last good copy, or none, is served and the next try waits _RETRY_S.
                logger.warning("[skills] could not refresh skills from GitHub: %s", exc)
                self._next_refresh = self._clock() + _RETRY_S
                return self._catalog or EMPTY
            self._catalog = catalog
            self._next_refresh = self._clock() + _TTL_S
            return catalog


cache = CatalogCache()


# ---------------------------------------------------------------------------
# Protocol surface
# ---------------------------------------------------------------------------


class GetSkillParams(RequestParams):
    uri: str


def _cache_hints() -> dict[str, Any]:
    # The same skills for every user, so shared caches may keep them.
    return {"ttlMs": _TTL_S * 1000, "cacheScope": "public"}


class SkillsExtension(Extension):
    """`skills/list` and `skills/get`, on 2026-07-28 connections only. No `directoryRead`."""

    identifier = EXTENSION_ID

    def __init__(self, catalog_cache: CatalogCache | None = None) -> None:
        self._cache = catalog_cache or cache

    def methods(self) -> Sequence[MethodBinding]:
        return (
            MethodBinding("skills/list", PaginatedRequestParams, self._list, protocol_versions=_MODERN),
            MethodBinding("skills/get", GetSkillParams, self._get, protocol_versions=_MODERN),
        )

    async def _list(self, ctx: Any, params: PaginatedRequestParams) -> dict[str, Any]:
        catalog = await self._cache.get()
        # Eleven skills: one page, no cursor.
        return {"resultType": "complete", "skills": [s.entry() for s in catalog.skills], **_cache_hints()}

    async def _get(self, ctx: Any, params: GetSkillParams) -> dict[str, Any]:
        skill = (await self._cache.get()).by_uri(params.uri)
        if skill is None:
            raise MCPError(code=INVALID_PARAMS, message=f"No skill is served at {params.uri}")
        return {"resultType": "complete", "skill": skill.entry(), **_cache_hints()}

    def resource_reader(self) -> Callable[[Any, Any], Awaitable[Any]]:
        """Middleware answering `resources/read` of a served `skill://` file.

        A middleware rather than registered resources: the files change when the
        repo does, and registered resources would also appear in
        `resources/list` for every client, which the extension does not need.
        Anything else, an unknown `skill://` URI included, goes on to the SDK,
        which answers it as it always has.
        """

        async def read_skill_file(ctx: Any, call_next: Callable[[Any], Awaitable[Any]]) -> Any:
            if ctx.method != "resources/read" or ctx.protocol_version not in _MODERN:
                return await call_next(ctx)
            uri = (ctx.params or {}).get("uri")
            if not isinstance(uri, str) or not uri.startswith("skill://"):
                return await call_next(ctx)
            found = (await self._cache.get()).file(uri)
            if found is None:
                return await call_next(ctx)
            try:
                content: TextResourceContents | BlobResourceContents = TextResourceContents(
                    uri=uri, text=found.data.decode("utf-8"), mime_type=found.mime_type
                )
            except UnicodeDecodeError:
                # error-reporting: log-only — a binary file is served as a blob, which is what it is.
                content = BlobResourceContents(
                    uri=uri, blob=base64.b64encode(found.data).decode(), mime_type=found.mime_type
                )
            return ReadResourceResult(contents=[content], ttl_ms=_TTL_S * 1000, cache_scope="public")

        return read_skill_file


def extensions() -> list[Extension]:
    """What `MCPServer(extensions=...)` gets: the skills extension when enabled."""
    return [SkillsExtension()] if skills_enabled() else []


def install(server: Any, applied: Sequence[Extension]) -> None:
    """Add the `skill://` reader for an applied `SkillsExtension`, if any."""
    for extension in applied:
        if isinstance(extension, SkillsExtension):
            server.middleware.append(extension.resource_reader())
