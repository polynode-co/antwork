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
    "tool_name",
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
    # `_KNOWN_APPS`, and `safe_scope` is matched against `_KNOWN_SCOPE` — a
    # dotted-identifier pattern — so a caller cannot mint unbounded issues even
    # though the value arrives over the wire.
    "safe_app",
    "safe_scope",
}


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


def _violations() -> list[str]:
    found: list[str] = []

    for path in sorted(APP_DIR.rglob("*.py")):
        if "__pycache__" in path.parts:
            continue
        rel = path.relative_to(REPO_ROOT).as_posix()
        tree = ast.parse(path.read_text(encoding="utf8"), filename=str(path))

        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            for keyword in node.keywords:
                if keyword.arg != "fingerprint":
                    continue
                value = keyword.value
                # A plain string cannot vary.
                if isinstance(value, ast.Constant) and isinstance(value.value, str):
                    continue
                offenders = sorted(
                    {n for n in _interpolated_names(value) if n not in ALLOWED_INTERPOLATIONS}
                )
                if offenders:
                    found.append(
                        f"{rel}:{node.lineno} — fingerprint interpolates {', '.join(offenders)}"
                    )

    return found


def _fingerprint_kwarg_count() -> int:
    return sum(
        1
        for path in APP_DIR.rglob("*.py")
        if "__pycache__" not in path.parts
        for _ in range(path.read_text(encoding="utf8").count("fingerprint="))
    )


def test_finds_fingerprint_arguments() -> None:
    """A zero here would make the assertion below vacuous."""
    assert _fingerprint_kwarg_count() > 2


def test_no_fingerprint_interpolates_an_unbounded_value() -> None:
    # If the value really is bounded, add it to ALLOWED_INTERPOLATIONS above
    # rather than widening the rule.
    assert _violations() == []
