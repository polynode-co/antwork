"""A pin's destination link, settable over MCP like its title.

Users tried `platform_options: {"link": ...}` and were
refused as an unknown setting: a pin could not link anywhere, which is most of
why people pin.
"""

from app.analytics.mcp_results import ToolOutcome
from app.mcp import platform_options


def test_the_card_offers_it():
    assert "link" in [f["key"] for f in platform_options.fields_for("pinterest")]


def test_refusals_the_model_recovers_from_are_expected():
    assert ToolOutcome(ok=False, code="unknown_pinterest_board").expected
    assert ToolOutcome(ok=False, code="media_not_in_library").expected
    assert ToolOutcome(
        ok=False, message="Unknown pinterest setting 'colour'. Valid settings: link, newBoardName, pinTitle."
    ).expected
