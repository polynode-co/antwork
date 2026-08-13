"""Error reports from the MCP-App iframes.

The five iframes (post-card, calendar, media-gallery, posts-table,
connections-panel) had sixty-six ``catch`` blocks between them and no error
reporting of any kind — no PostHog, no ``window.onerror``, no boundary. For MCP
users that is the entire product surface, and it was completely dark.

**Why this is a tool and not an endpoint.** The obvious design is a ``/beacon``
route with a permissive CORS header. It cannot work. The host serves these
iframes under ``connect-src 'self'`` with an opaque origin, which matches
nothing — the comment at ``apps/_shared/post-card.ts`` records this, and it is
why the media picker already routes bytes through ``upload_media_inline``
instead of an upload endpoint. An image beacon dies on ``img-src`` for the same
reason. The postMessage bridge is the only egress the iframe has, so a report
has to arrive as a ``tools/call`` like any other.

The cost is one more entry in the tool list the model reads every session. It is
mitigated the same way ``upload_media_inline`` mitigates it: a ``from_ui_bridge``
argument the LLM has no reason to set, so a stray model call is a no-op rather
than a fabricated issue.

Fingerprints are built **here**, from the ``app`` and ``scope`` arguments, never
from the message the iframe sent. A caller-supplied grouping key is a caller-
supplied way to file a new issue per occurrence, and the whole value of an issue
is that it accumulates.
"""

from __future__ import annotations

import logging
import re

from app.analytics import errors

logger = logging.getLogger(__name__)

#: Iframes we accept reports from — the five MCP apps, and nothing else. An
#: unknown value folds to `unknown` rather than being trusted into a
#: fingerprint, so a malformed or hostile `app` cannot mint unbounded issues.
#:
#: These are the `AppSlug` values in `apps/_shared/ui-bridge.ts`, and they must
#: stay in step: the first version of this set also listed the shared modules
#: (`post-card`, `workspace-header`, `lightbox`, `ui-bridge`) while the client
#: was sending display names like "Antwork Calendar", so **every** report folded
#: to `unknown` and the per-app dimension never worked once.
#:
#: The shared modules are not apps. A failure inside `post-card` while it is
#: mounted in the calendar reports `app="calendar"`, `scope="post_card.…"`,
#: which is the more useful pair anyway.
_KNOWN_APPS = frozenset(
    {
        "calendar",
        "posts-table",
        "media-gallery",
        "connections-panel",
        "post-preview",
    }
)

#: Cap on the free-text fields. Stack traces from a minified bundle are long and
#: mostly noise; the `scope` is what makes the issue actionable.
_MAX_MESSAGE = 300
_MAX_STACK = 4000
_MAX_SCOPE = 80

#: A scope has to look like the dotted identifiers the call sites use
#: (``post_card.attach_media``). Truncation alone is not enough: the value
#: arrives over the wire, and anything reaching a fingerprint must be bounded by
#: shape rather than by length, or a caller could file a fresh issue per
#: occurrence — the exact failure the fingerprint rule exists to prevent.
_SCOPE_PATTERN = re.compile(r"^[a-z0-9_]+(\.[a-z0-9_]+)*$")


class UiError(Exception):
    """Carries an iframe failure into PostHog as a real exception type.

    Named rather than generic so an issue's title reads ``UiError`` and not
    ``Exception``, which is the difference between a triageable list and a wall
    of identical rows.
    """


def _one_line(value: str | None, limit: int) -> str:
    """Collapse to a single trimmed line. Used for anything that reaches a
    fingerprint or an issue title, where a newline would break the rendering."""
    if not value:
        return ""
    return " ".join(value.split())[:limit]


def report_ui_error(
    *,
    message: str,
    scope: str,
    app: str,
    stack: str | None = None,
    user_id: str | None = None,
    suppressed_since_last: int = 0,
) -> None:
    """File an ``$exception`` for a failure inside an MCP-App iframe.

    ``scope`` is the grouping key and the only genuinely actionable field. These
    bundles are built with ``viteSingleFile`` and minified, and the opaque
    origin makes a ``sourceMappingURL`` unresolvable even if one were emitted,
    so the frames name single letters. A hand-written dotted scope
    (``post_card.attach_media``) is what tells whoever picks the issue up which
    call site failed.
    """
    safe_app = app if app in _KNOWN_APPS else "unknown"
    candidate_scope = _one_line(scope, _MAX_SCOPE)
    safe_scope = candidate_scope if _SCOPE_PATTERN.match(candidate_scope) else "unknown"
    safe_message = _one_line(message, _MAX_MESSAGE) or "(no message)"
    # Newlines kept: the stack is carried as a property for a human to read,
    # not folded into the title or the grouping key.
    safe_stack = (stack or "")[:_MAX_STACK]

    exception = UiError(f"{safe_app}: {safe_message}")

    errors.report_error(
        exception,
        f"mcp.app.{safe_app}",
        distinct_id=user_id,
        fingerprint=f"mcp_app:{safe_app}:{safe_scope}",
        surface="mcp_app",
        app=safe_app,
        ui_scope=safe_scope,
        browser_stack=safe_stack,
        # How many occurrences the iframe's own per-scope budget dropped since
        # the last one it let through. Mirrors the property the Python bridge
        # attaches, so occurrence counts stay comparable across surfaces.
        suppressed_since_last=max(0, int(suppressed_since_last)),
    )
    logger.info("[mcp-app] reported %s error in %s", safe_app, safe_scope)
