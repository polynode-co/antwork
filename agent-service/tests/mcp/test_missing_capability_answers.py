"""`get_more_tools` answers (#2638): asks the networks' APIs cannot do hear where to do them by hand."""

import pytest

from app.mcp.missing_capability_answers import answer_for

# Asks in the shape the AIs send them (paraphrased).
CASES = [
    ("Add a song from the network's in-app music library to a Reel", "add music"),
    ("Put a link sticker on an Instagram story", "link sticker"),
    ("Update the Instagram bio", "edit a profile"),
    ("boosting a post with a WhatsApp button", "paid advertising"),
    ("boosting a post with a WhatsApp button", "WhatsApp button on a post"),
    ("Read and answer comments and DMs", "direct messages"),
    ("Subscribe to routine.due events for a routine", "own_scheduler"),
    ("Edit the title of a published YouTube video and add SRT captions", "YouTube Studio"),
]


@pytest.mark.parametrize(("ask", "expected"), CASES)
def test_known_asks_name_the_way_by_hand(ask, expected):
    text = answer_for(ask)
    assert expected in text
    assert "Say so plainly" in text


def test_anything_else_gets_the_plain_fallback():
    for ask in ("Bulk-delete every draft older than a week", "Change my Antwork subscription plan", None, 42, ""):
        assert answer_for(ask).startswith("No Antwork tool does this today")


def test_at_most_three_topics():
    ask = "story link sticker, bio, boost, whatsapp, dm, music"
    assert sum(phrase in answer_for(ask) for phrase in ("add music", "link sticker", "edit a profile", "paid advertising", "WhatsApp button on a post", "direct messages")) == 3
