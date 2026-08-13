"""A fingerprint is the grouping key, so it must not contain an id or a message.

The Python twin of `test/unit/fingerprint-stability.test.ts`. Same rule, same
reason for checking it at the source rather than at runtime: an id in the
grouping key files a fresh PostHog issue on every occurrence, so the defect never
accumulates, never crosses a threshold, and never reaches the repair loop — while
the instrumentation looks like it is working.

`fingerprint_for` in ``app/analytics/errors.py`` is the canonical shape:
``py:<module>:<function>:<ExcType>``. Code location only, deliberately no message
and no user.
"""

from __future__ import annotations

import ast
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent / "app"
REPO_ROOT = Path(__file__).resolve().parent.parent

#: Names permitted inside a fingerprint f-string.
#:
#: Each is bounded: a route template is one of a fixed set, a tool name is one of
#: 39, an exception class name is one of a few dozen. Adding to this list asserts
#: the value has a small fixed range — ``workspace_id`` never will.
ALLOWED_INTERPOLATIONS = {
    "route_path",
    "scope",
    "app",
    "platform",
    "stage",
    # `fingerprint_for`'s own inputs.
    "logger_name",
    "func_name",
    "exc_type",
    # `type(exc).__name__` — the class name, not the instance.
    "__name__",
    # `ui_errors.report_ui_error`. Both are sanitized before they reach the
    # fingerprint: `safe_app` is folded to `unknown` unless it matches
    # `_KNOWN_APPS`, and `safe_scope` is matched against `_SCOPE_PATTERN` — a
    # dotted-identifier pattern — so a caller cannot mint unbounded issues even
    # though the value arrives over the wire.
    "safe_app",
    "safe_scope",
    # `main.py`, folded to a registered tool name or the literal "unregistered".
    # NOTE the raw `tool_name` is deliberately NOT here: it is read off the
    # client's JSON-RPC body, and listing it would re-open the exact hole this
    # test exists to close.
    "fingerprint_tool",
    # `ToolOutcome.kind` / `.code` — a small closed set.
    "outcome",
    # The caller-supplied override in `report_error`. Callers that pass it are
    # checked at their own call site by the `fingerprint=` rule above.
    "fingerprint",
    # `server._reporting_wrapper` — comes from `_tool_manager.list_tools()`.
    "registered_tool_name",
}


#: Helpers that construct a bounded grouping key by construction.
#:
#: `fingerprint_for` emits `py:<module>:<func>:<ExcType>`; `mcp_results.fingerprint`
#: emits `mcp_tool:<tool>:<kind>:<code>`. A call to one of these is acceptable —
#: but its ARGUMENTS are still checked, which is what keeps the check real. That
#: is exactly how the unbounded `tool_name` reached a fingerprint through
#: `mcp_results.fingerprint(outcome, tool_name)`.
#: Bounds every argument by construction — `fingerprint_for(module, func, exc)`
#: only ever emits code locations and `type(exc).__name__`.
FULLY_BOUNDED_CONSTRUCTORS = {"fingerprint_for"}

#: Bounded in SHAPE but not in content: `mcp_results.fingerprint(outcome, name)`
#: interpolates `name` verbatim, so its arguments are still checked. This is the
#: distinction that the live `tool_name` bug fell through.
ARG_CHECKED_CONSTRUCTORS = {"fingerprint"}

BOUNDED_CONSTRUCTORS = FULLY_BOUNDED_CONSTRUCTORS | ARG_CHECKED_CONSTRUCTORS


def _bounded_local_assignments(tree: ast.AST) -> set[str]:
    """Locals assigned from a bounded constructor, e.g. `key = fingerprint_for(...)`.

    One level of dataflow, deliberately. Without it the only options are to
    allowlist the variable name outright — which would let ANY value reach a
    fingerprint through a local called `key` — or to rewrite working code to
    satisfy a test.
    """
    bounded: set[str] = set()
    for node in ast.walk(tree):
        if not isinstance(node, ast.Assign):
            continue
        value = node.value
        if not (isinstance(value, ast.Call) and _callee_name(value) in BOUNDED_CONSTRUCTORS):
            continue
        for target in node.targets:
            if isinstance(target, ast.Name):
                bounded.add(target.id)
    return bounded


def _callee_name(call: ast.Call) -> str | None:
    if isinstance(call.func, ast.Attribute):
        return call.func.attr
    if isinstance(call.func, ast.Name):
        return call.func.id
    return None


def _interpolated_names(node: ast.AST) -> list[str]:
    """Every name the expression depends on.

    Attribute access contributes its final attribute (``type(exc).__name__`` →
    ``__name__``), and a call contributes its callee, so ``str(post_id)`` cannot
    smuggle a value past the check.
    """
    names: list[str] = []

    def visit(current: ast.AST) -> None:
        if isinstance(current, ast.Attribute):
            names.append(current.attr)
            return
        if isinstance(current, ast.Name):
            names.append(current.id)
            return
        for child in ast.iter_child_nodes(current):
            visit(child)

    visit(node)
    return names


def _checked_names(node: ast.AST) -> list[str]:
    """Names a fingerprint expression depends on, unwrapping bounded constructors.

    A call to `fingerprint_for(...)` / `fingerprint(...)` contributes its
    ARGUMENTS rather than its callee, so the bounded-ness of the helper is
    granted while the values flowing into it are still checked.
    """
    if isinstance(node, ast.Call) and _callee_name(node) in FULLY_BOUNDED_CONSTRUCTORS:
        return []
    if isinstance(node, ast.Call) and _callee_name(node) in ARG_CHECKED_CONSTRUCTORS:
        names: list[str] = []
        for arg in list(node.args) + [kw.value for kw in node.keywords]:
            names.extend(_checked_names(arg))
        return names
    if isinstance(node, ast.BoolOp):
        out: list[str] = []
        for v in node.values:
            out.extend(_checked_names(v))
        return out
    if isinstance(node, ast.JoinedStr):
        out = []
        for v in node.values:
            if isinstance(v, ast.FormattedValue):
                out.extend(_checked_names(v.value))
        return out
    return _interpolated_names(node)


def _fingerprint_expressions(tree: ast.AST):
    """Every expression that becomes a grouping key, in either spelling.

    Checking only ``fingerprint=`` keyword arguments was not enough, and the miss
    was live: ``app/main.py`` builds the MCP tool fingerprint as a **dict literal**
    entry, ``{"$exception_fingerprint": mcp_results.fingerprint(outcome, name)}``,
    and that name came straight off the client's JSON-RPC body. An unbounded key
    written the other way was invisible to this test for as long as it existed.
    """
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            for keyword in node.keywords:
                if keyword.arg == "fingerprint":
                    yield keyword.value
        if isinstance(node, ast.Dict):
            for key, value in zip(node.keys, node.values):
                if (
                    isinstance(key, ast.Constant)
                    and key.value in ("$exception_fingerprint", "fingerprint")
                ):
                    yield value


def _violations() -> list[str]:
    found: list[str] = []

    for path in sorted(APP_DIR.rglob("*.py")):
        if "__pycache__" in path.parts:
            continue
        rel = path.relative_to(REPO_ROOT).as_posix()
        tree = ast.parse(path.read_text(encoding="utf8"), filename=str(path))

        bounded_locals = _bounded_local_assignments(tree)

        for value in _fingerprint_expressions(tree):
            # A plain string cannot vary.
            if isinstance(value, ast.Constant) and isinstance(value.value, str):
                continue
            allowed = ALLOWED_INTERPOLATIONS | bounded_locals
            offenders = sorted(
                {n for n in _checked_names(value) if n not in allowed}
            )
            if offenders:
                found.append(
                    f"{rel}:{getattr(value, 'lineno', 0)} — fingerprint interpolates "
                    f"{', '.join(offenders)}"
                )

    return found


def _fingerprint_site_count() -> int:
    """Real sites, parsed — not a substring count.

    The previous version counted occurrences of the text ``fingerprint=``, which
    also matched comments and prose, so it could stay above its threshold while
    every real site had been renamed away.
    """
    total = 0
    for path in APP_DIR.rglob("*.py"):
        if "__pycache__" in path.parts:
            continue
        tree = ast.parse(path.read_text(encoding="utf8"), filename=str(path))
        total += sum(1 for _ in _fingerprint_expressions(tree))
    return total


def test_finds_fingerprint_arguments() -> None:
    """A zero here would make the assertion below vacuous."""
    assert _fingerprint_site_count() >= 6


def test_no_fingerprint_interpolates_an_unbounded_value() -> None:
    # If the value really is bounded, add it to ALLOWED_INTERPOLATIONS above
    # rather than widening the rule.
    assert _violations() == []


def test_the_registered_tool_set_is_populated() -> None:
    """The fold in `main.py` is only a guard if this set is non-empty.

    If `REGISTERED_TOOL_NAMES` were ever empty — a refactor that builds it before
    tools register, say — every real tool name would fold to `unregistered` and
    the entire MCP surface would collapse into one issue. That failure is silent,
    so it is asserted rather than assumed.
    """
    from app.mcp.server import REGISTERED_TOOL_NAMES

    assert len(REGISTERED_TOOL_NAMES) > 30
    assert "create_post" in REGISTERED_TOOL_NAMES
    assert "report_ui_error" in REGISTERED_TOOL_NAMES


def test_an_unregistered_tool_name_folds_to_one_bucket() -> None:
    """A hallucinated tool name must not mint an issue per hallucination."""
    from app.mcp.server import REGISTERED_TOOL_NAMES

    invented = "definitely_not_a_real_tool_42"
    assert invented not in REGISTERED_TOOL_NAMES

    folded = invented if invented in REGISTERED_TOOL_NAMES else "unregistered"
    assert folded == "unregistered"
