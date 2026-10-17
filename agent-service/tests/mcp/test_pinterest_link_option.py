"""A pin's destination link, settable over MCP like its title.

Users tried `platform_options: {"link": ...}` and were
refused as an unknown setting: a pin could not link anywhere, which is most of
why people pin.
"""

from app.analytics.mcp_results import ToolOutcome
from app.mcp import platform_options


def test_a_link_is_stored_trimmed():
    assert platform_options.normalize("pinterest", {"link": "  https://example.com/recipe "}) == {
        "patch": {"link": "https://example.com/recipe"}
    }


def test_title_and_link_together():
    out = platform_options.normalize("pinterest", {"pinTitle": "Loaf", "link": "https://example.com"})
    assert out == {"patch": {"pinTitle": "Loaf", "link": "https://example.com"}}


def test_an_empty_link_clears_it():
    assert platform_options.normalize("pinterest", {"link": "  "}) == {"patch": {"link": None}}


def test_not_a_web_address_is_refused():
    for bad in ["example.com", "ftp://example.com/x", "https://localhost/x", "javascript:alert(1)"]:
        assert "error" in platform_options.normalize("pinterest", {"link": bad}), bad


def test_over_pinterests_cap_is_refused():
    long = "https://example.com/" + "a" * 2048
    assert "limit is 2048" in platform_options.normalize("pinterest", {"link": long})["error"]


def test_the_card_offers_it():
    assert "link" in [f["key"] for f in platform_options.fields_for("pinterest")]


def test_refusals_the_model_recovers_from_are_expected():
    assert ToolOutcome(ok=False, code="unknown_pinterest_board").expected
    assert ToolOutcome(ok=False, code="media_not_in_library").expected
    assert ToolOutcome(
        ok=False, message="Unknown pinterest setting 'colour'. Valid settings: link, newBoardName, pinTitle."
    ).expected
