"""Every `except` handler either reports its failure or says why it does not.

The Python twin of `test/unit/catch-coverage.test.ts`, and it exists for the same
reason: the bug is an absence, and an absence is invisible to a behaviour test.

Three of the rules below are specific to how `app/analytics/errors.py` works, and
each of them encodes a failure that has already happened here:

* `PostHogErrorHandler` is installed at ``level=ERROR``, so
  ``logger.warning(..., exc_info=True)`` is dropped by ``callHandlers`` before
  ``emit`` ever runs. Four handlers in ``app/storage/firebase_storage.py`` are
  written that way. They read as instrumented and report nothing.
* The handler is attached to the ``app`` logger, so a module with no
  ``logging.getLogger`` cannot report at all, no matter what it writes.
* ``app/analytics/**`` is the reporter. Logging an exception from inside it is
  the recursion the handler's re-entrancy flag exists to stop, so it is exempt
  from the reporting rule — but still has to carry the marker, so the exemption
  stays visible in the source rather than living only here.

Unlike the TypeScript gate, this one has no baseline: all 94 handlers in the
service were classified on 2026-08-12, so it asserts unconditionally. Anything
new has to be classified in the same commit that introduces it.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

APP_DIR = Path(__file__).resolve().parent.parent / "app"
REPO_ROOT = Path(__file__).resolve().parent.parent

#: Calls that count as reporting the failure.
REPORTERS = {"exception", "report_error", "capture_exception", "capture_exception_async"}

OPT_OUT_MARKER = "error-reporting: log-only"
MIN_REASON_LENGTH = 12

#: Generated boilerplate that says nothing. See the TypeScript twin — the same
#: script produced these, and an audit found the largest were simply false.
BANNED_REASONS = (
    "a recoverable step; the ui falls back to the path below",
    "a background best-effort call; the ui does not depend on its result",
    "a recoverable step inside the oauth flow; the branch below handles the failure",
    "a recoverable step; the fallback below is the designed path",
    "an unformattable date falls back to the raw value",
    "browser storage or clipboard access is permission-gated and best-effort",
)

#: Exempt from the reporting rule (it *is* the reporter), not from the marker.
REPORTER_PACKAGE = "app/analytics/"

#: Levels that the ERROR-level handler never sees.
SUB_ERROR_LEVELS = {"warning", "warn", "info", "debug"}


class _Handler:
    __slots__ = ("path", "lineno", "key", "reason")

    def __init__(self, path: str, lineno: int, key: str, reason: str) -> None:
        self.path = path
        self.lineno = lineno
        self.key = key
        self.reason = reason

    @property
    def compliant(self) -> bool:
        return self.reason not in {"none", "sub_error_exc_info", "no_logger"}


def _enclosing_name(node: ast.AST, parents: dict[ast.AST, ast.AST]) -> str:
    """Nearest enclosing def/class, used to key the baseline.

    Keyed on the declaration rather than on the line number: line numbers move
    whenever anything above them changes, which would make the baseline go stale
    on edits unrelated to error reporting and conflict on every branch.
    """
    current = parents.get(node)
    while current is not None:
        if isinstance(current, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            return current.name
        current = parents.get(current)
    return "<module>"


def _iter_calls(node: ast.AST):
    """Calls inside a handler, not descending into a nested `except`.

    A nested handler is its own site; letting its report satisfy the outer one
    would mean an inner `try` covers for a failure it never saw.
    """
    for child in ast.iter_child_nodes(node):
        if isinstance(child, ast.ExceptHandler):
            continue
        if isinstance(child, ast.Call):
            yield child
        yield from _iter_calls(child)


def _call_name(call: ast.Call) -> str | None:
    func = call.func
    if isinstance(func, ast.Attribute):
        return func.attr
    if isinstance(func, ast.Name):
        return func.id
    return None


def _has_exc_info(call: ast.Call) -> bool:
    return any(
        kw.arg == "exc_info" and not (isinstance(kw.value, ast.Constant) and kw.value.value is False)
        for kw in call.keywords
    )


def _reraises(handler: ast.ExceptHandler) -> bool:
    """A `raise` that propagates out of this handler.

    Compliant because the exception keeps travelling — the FastAPI handler, the
    MCP middleware, or `_reporting_wrapper` will file it. Nested functions are not
    crossed: a raise inside a closure defined in the handler does not propagate.
    """
    def walk(node: ast.AST) -> bool:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ExceptHandler)):
                continue
            # A nested `try` catches its own raises, so a `raise` inside one does
            # NOT propagate out of this handler. Counting it would let
            # `try: raise / except: pass` inside a handler read as "the error
            # keeps travelling" while swallowing everything — the same bypass the
            # TypeScript analyzer had.
            if isinstance(child, ast.Try):
                if child.finalbody and any(walk(stmt) for stmt in child.finalbody):
                    return True
                continue
            if isinstance(child, ast.Raise):
                return True
            if walk(child):
                return True
        return False

    return walk(handler)


def _header_text(handler: ast.ExceptHandler, lines: list[str]) -> str:
    """Source between `except` and the first statement of the body.

    `ast` discards comments, so the marker has to be read off the raw source. The
    region is scoped to the handler header on purpose: a whole-file search would
    let one opt-out anywhere in a module exempt every handler in it.
    """
    start = handler.lineno - 1
    end = handler.body[0].lineno - 1 if handler.body else handler.lineno
    return "\n".join(lines[start : end + 1])


def _opted_out(handler: ast.ExceptHandler, lines: list[str]) -> bool:
    header = _header_text(handler, lines)
    marker_at = header.find(OPT_OUT_MARKER)
    if marker_at == -1:
        return False

    after = header[marker_at + len(OPT_OUT_MARKER) :]
    # The dash must be on the marker's OWN line. Scanning the whole header for
    # any hyphen meant a bare marker followed by an unrelated comment containing
    # a hyphenated word counted as a reason.
    marker_line, _, remainder = after.partition("\n")
    dash_at = next((i for i, c in enumerate(marker_line) if c in "—-"), None)
    if dash_at is None:
        return False

    reason = " ".join(
        (marker_line[dash_at + 1 :] + " " + remainder.replace("#", " ")).split()
    )
    if len(reason) < MIN_REASON_LENGTH:
        return False

    normalized = reason.lower()
    return not any(normalized.startswith(b[:45]) for b in BANNED_REASONS)


def _classify(handler: ast.ExceptHandler, lines: list[str], has_logger: bool, rel: str) -> str:
    exempt_from_reporting = rel.startswith(REPORTER_PACKAGE)

    sub_error_with_exc_info = False
    for call in _iter_calls(handler):
        name = _call_name(call)
        if name is None:
            continue
        # `logger.exception` and the explicit report helpers both qualify.
        if not exempt_from_reporting and name in REPORTERS:
            return "reports"
        if name in SUB_ERROR_LEVELS and _has_exc_info(call):
            sub_error_with_exc_info = True
        if name == "error" and _has_exc_info(call) and not exempt_from_reporting:
            return "reports"

    if _opted_out(handler, lines):
        return "opt-out"
    if _reraises(handler):
        return "reraises"
    if sub_error_with_exc_info:
        # Reads as instrumented, reports nothing. Called out separately so the
        # failure message can say why rather than just "not covered".
        return "sub_error_exc_info"
    if not has_logger:
        return "no_logger"
    return "none"


def _collect() -> list[_Handler]:
    found: list[_Handler] = []

    for path in sorted(APP_DIR.rglob("*.py")):
        if "__pycache__" in path.parts:
            continue
        source = path.read_text(encoding="utf8")
        lines = source.splitlines()
        rel = path.relative_to(REPO_ROOT).as_posix()
        tree = ast.parse(source, filename=str(path))

        has_logger = "logging.getLogger" in source

        parents: dict[ast.AST, ast.AST] = {}
        for node in ast.walk(tree):
            for child in ast.iter_child_nodes(node):
                parents[child] = node

        ordinals: dict[str, int] = {}
        for node in ast.walk(tree):
            if not isinstance(node, ast.ExceptHandler):
                continue
            scope = _enclosing_name(node, parents)
            ordinal = ordinals.get(scope, 0)
            ordinals[scope] = ordinal + 1
            found.append(
                _Handler(
                    path=rel,
                    lineno=node.lineno,
                    key=f"{rel}::{scope}::{ordinal}",
                    reason=_classify(node, lines, has_logger, rel),
                )
            )

    return found


HANDLERS = _collect()
UNCLASSIFIED = [h for h in HANDLERS if not h.compliant]

_FIX_HINT = {
    "sub_error_exc_info": (
        "exc_info on a WARNING/INFO record is dropped by "
        "PostHogErrorHandler(level=ERROR) — this looks covered and is not. "
        "Either promote it to logger.exception(...), or drop the misleading "
        "exc_info and add the log-only marker."
    ),
    "no_logger": (
        "this module has no logging.getLogger, so the handler cannot report "
        "at all. Add `logger = logging.getLogger(__name__)` and classify."
    ),
    "none": (
        "decide the tier (see CLAUDE.md), then use logger.exception(...) / "
        "report_error(...), re-raise, or add the log-only marker."
    ),
}


#: Minimum handlers expected per package, checked separately.
#:
#: A single total was not a guard: `APP_DIR.rglob` returns an EMPTY iterator for
#: a missing directory rather than raising, so `len(HANDLERS) > 50` against an
#: actual 94 meant nearly half the tree could vanish from the walk and the gate
#: would still pass. Per-package minimums make a vanished package fail.
PACKAGE_MINIMUMS = {
    "app/mcp/": 35,
    "app/storage/": 15,
    "app/analytics/": 5,
    "app/firestore/": 5,
    "app/oauth/": 3,
}


def test_finds_handlers() -> None:
    """A silently empty walk would make every assertion here vacuous."""
    assert len(HANDLERS) > 50


@pytest.mark.parametrize(("package", "minimum"), sorted(PACKAGE_MINIMUMS.items()))
def test_still_walks_each_package(package: str, minimum: int) -> None:
    found = sum(1 for h in HANDLERS if h.path.startswith(package))
    assert found >= minimum, f"{package} yielded {found} handlers, expected >= {minimum}"


def test_no_duplicate_keys() -> None:
    keys = [h.key for h in HANDLERS]
    assert len(keys) == len(set(keys))


@pytest.mark.parametrize("handler", UNCLASSIFIED, ids=lambda h: f"{h.path}:{h.lineno}")
def test_every_handler_reports_or_opts_out(handler: _Handler) -> None:
    pytest.fail(
        f"{handler.path}:{handler.lineno} is not covered ({handler.reason}).\n"
        f"{_FIX_HINT.get(handler.reason, _FIX_HINT['none'])}"
    )


def test_the_classifier_still_discriminates() -> None:
    """Guards the shape of the assertion above, not its content.

    An empty `parametrize` list produces a SKIPPED test, not a passing one — so
    if `_classify` regressed to returning "opt-out" unconditionally, the suite
    would report green with nothing actually checked. Assert that the classifier
    still puts handlers in more than one bucket.
    """
    reasons = {h.reason for h in HANDLERS}
    assert len(reasons) >= 3, f"classifier collapsed to {reasons}"
    assert sum(1 for h in HANDLERS if h.reason == "reports") > 20
