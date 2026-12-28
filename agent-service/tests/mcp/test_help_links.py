"""`helpUrl` on the MCP answers a person acts on (`app/mcp/help_links.py`).

That every URL lands on a section that exists is checked from the TypeScript
side (`test/unit/troubleshooting-links.test.ts`), which reads the messages.
"""

from app.mcp import help_links
from app.mcp.missing_capability_answers import answer_for

TS = "https://antwork.io/docs/troubleshooting"


def test_a_refusal_code_gets_its_section():
    out = help_links.attach({"error": "daily_cap_reached", "message": "Full."})
    assert out["helpUrl"] == f"{TS}/plan-limits#daily"
    out = help_links.attach({"error": "The file is too large to take from ChatGPT.", "code": "too_large"})
    assert out["helpUrl"] == f"{TS}/media#too-large"


def test_a_message_with_no_code_gets_its_section():
    out = help_links.attach({"error": "Google did not hand over the file: Drive asked for a sign-in."})
    assert out["helpUrl"] == f"{TS}/media#google-drive"
    out = help_links.attach({"error": "Post not found."})
    assert out["helpUrl"] == "https://antwork.io/docs/mcp/troubleshooting#post-not-found"


def test_comments_unsupported_reads_the_reason():
    out = help_links.attach({"error": "comments_unsupported", "reason": "linkedin_personal"})
    assert out["helpUrl"] == f"{TS}/comments#linkedin-personal"
    out = help_links.attach({"error": "comments_unsupported", "reason": "youtube_comments_scope"})
    assert out["helpUrl"] == f"{TS}/comments#not-yet"


def test_batch_rows_and_recent_failures_get_theirs():
    out = help_links.attach({
        "results": [{"postId": "a", "error": "tiktok_choices_needed"}, {"postId": "b", "status": "scheduled"}],
        "recentFailures": [{"postId": "c", "platform": "youtube", "advice": "Waiting for YouTube's daily upload allowance for Antwork to reset."}],
    })
    assert out["results"][0]["helpUrl"] == f"{TS}/post-failed#tiktok"
    assert "helpUrl" not in out["results"][1]
    assert out["recentFailures"][0]["helpUrl"] == f"{TS}/post-failed#youtube-allowance"


def test_success_and_existing_links_are_left_alone():
    assert help_links.attach({"post": {"id": "a"}, "scheduled": True}) == {"post": {"id": "a"}, "scheduled": True}
    assert help_links.attach({"error": "daily_cap_reached", "helpUrl": "x"})["helpUrl"] == "x"
    assert help_links.attach("text") == "text"


def test_post_failure_help_by_cause():
    assert help_links.post_failure_help("x", "monthly spend cap", "Antwork has reached its X posting limit for this month.") == f"{TS}/post-failed#x-monthly-limit"
    assert help_links.post_failure_help("linkedin", "401", "Reconnect your linkedin account.") == f"{TS}/account-disconnected#linkedin"
    assert help_links.post_failure_help("instagram", "", "Reconnect Instagram.") == f"{TS}/instagram-disconnected"
    assert help_links.post_failure_help("instagram", "", "Your connection is fine, so reconnecting will not help.") == f"{TS}/post-failed#instagram"
    assert help_links.post_failure_help("bluesky", "", "too large") == f"{TS}/post-failed#other-networks"


def test_find_other_options_answers_link_the_page():
    assert help_links.DOCS + "/mcp/troubleshooting#no-tool-for-that" in answer_for("something nobody has asked")
    assert "#no-tool-for-that" in answer_for("Read my Instagram DMs")
