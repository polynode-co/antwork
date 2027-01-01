"""`find_other_options` answers (#2638): asks the networks' APIs cannot do hear where to do them by hand."""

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
    for ask in ("Bulk-delete every draft older than a week", None, 42, ""):
        assert answer_for(ask).startswith("No Antwork tool does this today")


def test_at_most_three_topics():
    ask = "story link sticker, bio, boost, whatsapp, dm, music"
    assert sum(phrase in answer_for(ask) for phrase in ("add music", "link sticker", "edit a profile", "paid advertising", "WhatsApp button on a post", "direct messages")) == 3


# #3073: asks Antwork already answers, or must answer plainly (paraphrased);
# each gets its group's answer, never the fallback.
REAL_ASKS = [
    ("Attach a photo to an existing idea and edit its notes", "update_post(idea_id="),
    ("Rename an idea and change its notes", "update_post(idea_id="),
    ("Remove a photo from a draft post but keep it in the library", "attach_media(post_id="),
    ("Publish a list on X as a thread or one long post over 280 characters", "threadParts"),
    ("Post on X as a reply to an existing root tweet, as a thread", "threadParts"),
    ("Search recent public X conversations about a topic and draft replies", "source=\"search\""),
    ("Like posts on X", "Likes, follows"),
    ("Follow LinkedIn company pages from my profile", "Likes, follows"),
    ("Rewrite my LinkedIn headline and skills", "linkedin.com"),
    ("Find recruiters and jobs on LinkedIn", "linkedin.com"),
    ("Add another person to the workspace", "Settings, Members"),
    ("Disconnect the TikTok account", "Connections, the account, Disconnect"),
    ("Quiero desconectar una página de Facebook y poner otra", "Connections, the account, Disconnect"),
    ("A post went to the wrong Facebook Page; fix the connection", "Connections, the account, Disconnect"),
    ("Choose which accounts stay active and reactivate a paused one", "chooseActiveUrl"),
    ("Store brand guidelines in the workspace", "custom instructions"),
    ("Generate a TikTok video with an animated avatar and voiceover", "does not make or edit images or videos"),
    ("Make quote graphics and schedule them", "does not make or edit images or videos"),
    ("Publish Facebook Reels", '"publishType": "reel"'),
    ("Auto-reply to Facebook comments without approval", "no unattended auto-reply"),
    ("Mark imported drafts as already published", "cannot mark posts as already published"),
    ("Get every photo on my Instagram profile", "nextCursor"),
    # #3366.
    ("List all my older TikTok videos with pagination", "cursor=<that nextCursor>"),
    ("Upload an image to Dropbox", "another app's job"),
    ("Read my GitHub activity", "another app's job"),
    ("Edit YouTube video titles and make playlists", "youtube_manage_unavailable"),
    ("Read my LinkedIn direct messages", "direct messages"),
    # #3367: comments on posts made outside Antwork.
    ("Read comments on Threads posts made directly in the app", "account_id="),
    ("Read comments on my own Instagram reels", "account_id="),
    ("Reply to comments on an X post made with another scheduler", "reply_to_comment(account_id="),
]


#3573: a TikTok sound, or the video sent to the app as a draft.
TIKTOK_APP_ASKS = [
    "Add a trending TikTok sound to a video, or send it to the TikTok app's inbox to add one there.",
    "Send a video to the TikTok app as a draft instead of publishing it.",
]


@pytest.mark.parametrize("ask", TIKTOK_APP_ASKS)
def test_tiktok_sound_asks_hear_the_send_to_app_choice(ask):
    text = answer_for(ask)
    assert 'tiktok_settings={"sendToApp": true}' in text
    # Its inbox is TikTok's, not a DM inbox.
    assert "direct messages" not in text


@pytest.mark.parametrize("ask", [
    "Post a photo carousel to TikTok",
    "Publicar varias fotos en TikTok",
])
def test_tiktok_photo_asks_hear_that_photo_posts_work(ask):
    text = answer_for(ask)
    assert "1 to 35 images" in text
    assert "not Duet or Stitch" in text


def test_a_dm_inbox_still_hears_about_direct_messages():
    assert "direct messages" in answer_for("Read my Instagram inbox")


# #3758: asks to make or edit video hear the next step, add_media.
VIDEO_MAKING_ASKS = [
    "Generate a full narrated video (voiceover, images, editing) for a YouTube channel every day",
    "Generate a realistic 9:16 AI video with a Spanish voiceover for a YouTube Short",
    "Make viral short clips for TikTok/Reels/Shorts: tools that cut, generate or edit video",
    "Convert an uploaded image to a short vertical MP4 for a TikTok draft",
    "Need a video editing tool to trim my recording",
    "Cut a long video into clips",
    "Text-to-video for an Instagram Reel",
]


@pytest.mark.parametrize("ask", VIDEO_MAKING_ASKS)
def test_video_making_asks_hear_to_make_the_file_then_add_media(ask):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert "does not make or edit images or videos" in text
    assert "add_media" in text
    assert "attach_to_post_ids" in text


def test_publishing_and_youtube_edits_do_not_hear_about_making_video():
    for ask in [
        "Create a post with a video for TikTok",
        "Publish my video as a Reel",
        "Edit YouTube video titles and make playlists",
        "Edit the title of a published YouTube video and add SRT captions",
        *(
            ask
            for ask, _expected in [*CASES, *REAL_ASKS]
            if _expected != "does not make or edit images or videos"
        ),
    ]:
        assert "does not make or edit" not in answer_for(ask), ask


@pytest.mark.parametrize(("ask", "expected"), REAL_ASKS)
def test_real_asks_hear_the_call_that_does_it(ask, expected):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert expected in text, text


def test_no_answer_promises_a_feature():
    from app.mcp.missing_capability_answers import _RULES

    for _patterns, answer in _RULES:
        assert "planned" not in answer and "coming soon" not in answer


# #3477: the REST API exists, so an ask for it hears where the key and docs are.
REST_API_ASKS = [
    "Is there a public REST API or an API key for my own app?",
    "Does Antwork offer API access so a script can schedule posts?",
    "I am building a custom dashboard for my social stats",
]


@pytest.mark.parametrize("ask", REST_API_ASKS)
def test_rest_api_asks_hear_the_api_its_key_and_docs(ask):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert "https://antwork.io/api/v1" in text
    assert "https://antwork.io/home?to=api-keys" in text
    assert "https://antwork.io/docs/api" in text


def test_unrelated_asks_do_not_hear_about_the_rest_api():
    for ask, _expected in [*CASES, *REAL_ASKS]:
        assert "REST API" not in answer_for(ask), ask


# #3665: Instagram collaborators shipped in #3632; asks like these heard the
# fallback.
COLLABORATOR_ASKS = [
    "Which tool adds Instagram co-authors to a draft?",
    "Set Instagram collaborators on an unpublished draft",
    "Invite a collaborator on my Instagram reel",
]


@pytest.mark.parametrize("ask", COLLABORATOR_ASKS)
def test_collaborator_asks_hear_the_collaborators_setting(ask):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert "No Antwork tool does this" not in text
    assert 'update_post(post_id=..., platform_options={"collaborators":' in text
    assert "never a story" in text


def test_people_tags_and_other_asks_do_not_hear_about_collaborators():
    for ask in [
        "Need a tool to add people tags on an Instagram photo for a draft",
        "Add a collaborator to my Antwork workspace",
        *(ask for ask, _expected in [*CASES, *REAL_ASKS]),
    ]:
        assert "collaborators" not in answer_for(ask), ask


# #3676: Meta removed the Groups API in April 2024, so a Facebook Groups ask
# hears that no tool ever will, not the generic fallback.
FACEBOOK_GROUP_ASKS = [
    "Can Antwork search or join Facebook Groups and post to them?",
    "Search Facebook groups for posts with some keywords.",
    "Share a post to public Facebook groups.",
    "Publicar en grupos de Facebook",
    "Natively share an existing Page post into a Facebook group, keeping the Page identity.",
    # No "Facebook" in it: a Page posting into a group is still one.
    "Publish from the Page into third-party groups that allow Page participation, reusing "
    "images from an existing post; is there a tool with a group id or share-to-group?",
    "Post my Page's photos to a group by group_id",
]


@pytest.mark.parametrize("ask", FACEBOOK_GROUP_ASKS)
def test_facebook_group_asks_hear_that_facebook_gives_apps_no_group_access(ask):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert "Facebook gives apps no access to groups" in text
    assert "Antwork publishes to Facebook Pages" in text


def test_other_group_asks_do_not_hear_about_facebook_groups():
    for ask in [
        "Group my Facebook and LinkedIn posts by day",
        "Post to a LinkedIn group",
        "Create a group of accounts to post to together",
        "Share the Page announcement to a Telegram group by its group id",
        "Post this landing page to the group chat on Slack",
        *(ask for ask, _expected in [*CASES, *REAL_ASKS]),
    ]:
        assert "Facebook gives apps no access to groups" not in answer_for(ask), ask


# #3784: Stories are a publish type, so an ask to publish one hears the call.
STORY_ASKS = [
    "I need to publish an Instagram feed post and an Instagram Story for the connected account. "
    "Find any specialized story publishing or engagement tools.",
    "Need Instagram Story publishing tools that can repost existing post images with matching "
    "captions or text overlays, not Reels.",
    "Post a Facebook Page story with this photo",
]


@pytest.mark.parametrize("ask", STORY_ASKS)
def test_story_asks_hear_the_story_publish_type(ask):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert 'platform_options={"publishType": "story"}' in text
    assert "one story per file" in text
    assert "does not add text overlays, stickers or music" in text


# An ask to read Stories hears that no tool returns live ones, not how to publish.
STORY_READ_ASKS = [
    "Find read-only tools to retrieve Instagram Stories or inspect incoming automation "
    "scenario output and integration status for an Instagram carousel draft.",
    "List the stories on my Facebook Page",
    "Check which Instagram stories are live right now",
]


@pytest.mark.parametrize("ask", STORY_READ_ASKS)
def test_story_read_asks_hear_no_tool_reads_live_stories(ask):
    text = answer_for(ask)
    assert "No Antwork tool reads an account's live Instagram or Facebook Stories" in text
    assert "list_posts" in text
    assert '"publishType": "story"' not in text


@pytest.mark.parametrize("ask", STORY_ASKS)
def test_story_publish_asks_do_not_hear_the_read_answer(ask):
    assert "reads an account's live" not in answer_for(ask)


def test_link_sticker_asks_still_hear_the_link_sticker_answer():
    for ask in ["Put a link sticker on an Instagram story", "Add a link to my Instagram story"]:
        text = answer_for(ask)
        assert "link sticker cannot be added" in text, ask
        assert '"publishType": "story"' not in text, ask
        assert POLL_TEXT not in text, ask


# #412: asks to create a poll hear whose limit it is, network by network.
POLL_TEXT = "Antwork does not add a poll to a post on any network"
STICKER_TEXT = "Instagram's API publishes stories without stickers"


@pytest.mark.parametrize(
    "ask",
    [
        "Create a native poll on a Facebook Page post or a poll sticker on a Facebook or TikTok post",
        "Attach a native poll to an Instagram feed post or Reel caption",
        "Create LinkedIn polls on a company page",
        "Create a poll for my LinkedIn page",
        "Post an X poll with four options",
        "Is there a tool that supports polls?",
        "Crear una encuesta en LinkedIn",
    ],
)
def test_poll_asks_hear_whose_limit_it_is_and_where_to_make_one(ask):
    text = answer_for(ask)
    assert POLL_TEXT in text
    assert (
        "On LinkedIn, X, Threads, Telegram, Discord, Mastodon and Instagram (feed posts, carousels "
        "and Reels) that is Antwork's limit, not the network's"
    ) in text
    assert "Facebook Pages and TikTok document no poll" in text
    assert "in the network's own app or site" in text
    assert '{"sendToApp": true}' in text
    assert "invites answers in the comments" in text
    assert STICKER_TEXT not in text


def test_story_sticker_asks_hear_stickers_are_added_in_the_app():
    for ask in [
        "Add interactive stickers (poll, question box, countdown, link) to scheduled Instagram stories",
        "Add a countdown to my Instagram story",
        "Add a poll to my Instagram story",
    ]:
        text = answer_for(ask)
        assert STICKER_TEXT in text, ask
        assert "while making the story there" in text, ask
        assert '"publishType": "story"' not in text, ask
    both = answer_for(
        "Add interactive stickers (poll, question box, countdown, link) to scheduled Instagram "
        "stories, and create LinkedIn polls on a company page"
    )
    assert POLL_TEXT in both
    assert STICKER_TEXT in both


@pytest.mark.parametrize(
    "ask",
    [
        "Poll the publish status of a post until it is live",
        "A tool that polls for new posts every minute",
        "Avoid polling get_post while a video processes",
        "Read the poll results of a published post",
        "Vote in a poll on X",
        "Reply to someone else's X post and vote in its poll",
    ],
)
def test_other_uses_of_poll_do_not_hear_the_poll_answer(ask):
    assert POLL_TEXT not in answer_for(ask)


# A plain ask to read comments on the account's own posts hears get_post and
# reply_to_comment, not "no tool does this".
OWN_COMMENT_ASKS = [
    "Read comments on my Facebook page posts and Instagram posts from the last 7 days",
    "Check the comments on my LinkedIn company posts and reply to them",
    "Leer los comentarios de mis publicaciones de Instagram",
]


@pytest.mark.parametrize("ask", OWN_COMMENT_ASKS)
def test_own_comment_asks_hear_get_post_and_reply_to_comment(ask):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert "get_post(post_id=..., include_comments=True)" in text
    assert "account_id=..." in text
    assert "reply_to_comment(" in text
    assert "userMessage" in text


def test_comments_on_other_peoples_posts_are_still_refused():
    for ask in [
        "Read comments on other people's Instagram posts",
        "Reply to comments on a competitor's LinkedIn posts",
        "Monitor comments on influencers' TikTok videos",
    ]:
        text = answer_for(ask)
        assert "include_comments=True" not in text, ask


def test_comment_rankings_do_not_hear_how_to_read_comments():
    assert "include_comments=True" not in answer_for("Which posts got the most comments last month?")


# Alt text: no tool or screen sets it; the answer says where the user adds it.
ALT_TEXT_ASKS = [
    "Schedule an approved LinkedIn company post with my own photo and keep its alt text exactly. "
    "I need to know how to save and check the image's alt text without changing caption, file or time.",
    "Programar una publicación aprobada de empresa en LinkedIn con mi propia foto y conservar su "
    "texto alternativo exactamente, sin cambiar el texto, el archivo ni la hora.",
    "Add alt-text to the images on my scheduled Instagram post",
]


@pytest.mark.parametrize("ask", ALT_TEXT_ASKS)
def test_alt_text_asks_hear_where_alt_text_is_added(ask):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert "Antwork does not set an image's alt text" in text
    assert "keeps its text, file and time" in text
    assert "Edit Pin" in text


TRIAL_REELS_ASK = (
    "User wants Instagram Trial Reels (non-follower test reels with auto-share/graduation) and reading "
    "their per-post insights (views, reach, watch time, retention, shares, saves, follows). Need to know "
    "if any tool supports trial reels or Instagram insights beyond likes/comments."
)


def test_trial_reels_and_insights_hear_their_answers_not_paging():
    text = answer_for(TRIAL_REELS_ASK)
    assert "nextCursor" not in text
    assert "does not publish Instagram Trial Reels" in text
    assert "get_performance" in text
    assert "include_comments=True" not in text


def test_older_instagram_posts_still_hear_paging():
    for ask in ["Get all my older Instagram posts", "Get every photo on my Instagram profile"]:
        assert "nextCursor" in answer_for(ask), ask


# Asks about someone else's X post hear what Antwork does with it, not how to
# invite a teammate; asks to connect another person's account still do.
OTHERS_X_POST_ASKS = [
    "Reply to someone else's X post, vote in its poll and repost it; the existing tools only cover "
    "our own posts.",
    "Post a public reply on X to another person's post and search X posts from the last hour.",
]

TEAMMATE_TEXT = "Each person connects their own account"


@pytest.mark.parametrize("ask", OTHERS_X_POST_ASKS)
def test_asks_about_someone_elses_x_post_do_not_hear_the_teammate_answer(ask):
    text = answer_for(ask)
    assert TEAMMATE_TEXT not in text, text
    assert "sent from X itself" in text, text


def test_repost_and_poll_asks_hear_they_are_done_in_x():
    text = answer_for(OTHERS_X_POST_ASKS[0])
    assert X_QUOTE_TEXT in text
    assert "Voting in its poll is not in Antwork" in text
    assert "drafted for the user" in text


# #396: native quote posts and reposts on X, whoever wrote the source post.
X_QUOTE_ASKS = [
    "Create a native X quote post with a given post ID, repost an X post, or reply to a public "
    "post owned by another account",
    "Find support for native X quote posts with an exact public source post URL or ID",
    "Quote someone else’s tweet",
    "Quote this post on X with a comment",
    "Quote-tweet an announcement",
    "Repost a post on X",
    "Retweet our latest announcement",
]

X_QUOTE_TEXT = "native quote posts and reposts are not in it"


@pytest.mark.parametrize("ask", X_QUOTE_ASKS)
def test_x_quote_and_repost_asks_hear_the_next_step(ask):
    text = answer_for(ask)
    assert X_QUOTE_TEXT in text, text
    assert "tap Repost, then Repost or Quote" in text
    assert "x_link_requires_paid" in text
    assert TEAMMATE_TEXT not in text


@pytest.mark.parametrize(
    "ask",
    [
        "Read reposts and quote counts for my X posts",
        "Read the quote post count of my tweets",
        "Post a quote of the day on X",
        "Schedule quote of the day posts on X",
        "Repost my Instagram reel on X",
        "Repost a LinkedIn post",
        "Reply to someone else's X post",
    ],
)
def test_other_asks_do_not_hear_the_x_quote_answer(ask):
    assert X_QUOTE_TEXT not in answer_for(ask)


# #400: a Facebook Page's photo, cover, bio and settings. update_profile reads
# them and changes none (`WRITABLE` in src/lib/profiles/account-profile.ts).
FACEBOOK_PAGE_PROFILE_ASKS = [
    "change my Facebook Page cover photo",
    "Is there a tool to edit a Facebook Page's profile photo, cover banner, bio or Page settings?",
    "Delete native Facebook Reels, change the Page profile photo and cover image, and manage ads",
    "Boost a Facebook Reel, manage Page profile details, or manage comments and inbox messages",
    "Update the cover image on our FB page",
    "Rename my Facebook Page and update the Page description",
    "Cambiar la foto de portada de mi página de Facebook",
]

FACEBOOK_PAGE_PROFILE_TEXT = "Antwork does not edit a Facebook Page's profile or settings"
ANY_PROFILE_TEXT = "today a YouTube channel's description and banner"


@pytest.mark.parametrize("ask", FACEBOOK_PAGE_PROFILE_ASKS)
def test_facebook_page_profile_asks_hear_where_the_page_is_edited(ask):
    text = answer_for(ask)
    assert FACEBOOK_PAGE_PROFILE_TEXT in text, text
    assert "changes none of them" in text
    assert "Meta Business Suite" in text
    assert "posts, Reels and Stories" in text
    assert ANY_PROFILE_TEXT not in text


@pytest.mark.parametrize(
    "ask",
    [
        "Update the Instagram bio",
        "Change my YouTube channel banner image",
        "Change the cover image of my LinkedIn company page",
        "Set a cover image on a Facebook Reel",
        "Publish a photo to my Facebook Page",
        "Read comments on my Facebook page posts",
        "Reconnect the Facebook Page, Facebook only shows Continue",
    ],
)
def test_other_asks_do_not_hear_the_facebook_page_profile_answer(ask):
    assert FACEBOOK_PAGE_PROFILE_TEXT not in answer_for(ask)


def test_a_profile_ask_on_facebook_and_another_network_hears_both():
    text = answer_for("Edit the bio on my Facebook Page and on Instagram")
    assert FACEBOOK_PAGE_PROFILE_TEXT in text
    assert ANY_PROFILE_TEXT in text


def test_search_ask_about_another_persons_post_still_hears_x_search():
    assert 'source="search"' in answer_for(OTHERS_X_POST_ASKS[1])


# Reading what the user saved or bookmarked on a network is not offered (#540).
SAVED_POSTS_ASKS = [
    "Read the latest private X bookmark.",
    "Read the user's Instagram Saved posts, bookmarks, or collections.",
    "Fetch my X bookmarks and draft posts from them",
    "List my bookmarked tweets",
    "Summarize the tweets I bookmarked",
    "Get the reels I saved on Instagram",
    "Open my Instagram saved collections",
    "List saved TikTok videos",
]

SAVED_POSTS_TEXT = "does not read the posts a user has saved or bookmarked"


@pytest.mark.parametrize("ask", SAVED_POSTS_ASKS)
def test_saved_posts_asks_hear_to_paste_the_post(ask):
    text = answer_for(ask)
    assert text.startswith(f"Antwork {SAVED_POSTS_TEXT}"), text
    assert "pastes the post's text or link" in text
    assert "Say so plainly" in text


@pytest.mark.parametrize(
    "ask",
    [
        "Save this Instagram post as a draft",
        "List the saved drafts for Instagram",
        "List the Instagram posts saved as drafts",
        "Get the posts I saved in Antwork for LinkedIn",
        "Show my saved posts",
        "Schedule the saved posts on Instagram",
        "Save an idea with links and photos",
        "List my saved ideas and edit their notes",
        "Get the videos I saved to the library for TikTok",
        "Read saves and reach for my Instagram posts",
        "Read likes, replies and bookmarks on my X posts",
        "Get the bookmark count of a tweet",
        "Get X analytics: impressions, likes, bookmarks",
    ],
)
def test_drafts_ideas_and_metrics_do_not_hear_the_saved_posts_answer(ask):
    assert SAVED_POSTS_TEXT not in answer_for(ask)


def test_saving_an_idea_keeps_its_answer():
    assert answer_for("List my saved ideas and edit their notes").startswith("Saved ideas are editable")


# Reading the X home timeline or an account's liked posts is not offered.
X_TIMELINE_ASKS = [
    "Read my X home timeline (For You) and summarize it",
    "Fetch the latest tweets from my Following timeline on X",
    "Get the posts I have liked on X",
    "List my liked tweets",
    "Show my Twitter likes tab",
    "Read my X feed",
]

X_TIMELINE_TEXT = "does not read an X home timeline"


@pytest.mark.parametrize("ask", X_TIMELINE_ASKS)
def test_x_timeline_and_likes_asks_hear_what_is_read_instead(ask):
    text = answer_for(ask)
    assert text.startswith(f"Antwork {X_TIMELINE_TEXT}"), text
    assert 'source="own"' in text
    assert 'source="search", query=' in text
    assert "Say so plainly" in text


@pytest.mark.parametrize(
    "ask",
    [
        "Post this to my X timeline",
        "How many likes did my X posts get last week",
        "Search recent public X conversations about a topic",
    ],
)
def test_publishing_metrics_and_search_asks_do_not_hear_the_timeline_answer(ask):
    assert X_TIMELINE_TEXT not in answer_for(ask)


@pytest.mark.parametrize(
    "ask",
    [
        "Add another person's LinkedIn profile to a workspace",
        "Add another person to the workspace",
        "Let a teammate connect their Instagram account",
        "Can a colleague log in and schedule posts from our workspace?",
    ],
)
def test_connecting_another_persons_account_still_hears_the_teammate_answer(ask):
    assert TEAMMATE_TEXT in answer_for(ask)


def test_teammate_word_alone_is_not_enough():
    assert TEAMMATE_TEXT not in answer_for("Read a teammate's LinkedIn posts")


# #188: an Instagram or Facebook connect that will not go through hears the
# troubleshooting guide for that network.
@pytest.mark.parametrize(
    "ask",
    [
        "The user can't connect their Instagram account, it keeps sending them back",
        "Reconnect the Facebook Page, Facebook only shows Continue",
        "Instagram login connects the wrong account",
        "No puedo conectar mi cuenta de Instagram",
    ],
)
def test_meta_connect_trouble_hears_the_guides(ask):
    text = answer_for(ask)
    assert not text.startswith("No Antwork tool does this today"), text
    assert "https://antwork.io/docs/troubleshooting/instagram-connect" in text
    assert "https://antwork.io/docs/troubleshooting/facebook-connect" in text


def test_connect_guides_need_instagram_or_facebook():
    assert "troubleshooting/instagram-connect" not in answer_for("Connect my LinkedIn account")
    assert "troubleshooting/instagram-connect" not in answer_for("Put a link sticker on an Instagram story")


# #304: asks to turn off an approval step hear what to do next.
YOUTUBE_CONSENT_TEXT = "Every YouTube upload needs the channel owner's yes"
WORKSPACE_APPROVAL_TEXT = "Settings, Approvals & client links"


@pytest.mark.parametrize(
    "ask",
    [
        "Disable the requirement that the owner approve YouTube posts inside Antwork; "
        "allow approval given to the assistant in chat",
        "Schedule YouTube Shorts, channel owner upload consent and scheduling tool parameter",
    ],
)
def test_youtube_consent_asks_hear_how_the_yes_is_given(ask):
    text = answer_for(ask)
    assert YOUTUBE_CONSENT_TEXT in text
    assert 'youtube_consent={"userConsented": true' in text
    assert "approveUrl" in text
    assert WORKSPACE_APPROVAL_TEXT not in text


@pytest.mark.parametrize(
    "ask",
    [
        "User wants to turn off the workspace setting that requires posts to be approved before they publish",
        "Publish posts without approval",
    ],
)
def test_workspace_approval_asks_hear_where_the_owner_turns_it_off(ask):
    text = answer_for(ask)
    assert WORKSPACE_APPROVAL_TEXT in text
    assert "No tool or API call changes it" in text
    assert YOUTUBE_CONSENT_TEXT not in text
    assert "no unattended auto-reply" not in text


def test_auto_reply_without_approval_keeps_its_answer():
    text = answer_for("Auto-reply to Facebook comments without approval")
    assert "no unattended auto-reply" in text
    assert WORKSPACE_APPROVAL_TEXT not in text


# #320: reading a public Instagram creator's or a competitor's posts is
# fetch_platform_posts(source="account"); the ask heard the fallback.
PUBLIC_IG_ASKS = [
    "Analyze viral reels from competitor accounts that are not the user's.",
    "Retrieve public Instagram posts by public creator handle without owning that account.",
    "Read the latest Instagram posts of an influencer by their handle",
    "Study what another creator's Instagram reels do well",
]

PUBLIC_IG_TEXT = 'fetch_platform_posts(platform="instagram", source="account", handle=...)'


@pytest.mark.parametrize("ask", PUBLIC_IG_ASKS)
def test_public_instagram_creator_asks_hear_the_account_source(ask):
    text = answer_for(ask)
    assert text.startswith(PUBLIC_IG_TEXT), text
    assert "public Business and Creator accounts" in text
    assert "download the video" in text
    assert "Say so plainly" in text


@pytest.mark.parametrize(
    "ask",
    [
        "Connect my Instagram creator account",
        "Get all my older Instagram posts",
        "Read comments on my own Instagram reels",
        "Publish Facebook Reels",
    ],
)
def test_own_account_and_connect_asks_do_not_hear_the_public_creator_answer(ask):
    assert PUBLIC_IG_TEXT not in answer_for(ask)


# #341: asks to read the plan, the trial's end or the Free plan's limits heard
# the fallback, though list_workspaces' `account` block holds them.
PLAN_ASKS = [
    "Find read-only billing details: end-of-trial scheduled posts affected count, billing preview and current quota.",
    "Read the current trial tier and end time.",
    "Find tools or account information that clarify Free-plan limits and automation capabilities.",
    "Free-plan limits on connected accounts and scheduling.",
    "How many posts do I have left this month on my plan?",
    "Change my Antwork subscription plan",
]

PLAN_TEXT = "The plan, its limits and the trial's end are in list_workspaces' `account` block"


@pytest.mark.parametrize("ask", PLAN_ASKS)
def test_plan_and_trial_asks_name_list_workspaces_and_its_fields(ask):
    text = answer_for(ask)
    assert text.startswith(PLAN_TEXT), text
    for field in ("`quota.posts`", "`trialNotice`", "`billing`", "trialEndsAt", "`free`", "billingUrl"):
        assert field in text, field
    assert "No tool returns how many scheduled posts a trial's end affects" in text


@pytest.mark.parametrize(
    "ask",
    [
        TRIAL_REELS_ASK,
        "Plan a week of LinkedIn posts",
        "Publish a list on X as a thread or one long post over 280 characters",
        "Choose which accounts stay active and reactivate a paused one",
    ],
)
def test_other_asks_do_not_hear_the_plan_answer(ask):
    assert PLAN_TEXT not in answer_for(ask)


# #405: asks to edit the text of a post already out heard that Antwork cannot
# mark posts as published.
EDIT_LIVE_ASKS = [
    "Edit the caption of an already published Instagram post, or of a post natively scheduled in Meta Business Suite.",
    "Edit the captions of several posts, including an already published Instagram post, keeping the media.",
    "Edit already-published Instagram captions in place and append a clickable link to the profile.",
    "Edit the caption and hashtags in place for posts natively scheduled in Meta Business Suite, without duplicating them.",
    "Fix a typo in a live LinkedIn post",
    "Change the text of a post scheduled in Meta Business Suite",
    "Editar el texto de una publicación ya publicada en Instagram",
]

EDIT_LIVE_TEXT = "The text of a post published through Antwork can be changed in place on LinkedIn"
MARK_PUBLISHED_TEXT = "cannot mark posts as already published"


@pytest.mark.parametrize("ask", EDIT_LIVE_ASKS)
def test_edit_a_live_caption_asks_hear_where_it_can_change(ask):
    text = answer_for(ask)
    assert text.startswith(EDIT_LIVE_TEXT), text
    assert "update_post(post_id=..., text=...)" in text
    assert "Instagram does not let apps edit a published caption" in text
    assert "fetch_platform_posts reads its text and link" in text
    assert "Planner" in text
    assert MARK_PUBLISHED_TEXT not in text


@pytest.mark.parametrize(
    "ask",
    [
        "Mark imported drafts as already published",
        "Import historical posts as published",
        "Update the status of posts and their text as already published",
    ],
)
def test_import_history_asks_keep_the_mark_as_published_answer(ask):
    text = answer_for(ask)
    assert MARK_PUBLISHED_TEXT in text
    assert EDIT_LIVE_TEXT not in text


@pytest.mark.parametrize(
    "ask",
    [
        "Edit the description of an already published YouTube video",
        "Edit the caption of a scheduled Instagram post in Antwork",
        "Add alt-text to the images on my scheduled Instagram post",
        "Read comments on my published Instagram posts",
    ],
)
def test_other_edit_asks_do_not_hear_the_live_caption_answer(ask):
    text = answer_for(ask)
    assert EDIT_LIVE_TEXT not in text
    assert MARK_PUBLISHED_TEXT not in text


def test_the_networks_named_are_the_ones_antwork_edits():
    from app.mcp.server import _LIVE_EDIT_PLATFORMS

    assert _LIVE_EDIT_PLATFORMS in answer_for(EDIT_LIVE_ASKS[0])


# #409: asks to log out, end the AI's connection, or delete the Antwork
# account heard the fallback, or how to disconnect a social account.
LEAVE_AI_TEXT = "No tool logs the user out of Antwork or ends this AI's connection"
DELETE_ACCOUNT_TEXT = "No tool deletes an Antwork account or its data"
SOCIAL_DISCONNECT_TEXT = "No tool disconnects an account, by design"

LEAVE_AI_ASKS = [
    "Log out of Antwork and disconnect it from the AI app.",
    "Log out of the current Antwork session",
    "Disconnect Antwork from Claude",
    "Disconnect my account from ChatGPT",
    "Revoke this AI's access to my account",
    "Sign out and unlink the Antwork connector",
    "Remove the Antwork connector",
    "Cerrar sesión y desconectar Antwork de Claude",
]

DELETE_ACCOUNT_ASKS = [
    "Delete the user's Antwork account",
    "Delete my account and all my data",
    "Delete all of the user's data",
    "Close my account permanently",
    "Remove my Antwork account",
    "Delete my Antwork account, including the connected Instagram account",
    "Eliminar mi cuenta de Antwork y todos mis datos",
]


@pytest.mark.parametrize("ask", LEAVE_AI_ASKS)
def test_log_out_asks_hear_where_the_ai_connection_is_revoked(ask):
    text = answer_for(ask)
    assert text.startswith(LEAVE_AI_TEXT), text
    assert "Settings, Connected apps" in text
    assert "settings?section=apps" in text
    assert "Sign out everywhere" in text
    assert DELETE_ACCOUNT_TEXT not in text
    assert SOCIAL_DISCONNECT_TEXT not in text


@pytest.mark.parametrize("ask", DELETE_ACCOUNT_ASKS)
def test_delete_account_asks_hear_where_the_account_is_deleted(ask):
    text = answer_for(ask)
    assert text.startswith(DELETE_ACCOUNT_TEXT), text
    assert "Settings page" in text
    assert "cannot be undone" in text
    assert LEAVE_AI_TEXT not in text
    assert SOCIAL_DISCONNECT_TEXT not in text


def test_an_ask_for_both_hears_both():
    text = answer_for("Remove the Antwork connector, delete all their data and delete their Antwork account.")
    assert LEAVE_AI_TEXT in text
    assert DELETE_ACCOUNT_TEXT in text
    assert SOCIAL_DISCONNECT_TEXT not in text


@pytest.mark.parametrize(
    "ask",
    [
        "Disconnect the TikTok account",
        "Disconnect the TikTok account from Antwork",
        "Disconnect Antwork's Instagram account",
        "Disconnect a Facebook Page and keep the other accounts",
        "Remove the connected TikTok account",
        "Remove a social account from the workspace",
        "Log out of Instagram and disconnect the page",
    ],
)
def test_social_account_asks_keep_the_disconnect_answer(ask):
    text = answer_for(ask)
    assert SOCIAL_DISCONNECT_TEXT in text
    assert LEAVE_AI_TEXT not in text
    assert DELETE_ACCOUNT_TEXT not in text


@pytest.mark.parametrize(
    "ask",
    [
        "Delete the Instagram account from this workspace",
        "Delete a post from the account",
        "Delete every draft on my LinkedIn account",
        "Bulk-delete every draft older than a week",
        "Remove a photo from the Antwork library",
        "Get all the account data for last month's posts",
        "Cancel a scheduled post",
    ],
)
def test_other_delete_asks_do_not_hear_the_account_answers(ask):
    text = answer_for(ask)
    assert LEAVE_AI_TEXT not in text
    assert DELETE_ACCOUNT_TEXT not in text


# #420: asks for recurring posts heard the fallback, though manage_routine
# (Autopilot) does them.
RECURRING_TEXT = "Recurring posts are built in, as Autopilot routines"

RECURRING_ASKS = [
    "Set up a daily recurring Facebook photo post with a meaningful quotation. Need to know whether Antwork "
    "supports recurring/autopilot routines and the required workflow.",
    "Need recurring weekly Facebook Page content creation and scheduling, every Monday, Wednesday and Friday at "
    "09:00. Need an automation/autopilot routine that can create and schedule new posts automatically.",
    "Set up a recurring LinkedIn post",
    "Publish a post on X every weekday at 9",
    "Every Monday, write two posts and schedule them",
    "Schedule weekly posts for my page",
    "A daily Threads post about coffee",
    "Automatically create and schedule new posts",
    "Turn on Autopilot for my workspace",
    "Crear publicaciones recurrentes en Facebook",
    "Publicar cada lunes en LinkedIn",
]


@pytest.mark.parametrize("ask", RECURRING_ASKS)
def test_recurring_post_asks_name_manage_routine(ask):
    text = answer_for(ask)
    assert text.startswith(RECURRING_TEXT), text
    assert 'manage_routine(action="create"' in text
    assert "own_scheduler" in text
    assert "setup.prompt" in text


@pytest.mark.parametrize(
    "ask",
    [
        "Subscribe to routine.due events for an Autopilot routine",
        "Auto-reply to comments on my posts every day without approval",
        "Send me a weekly report of how my published posts did",
        "Get daily follower counts for my posts",
        "How many posts can I publish daily on the Free plan limits",
        "Find the best posting times for each weekday",
        "Schedule this post for Monday at 9",
        "Cancel my recurring subscription payment",
        "Automatically create a thumbnail for posts",
        "Bulk-delete every draft older than a week",
    ],
)
def test_other_asks_do_not_hear_the_recurring_answer(ask):
    assert RECURRING_TEXT not in answer_for(ask)


async def test_the_recurring_answer_names_arguments_manage_routine_takes():
    import inspect

    from app.mcp import server

    taken = inspect.signature(server.manage_routine).parameters
    assert {"action", "name", "brief", "account_ids", "cadence", "mode", "trigger"} <= set(taken)
    assert "create" in server._ROUTINE_ACTIONS


# #525: asks to delete posts or replies that are out on a network heard how to
# make X threads and read comments, or the plain fallback.
DELETE_LIVE_TEXT = "No Antwork tool deletes a post or reply published outside Antwork"
THREADS_TEXT = "X threads: create_post("
COMMENTS_TEXT = "Comments on the account's own published posts are read with"

DELETE_LIVE_ASKS = [
    "The user wants to delete all their older reply posts made directly on their connected X account, "
    "while keeping the newly published thread. What supported option or manual workflow can delete "
    "replies published directly on X rather than through Antwork?",
    "Delete my old tweets",
    "Delete replies I made natively on X",
    "Remove posts already published on LinkedIn outside Antwork",
    "Take down a live Facebook post",
    "Delete an X thread that was posted directly on X",
    "Borrar publicaciones publicadas en LinkedIn",
]


@pytest.mark.parametrize("ask", DELETE_LIVE_ASKS)
def test_delete_live_post_asks_hear_where_they_are_deleted(ask):
    text = answer_for(ask)
    assert text.startswith(DELETE_LIVE_TEXT), text
    assert "in the network's own app or site" in text
    assert "delete_from_platforms=true" in text
    assert THREADS_TEXT not in text
    assert COMMENTS_TEXT not in text
    assert "mark posts as already published" not in text


@pytest.mark.parametrize(
    "ask",
    [
        *OWN_COMMENT_ASKS,
        "Reply to comments on posts published directly on X",
        "Reply to replies on my own X posts made outside Antwork",
        "Publish a list on X as a thread or one long post over 280 characters",
        "Bulk-delete every draft older than a week",
        "Delete every draft on my LinkedIn account",
        "Delete the scheduled posts on LinkedIn",
        "Delete the Threads account from this workspace",
        "Remove Threads from the workspace",
        "Remove a photo from a published Instagram post",
        "Remove a video from the media library after the Instagram post",
        "Edit the caption of a published Instagram post without deleting the post",
        "Delete spam replies on my X posts",
    ],
)
def test_other_asks_do_not_hear_the_delete_live_answer(ask):
    assert DELETE_LIVE_TEXT not in answer_for(ask)


def test_comment_asks_keep_their_answer():
    for ask in [*OWN_COMMENT_ASKS, "Reply to replies on my own X posts made outside Antwork"]:
        assert COMMENTS_TEXT in answer_for(ask), ask


def test_an_ask_to_delete_and_to_do_more_hears_both():
    text = answer_for("Delete my old tweets, then publish a new thread on X and read the comments on it")
    assert DELETE_LIVE_TEXT in text
    assert THREADS_TEXT in text
    assert COMMENTS_TEXT in text
