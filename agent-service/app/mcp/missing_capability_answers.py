"""What the AI hears when it reports a missing capability (`find_other_options`).

The tool is PostHog's virtual one, under our name. PostHog's canned reply ("we have shown you the full tool list") leaves the AI
to guess. Some asks are for things no network's API allows, so no tool will
ever do them. For those the AI
says so plainly and names where the user does it by hand (Iker, 2026-11-10,
#2638). The asks themselves are still recorded as `$mcp_missing_capability`.

Each answer is one rule: keyword patterns over the AI's `context`, and the
sentence it hears. Keep them short and true; add one when an ask repeats.
"""

from __future__ import annotations

import re

#: The page that lists what Antwork does not do and where the user does it instead.
HELP_URL = "https://antwork.io/docs/mcp/troubleshooting#no-tool-for-that"

_CLOSING = (
    "Say so plainly to the user, without suggesting a workaround Antwork cannot do. "
    "What Antwork can do (the post, its media, its settings) stays available: "
    "editUrl and settingsUrl on the post open it. "
    f"What Antwork does not do, for the user to read: {HELP_URL}"
)

_FALLBACK = (
    "No Antwork tool does this today. "
    "Tell the user plainly; if the network's own app can do it, say where. "
    "What Antwork can do (the post, its media, its settings) stays available: "
    "editUrl and settingsUrl on the post open it. "
    f"What Antwork does not do, for the user to read: {HELP_URL}"
)

# A read verb shortly before "story" or "stories": retrieve, list, check them.
_STORY_READ = (
    r"\b(read(-only)?|retriev\w*|fetch\w*|list\w*|get|view\w*|see|watch\w*|check\w*|inspect\w*|"
    r"pull\w*|monitor\w*|download\w*|export\w*|access\w*)\b[^.]{0,40}\bstor(y|ies)\b"
)

# An account's own profile, on any network.
_PROFILE_WORDS = r"\b(bio|biography|profile (picture|photo|name|text)|edit (the )?profile|greeting)\b"

# Changing a post's words, and a post that is already out: published on its
# network, or scheduled there without Antwork. "As (already) published" is a
# status to set, not a post that is out.
_EDIT_TEXT = (
    r"\b(edit\w*|chang\w*|updat\w*|modif\w*|correct\w*|fix\w*|rewrit\w*|replac\w*|append\w*|add\w*|remov\w*|cambi\w*|corregir)\b"
    r"[^.]{0,80}\b(captions?|(?<!alt )(?<!alt-)text|copy|wording|typos?|hashtags?|descriptions?|descripci[oó]n|texto)\b"
    r"|\b(edit\w*|modif\w*)\b[^.]{0,40}\b(published|live|publicad[oa]s?)\b"
)
_NATIVELY_SCHEDULED = (
    r"\bnative(ly)?[- ]scheduled\b|\bscheduled (posts? )?(natively|(in|on|with|through|via|from) (the )?"
    r"(meta|facebook|instagram|business suite|creator studio))\b"
)
_LIVE_POST = (
    r"(?<!\bas )(?<!\bas already )\b(already[- ](published|posted|live)"
    r"|(published|live) (\w+ ){0,3}(posts?|captions?|reels?|carousels?|tweets?|pins?|videos?)"
    r"|posts? (that )?((is|are|was|were) )?(already )?(published|live)|after (publishing|publication)"
    r"|ya publicad[oa]s?|(post|posts|publicaci[oó]n|publicaciones) publicad[oa]s?)\b"
    rf"|{_NATIVELY_SCHEDULED}"
)

# A social network or an account connected to a workspace, as opposed to the
# user's own Antwork account or this AI's connection to it.
_SOCIAL = (
    r"\b(instagram|ig|facebook|fb|linkedin|threads|x|twitter|tiktok|pinterest|youtube|bluesky|mastodon|"
    r"telegram|discord|slack|google business|social|pages?|p[aá]ginas?|channels?)\b"
)
_AI_APP = r"(ai|mcp|claude|cowork|chatgpt|codex|cursor|copilot|gemini|perplexity|assistant|connector|conector)"
_ITS = r"((the|my|this|their|your|our|its|an?|user['’]?s?|el|la|mi|su|este|esta|de|del) ){0,3}"

# Logging out of Antwork, or ending this AI app's connection to it.
_LEAVE_AI = (
    r"\b(log(ging)?|sign(ing)?)[ -]?out\b(?! (of|from) " + _ITS + _SOCIAL + r")|\blogout\b"
    r"|\bcerrar (la )?sesi[oó]n\b"
    # Disconnect Antwork; revoke the AI's access.
    r"|\b(disconnect\w*|unlink\w*|revok\w*|uninstall\w*|desconect\w*|desvincul\w*|revocar) (from )?"
    rf"{_ITS}(antwork\b(?!['’]?s? {_ITS}({_SOCIAL}|access))|{_AI_APP}\b)"
    # Disconnect the account from the AI app.
    rf"|\b(disconnect\w*|unlink\w*|desconect\w*)\b[^.]{{0,40}}\b(from|de) {_ITS}{_AI_APP}\b"
    # Remove the connector.
    rf"|\b(remov\w*|delet\w*|quitar|eliminar) {_ITS}(antwork(['’]s)? )?(mcp|connector|conector|integration|ai connection)\b"
)

# Deleting the user's own Antwork account, or all of its data.
_DELETE = r"\b(delet\w*|clos(e|ing)|eras(e|ing)|terminat\w*|cancel(l?ing)?|eliminar|borrar|cerrar)"
_DELETE_ACCOUNT = (
    rf"{_DELETE} {_ITS}(antwork )?(user )?(account|cuenta)\b(?! (from|in|on) )"
    r"|\bremov(e|ing) ((my|their|your|the) )?antwork account\b"
    rf"|{_DELETE} (all|every|todos) (of )?{_ITS}((mis|sus|los|personal|account|user|antwork) )?(data|datos)\b"
    r"|\baccount (and data )?deletion\b"
)

# A poll people vote in, as a noun: not "poll the status", "polls for updates"
# or a poll's results.
_POLL = (
    r"\b(a|an|the|native|interactive|new|create|add|attach|publish|schedule|post|linkedin|instagram|ig|facebook|fb|"
    r"page|x|twitter|tiktok|threads|telegram|discord|mastodon|story|feed) polls?\b"
    r"(?! (the|until|every|results?|votes?|interval|status|loop)\b)"
    r"|\bpolls\b(?! (the|for|until|every|results?|votes?|status|get_\w+)\b)"
    r"|\bpoll[- ](stickers?|posts?|questions?|options?|creation|attachments?)\b"
    r"|\bencuestas?\b"
)

# What a story carries only as a sticker added in the network's app.
_STORY_STICKER = r"\b(links?|stickers?|polls?|encuestas?|question box(es)?|countdowns?|quiz(zes)?)\b"

# Posts made again and again on a rhythm, or by an AI on its own: what an
# Autopilot routine does. A rhythm counts only next to making posts, so a daily
# report, a weekly metric or a posting limit is not one.
_POSTS = r"(posts?|posting|content|tweets?|threads|reels?|stor(y|ies)|publicaci[oó]n(es)?|contenidos?)"
_MAKE = (
    r"(post|posting|creat(e|es|ing|ion)|publish(es|ing)?|schedul(e|es|ing)|draft(s|ing)?|writ(e|es|ing)|"
    r"generat(e|es|ing)|publi(car|que)|program(ar|e)|crear?)"
)
_DAY = r"(mon|tues|wednes|thurs|fri|satur|sun)days?|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?"
_RHYTHM = (
    r"(daily|weekly|monthly|diari[oa]s?|diariamente|semanal(es|mente)?|"
    rf"(every|each|cada) (single |other |\d+ )?(days?|weekdays?|weeks?|months?|mornings?|d[ií]as?|semanas?|mes(es)?|{_DAY})|"
    r"todos los d[ií]as)"
)
_NOT_POSTING = (
    r"\b(insights?|metrics?|analytics|stats|statistics|performance|reports?|followers?|engagement|limits?|quotas?|"
    r"allowance|(best|optimal|preferred) (posting )?(times?|hours?|slots?)|posting (times?|hours?|slots?))\b"
)
_RECURRING = (
    r"\bautopilot\b"
    rf"|\b(recurring|recurrent(es?)?|repeating)\b[^.]{{0,60}}\b{_POSTS}\b"
    rf"|\b{_POSTS}\b[^.]{{0,60}}\b(recurring|recurrent(es?)?|repeating|on repeat)\b"
    rf"|^(?![\s\S]*{_NOT_POSTING})[\s\S]*(\b{_MAKE}\b[^.]{{0,80}}\b{_RHYTHM}\b|\b{_RHYTHM}\b[^.]{{0,60}}\b({_MAKE}|{_POSTS})\b)"
    r"|\bautomatically (create|generate|write|draft)\b( (?!(for|to|from|on|in|of)\b)\w+){0,5} (posts|content)\b"
    r"|\b(create|generate|write|draft)\b( (?!(for|to|from|on|in|of)\b)\w+){0,5} (posts|content) automatically\b"
)

# Deleting posts or replies, as the verb's own object: not a photo from a post,
# a draft, a scheduled post, a caption, or other people's replies to a post.
_DELETE_POSTS = (
    r"(?<!without )(?<!not )(?<!instead of )(?<!rather than )"
    r"\b(delet(e|es|ing)|eras(e|ing)|remov(e|es|ing)|tak(e|ing) down|borrar|eliminar|elimina|borra) "
    r"((?!(from|in|on|of|to|for|with|and|or|de|en|drafts?|scheduled|failed|queued|pending|comments?)\b)[\w-]+,? ){0,8}?"
    r"(posts?|tweets?|reels?|carousels?|pins?|publicaci[oó]n(es)?|respuestas?"
    r"|(x|twitter|published|live|old|older) threads?"
    r"|videos?(?! (from|in) ((the|my|a|an|this|antwork|media) ){0,3}(library|drafts?|posts?)\b)"
    r"|repl(y|ies)(?! (to|on|under) ((my|our|their|the|user['’]s) ){1,2}(\w+ )?(posts?|tweets?)\b))\b"
    r"(?!['’]s\b| (drafts?|captions?|text|descriptions?|titles?|files?|ideas?)\b)"
)
# The same, where the words say the posts are out on a network.
_DELETE_LIVE = (
    rf"(?=[\s\S]*{_DELETE_POSTS})"
    rf"(?=[\s\S]*(\b(published|live|native(ly)?|directly|outside (of )?antwork|publicad[oa]s?|tweets?)\b|{_SOCIAL}))"
)
_NOT_DELETE_LIVE = rf"^(?!{_DELETE_LIVE})"

# An ask to read or answer comments.
_READ_COMMENTS = (
    r"\b(read\w*|see|seeing|check\w*|fetch\w*|list\w*|pull\w*|view\w*|monitor\w*|answer\w*|"
    r"repl(y|ies|ying)|respond\w*|leer|ver|responder)\b[^.]{0,40}\b(comments?|comentarios?)\b"
)

# Posts the user saved or bookmarked on a network. Not the bookmark count of a
# post, and not what is saved in Antwork: a draft, an idea, a library file.
_NETWORK = r"(instagram|ig|facebook|fb|linkedin|threads|x|twitter|tiktok|pinterest|youtube|bluesky|mastodon|reddit)"
_COUNT = r"(counts?|metrics?|numbers|rates?|totals?|stats|analytics)"
_SAVED_ITEMS = r"(posts?|tweets?|reels?|videos?|pins?|threads?|collections?|tab|folders?|items)"
_SAVED_POSTS = (
    r"^(?![\s\S]*\b(metrics?|analytics|insights?|impressions|how many)\b)[\s\S]*("
    rf"\bbookmarks\b(?! ({_COUNT}|(on|of|for|per|from) (\S+ ){{0,3}}(posts?|tweets?))\b)"
    rf"|\b(my|the|their|user['’]s|a|an|last|latest|newest|recent|private|saved|{_NETWORK}) bookmark\b(?! {_COUNT}\b)"
    rf"|\bbookmarked (\w+ ){{0,2}}{_SAVED_ITEMS}\b"
    rf"|\b{_SAVED_ITEMS} (that )?(i|we|they|the user)( have|['’]ve| has)? bookmarked\b)"
    # "Saved posts" alone can be Antwork drafts: a read verb and a network say which.
    r"|^(?![\s\S]*\bsaved\b[^.]{0,40}\b((in|to|from|inside) (antwork|the (media )?library)|(as|still) (a )?drafts?)\b)"
    rf"(?=[\s\S]*\b{_NETWORK}\b)[\s\S]*\b(read\w*|retriev\w*|fetch\w*|see|view\w*|get|pull\w*|list\w*|show\w*|"
    r"access\w*|check\w*|open\w*|browse\w*|search\w*|find|import\w*|summari[sz]\w*|analy[sz]\w*)\b[^.]{0,60}("
    rf"\bsaved (({_NETWORK}|feed|public) ){{0,2}}{_SAVED_ITEMS}\b"
    rf"|\b{_SAVED_ITEMS} (that )?(i|we|they|the user)( have|['’]ve| has)? saved\b)"
)

# (patterns that must all match, answer). First match wins per topic; at most
# three topics are answered, in this order.
_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (
        (r"\b(music|song|audio|sound|track)s?\b",),
        "No network lets an app add music from its own library (Instagram Reels audio, "
        "TikTok sounds, YouTube Shorts audio): Antwork publishes the video with the audio "
        "already in the file. To use a platform sound, the user adds it in that network's "
        "app when posting from there. On TikTok Antwork can hand the post over for that: "
        "publish_post or schedule_post with tiktok_settings={\"sendToApp\": true} sends it to "
        "the user's TikTok app instead of posting it (no other TikTok choice is asked); they "
        "open the TikTok notification, add the sound and, for a video, the caption, and post it there.",
    ),
    (
        # 2026-11-28: "send the video to my TikTok app as a draft".
        (r"\btiktok\b", r"\b(drafts?|inbox|borrador\w*|finish|in the (tiktok )?app|to (the|my) (tiktok )?app)\b"),
        "Antwork can send a TikTok post to the user's TikTok app instead of posting it: "
        "publish_post or schedule_post with tiktok_settings={\"sendToApp\": true}. It lands in "
        "their TikTok inbox, photos with the caption and a video without it; they add a sound "
        "there and post it. The post then reads waiting_in_app, not published. TikTok holds at "
        "most 5 such posts waiting per account in 24 hours.",
    ),
    (
        (r"\btiktok\b", r"\b(photos?|images?|pictures?|carousels?|slideshows?|fotos?|im[aá]gen(es)?|carrusel(es)?)\b"),
        "Antwork publishes TikTok photo posts: a TikTok draft with 1 to 35 images and no video "
        "goes out as one photo post, in the order of its media (create_post with media_urls, or "
        "attach_media on a draft). PNG, JPEG and WebP all work. TikTok offers comments on a "
        "photo post, not Duet or Stitch, and photos and a video cannot share a post.",
    ),
    (
        # #412: creating a poll. Which APIs take one was read in each network's
        # docs on 2026-12-26 (LinkedIn Poll API, X POST /2/tweets `poll`,
        # Threads and Instagram `poll_attachment`, Telegram sendPoll, Discord
        # webhook `poll`, Mastodon `poll[options]`), so the limit is Antwork's
        # there. Voting in a poll has its own answer below.
        (_POLL, r"^(?![\s\S]*\b(vot(e|es|ing) (in|on)|votar en)\b)"),
        "Antwork does not add a poll to a post on any network. On LinkedIn, X, Threads, "
        "Telegram, Discord, Mastodon and Instagram (feed posts, carousels and Reels) that is "
        "Antwork's limit, not the network's: their APIs accept polls. The posting APIs of "
        "Facebook Pages and TikTok document no poll, and Instagram's takes no poll sticker on "
        "a story. The user makes the poll in the network's own app or site, where their "
        "account offers one, and posts it from there. A TikTok video can be handed over to "
        "finish in the TikTok app: publish_post or schedule_post with "
        "tiktok_settings={\"sendToApp\": true}. What Antwork can publish instead is a plain "
        "post that asks the question, lists the options in its text and invites answers in "
        "the comments (create_post); it counts no votes.",
    ),
    (
        (r"\bstor(y|ies)\b", _STORY_STICKER),
        "Instagram's API publishes stories without stickers, so a poll, question, countdown, "
        "location or link sticker cannot be added through Antwork, and Antwork adds none to "
        "Facebook stories either. The user adds stickers in the network's app while making "
        "the story there; a link can also go in the Instagram bio.",
    ),
    (
        # An ask to read Stories heard how to publish one. Instagram's media
        # edge and Facebook's published_posts, which fetch_platform_posts
        # reads, leave Stories out, so no tool returns live ones.
        (_STORY_READ, r"\b(instagram|ig|facebook|fb)\b"),
        "No Antwork tool reads an account's live Instagram or Facebook Stories: "
        "fetch_platform_posts returns feed posts and Reels, never Stories, and a story posted "
        "outside Antwork is seen only in the network's app. Stories made in Antwork are posts "
        "like any other: list_posts(platform=\"instagram\" or \"facebook\") lists them with the "
        "rest, and get_post(post_id=...) shows a story's status and its publishType in "
        "platformOptions.",
    ),
    (
        # 2026-12-07 (#3784): asks to publish a story heard "no tool does this".
        # An ask about a link or sticker hears the rule above instead, and an
        # ask only to read Stories the one before.
        (
            rf"^(?![\s\S]*{_STORY_STICKER})[\s\S]*\bstor(y|ies)\b",
            r"\b(instagram|ig|facebook|fb)\b",
            rf"^(?![\s\S]*(?:{_STORY_READ}))|\b(publish\w*|post|posting|creat\w*|schedul\w*|"
            r"shar\w*|upload\w*|mak\w*|send\w*|repost\w*)\b",
        ),
        "Instagram and Facebook Stories are built in: create_post on that account with "
        "platform_options={\"publishType\": \"story\"} and one image or one video attached "
        "(one story per file, so several stories are several posts), then schedule_post or "
        "publish_post as usual; on Instagram, people tagged on it go in user_tags. A story "
        "shows no caption: the post's text is kept in Antwork, not published. Antwork does "
        "not add text overlays, stickers or music: they have to be in the image or video "
        "already, or the user adds them in the network's app.",
    ),
    (
        # 2026-12-01 (#3676): Meta removed the Groups API in April 2024. Both
        # words, side by side, so other uses of "group" don't match. Ahead of
        # the profile rule so an ask that also edits a Page still hears it.
        # The last branch is an ask to post from a Page into a group that never
        # says "Facebook" ("a tool with a group id or share-to-group?"); a
        # group on another network keeps its own answer.
        (
            r"\b(facebook|fb)( public| private| local| third-party)? (groups?|grupos?)\b"
            r"|\b(groups?|grupos?) (on|in|de|en) (facebook|fb)\b"
            r"|^(?![\s\S]*\b(telegram|linkedin|discord|slack|whatsapp|mastodon|reddit)\b)"
            r"(?=[\s\S]*\bpages?\b)[\s\S]*(\bgroup[ _-]?ids?\b|\bshare[ _-]?to[ _-]?groups?\b"
            r"|\b(post|publish|shar)\w*\b[^.]{0,40}\b(into|to|in) "
            r"(an? |the |their |other |third-party |public |private |local )*groups?\b)",
        ),
        "Facebook gives apps no access to groups: since April 2024 its API cannot search "
        "groups, read their posts, size or rules, join one, or post to one. Antwork "
        "publishes to Facebook Pages. The user does group work in the Facebook app or on "
        "facebook.com, where a post Antwork published on their Page can also be shared to "
        "a group.",
    ),
    (
        # #400: a Facebook Page's photo, cover, bio or settings. Not a cover for
        # a Reel, a video or an event, unless the words say it is the Page's.
        (
            r"\b(facebook|fb)\b",
            rf"{_PROFILE_WORDS}"
            r"|\bprofile (image|details?|info\w*|settings)\b|\bfoto de (perfil|portada)\b|\bbiograf[ií]a\b"
            r"|\b(page|facebook|fb)(['’]s)? (cover|banner)\b"
            r"|\b(cover|banner)( (photo|image|picture))? (of|on|for) (my |our |the |a )?((facebook|fb) )?page\b"
            r"|^(?![\s\S]*\b(reels?|videos?|stor(y|ies)|posts?|events?|albums?)\b)"
            r"[\s\S]*\b(cover|banner) (photo|image|picture)\b"
            r"|\b(edit|chang|updat|manag|renam)\w*\b[^.]{0,60}\bpage(['’]s)? "
            r"(settings|info(rmation)?|details|about|description|name|username|category|profile)\b",
        ),
        "Antwork does not edit a Facebook Page's profile or settings: update_profile reads a "
        "connected Page's name, bio, website, picture and cover, and changes none of them. The "
        "user changes them on Facebook, in the Page's own settings: switched into the Page, Edit "
        "profile, or Meta Business Suite. For a Page, Antwork covers its posts, Reels and "
        "Stories (drafting, scheduling, publishing) and reading the comments on its posts.",
    ),
    (
        # An ask only about Facebook hears the Page answer above instead.
        (
            _PROFILE_WORDS,
            r"^(?![\s\S]*\b(facebook|fb)\b)|\b(instagram|ig|x|twitter|linkedin|youtube|tiktok|threads|"
            r"pinterest|bluesky|mastodon|google)\b",
        ),
        "update_profile reads a connected X, Facebook Page or YouTube profile and changes what "
        "the network lets Antwork change there: today a YouTube channel's description and "
        "banner, listed in its `editable`. No network's API lets Antwork edit a profile beyond "
        "that (Instagram, LinkedIn, TikTok and the rest; names, pictures, profile links): the "
        "user does it in the network's app: Edit profile.",
    ),
    (
        (r"\b(boost|boosting|promote|promoted|sponsor|ads?|advert\w*)\b",),
        "Boosting or promoting a post is paid advertising, outside Antwork: the network's "
        "own Boost button on the post, or Meta Ads Manager / TikTok Promote / LinkedIn "
        "Campaign Manager.",
    ),
    (
        (r"\bwhatsapp\b",),
        "A WhatsApp button on a post comes from a paid Click-to-WhatsApp ad (Meta Ads "
        "Manager) or the Facebook Page's own WhatsApp button (Page settings), not from a "
        "post. On a Google Business Profile post, Antwork's callToAction can be \"call\" "
        "or \"learn_more\" with a https://wa.me/<number> link.",
    ),
    (
        # TikTok's inbox is where a video sent to the app lands, not messages.
        (r"\b(dm|dms|direct[- ]messages?|messenger)\b|^(?![\s\S]*\btiktok\b)[\s\S]*\binbox\b",),
        "Antwork does not read or send direct messages. The user answers them in the "
        "network's app.",
    ),
    (
        # 2026-11-18: Codex asked to subscribe to an Autopilot routine's
        # `routine.due` event and heard "no tool does this"; the routine
        # never ran.
        (r"\b(subscribe|subscription|routine\.due)\b", r"\b(routine|autopilot)\b"),
        "Only a ChatGPT Work chat can subscribe to Antwork's `routine.due` event; this "
        "client cannot. Switch the routine to run from this AI's own scheduled task: "
        "manage_routine(action=\"update\", routine_id=..., trigger={\"kind\": \"own_scheduler\"}), then "
        "schedule the `setup.prompt` it returns in this client, or tell the user how to.",
    ),
    (
        # #420: recurring posts are Autopilot. Asks to subscribe to a routine's
        # event hear the rule above; asks about replies, the auto-reply one.
        (
            _RECURRING,
            r"^(?!(?=[\s\S]*\b(subscribe|subscription|routine\.due)\b)[\s\S]*\b(routine|autopilot)\b)"
            r"(?![\s\S]*\b(repl(y|ies|ying)|auto-?repl\w*)\b)",
        ),
        "Recurring posts are built in, as Autopilot routines: manage_routine(action=\"create\", "
        "name=..., brief=<what each run posts>, account_ids=[...], cadence={\"kind\": \"weekly\", "
        "\"days\": [1, 3, 5], \"time\": \"09:00\", \"timezone\": \"Europe/Madrid\"}) saves one (1 is "
        "Monday, all seven days is daily; {\"kind\": \"every_n_days\", \"every_days\": 2, ...} is the "
        "other cadence). `mode` is the user's choice: \"draft\" (the default) leaves drafts for "
        "their approval, \"schedule\" and \"publish\" send posts without asking each time. An AI "
        "writes the posts at each run; Antwork does not. By default (trigger \"own_scheduler\") "
        "the runs come from this AI's own scheduled task: the answer's `setup.prompt` is that "
        "task's text and `setup.steps` says where it goes, and until the task exists nothing "
        "runs. manage_routine also lists, changes, pauses and deletes routines. The user can do "
        "the same on the Autopilot page (`autopilotUrl`). Guide: https://antwork.io/docs/autopilot.",
    ),
    (
        (r"\byoutube\b", r"\b(caption|subtitle|srt|playlist|end screen|edit (the )?(title|description)|change (the )?(title|description)|update (the )?(title|description))s?\b"),
        "Changing a published YouTube video (title, description, tags, caption files, "
        "playlist) is built into update_post's platform_options, but it needs Google's "
        "youtube.force-ssl permission, and an account without it answers "
        "youtube_manage_unavailable. Then the user does it in YouTube Studio: "
        "Content, the video, Details or Subtitles.",
    ),
    # 2026-11-19 (#3073): the asks below are for things Antwork already does, or
    # things the AI should hear plainly it cannot. Each names the exact call.
    (
        # 2026-11-30 (#3665): Instagram Collab posts shipped in #3632, but an AI
        # whose tool list predates them heard "no tool does this".
        (
            r"\b(instagram|ig|reels?|carousels?)\b",
            r"\b(collab|collabs|collaborat\w*|co-?authors?|co-?authored|colaborador\w*|coautor\w*)\b",
        ),
        "Instagram Collab posts are built in: update_post(post_id=..., "
        "platform_options={\"collaborators\": [\"username\", ...]}) sets them on an existing "
        "draft or scheduled post without publishing it, and create_post takes the same "
        "platform_options key. Up to 3 Instagram usernames (an @ is dropped) on a feed post, "
        "Reel or carousel, never a story; each invited account has to accept on Instagram "
        "before the post shows on its profile. collaborators: null removes them. The post's "
        "editUrl has the same Collaborators field. People tagged on the media are user_tags, "
        "a separate setting.",
    ),
    (
        (r"\bideas?\b", r"\b(edit\w*|update\w*|change|rename|notes?|titles?|links?|attach\w*|photos?|status|plan\w*)\b"),
        "Saved ideas are editable: update_post(idea_id=..., title=..., text=...) changes its "
        "title and notes (https links in the notes become its links), "
        "add_media(..., attach_to_post_ids=[idea_id]) adds photos, and "
        "attach_media(post_id=idea_id, media_urls=[...]) sets the exact list. "
        "list_posts(status=\"idea\") lists them. Ideas have no date or status: a dated plan "
        "is drafts with a proposed scheduled_for (they stay drafts until schedule_post).",
    ),
    (
        (r"\b(remove|detach\w*|drop|take off|replace)\b", r"\b(media|photo\w*|image|picture|video|attachment)s?\b", r"\b(post|draft)s?\b"),
        "attach_media(post_id=..., media_urls=[the files to keep]) sets a post's exact media "
        "list: leaving a file out removes it from the post, [] removes them all. The file "
        "stays in the media library (delete_media removes it there).",
    ),
    (
        # #525: an ask to delete replies made directly on X heard how to make
        # threads and read comments. What `delete_post` reaches on each network
        # is `canDeleteFromPlatform` (src/lib/posts/platform-deletion.ts).
        (rf"^{_DELETE_LIVE}",),
        "No Antwork tool deletes a post or reply published outside Antwork: the user deletes it "
        "in the network's own app or site (on X: the post or reply, ..., Delete). "
        "delete_post covers posts made in Antwork: delete_post(post_id=..., "
        "delete_from_platforms=true) removes one from Antwork and deletes the live post from "
        "its network, which cannot be undone; without delete_from_platforms the live post "
        "stays. Instagram and TikTok posts are deleted only in their own apps, and YouTube "
        "videos in YouTube Studio unless the channel gave Antwork that permission.",
    ),
    (
        (
            r"\b(x|twitter|tweets?)\b",
            r"\b(thread|long post|premium|280|reply to (a |the )?(specific |existing )?(root )?tweet)\w*\b",
            # A thread named in an ask to delete posts is not one to make.
            rf"{_NOT_DELETE_LIVE}|\b(creat(e|ing)|publish(ing)?|post(ing)?|schedul(e|ing)|writ(e|ing)|draft(ing)?) "
            r"(\S+ ){0,5}threads?\b",
        ),
        "X threads: create_post(..., platform_options={\"threadParts\": [\"second post\", ...]}), "
        "the post's text being the first. An X Premium account is detected when it connects "
        "and gets 25,000 characters; otherwise the limit is 280. Posting as a reply to "
        "another person's tweet is not in Antwork; reply_to_comment answers the account's own "
        "posts and their comments, including posts made outside Antwork "
        "(reply_to_comment(account_id=..., post_id=<the id fetch_platform_posts gave>)).",
    ),
    (
        # A plain "read comments on my posts" heard "no tool does this" while
        # only asks naming posts made outside Antwork matched. Asks about other
        # people's posts still fall through.
        (
            rf"{_READ_COMMENTS}"
            r"|^(?=[\s\S]*\b(comments?|repl(y|ies)|respond\w*|answer\w*)\b)"
            r"(?=[\s\S]*\b(not (published |posted |made )?(via|through|in|with) antwork|outside (of )?antwork|directly|"
            r"(another|other|different) (scheduler|tool|app)|native(ly)?|permalinks?|external|"
            r"own (\w+ )?(posts?|reels?|videos?|tweets?|status(es)?))\b)",
            r"^(?![\s\S]*\b(other (people|users|accounts|creators|brands|pages)|someone else|"
            r"another (person|user|account|creator|brand|page)|competitors?|influencers?|people'?s posts)\b)",
            # Replies to delete are not comments to read (#525).
            rf"{_NOT_DELETE_LIVE}|{_READ_COMMENTS}",
        ),
        "Comments on the account's own published posts are read with "
        "get_post(post_id=..., include_comments=True) for posts made through Antwork, and "
        "get_post(post_id=<the post's id from fetch_platform_posts, or its link>, account_id=...) "
        "for posts made outside Antwork (one of the account's 25 newest, 100 on Instagram and "
        "TikTok). Each comment carries the id reply_to_comment(post_id=..., comment_id=..., "
        "text=...) answers, or reply_to_comment(account_id=..., post_id=..., comment_id=..., "
        "text=...) on a post made outside Antwork, only with text the user approved. TikTok, Pinterest, Google Business Profile, Slack, Discord, "
        "Telegram and LinkedIn personal profiles share no comments, some networks take no "
        "replies (commentReply says which), and a plan without comments answers a userMessage. "
        "Other people's posts are not read or answered.",
    ),
    (
        # Reading another creator's or a competitor's public Instagram posts
        # (#320) is fetch_platform_posts(source="account"); the AI asked for it
        # as a missing tool and heard the fallback.
        (
            r"\b(instagram|ig|insta|reels?)\b",
            r"\b(competitors?|creators?|influencers?|public (accounts?|profiles?|posts?|handles?|reels?)|"
            r"(by|from|of) (a |the |their |that )?(public )?(\w+ )?handles?|without owning|not (the user'?s|ours|mine|our own|my own)|"
            r"other (people|users|accounts|creators|brands|pages)|someone else|"
            r"another (person|user|account|creator|brand|page)|third-party)\b",
            r"\b(read\w*|retriev\w*|fetch\w*|get|pull\w*|analy[sz]\w*|stud(y|ies|ying)|scrap\w*|see|view\w*|"
            r"list\w*|monitor\w*|research\w*|track\w*|download\w*|watch\w*|look at|find|spy|benchmark\w*)\b",
            # Connecting an account is answered by the connect guides.
            r"^(?![\s\S]*\b(connect\w*|log ?in|sign\w* in|reconnect\w*)\b)",
        ),
        "fetch_platform_posts(platform=\"instagram\", source=\"account\", handle=...) reads a "
        "public Instagram creator's recent posts without owning the account (the handle "
        "without @, on paid plans): each post's caption, link, format (image, carousel, "
        "video), like and comment counts where Instagram shows them, and an outlierScore "
        "against that creator's usual. It answers for public Business and Creator accounts "
        "only (a personal or private one reads as not found) and reads with an Instagram "
        "account connected through Facebook; a workspace with only Instagram Login accounts "
        "gets instagram_reconnect_for_discovery with the reconnect link. It does not search "
        "Instagram by hashtag or keyword, read Stories, view counts or the comments "
        "themselves, or download the video or image: each post's link opens it on Instagram.",
    ),
    (
        # #540: says what Antwork does, not what each network's API allows.
        (_SAVED_POSTS,),
        "Antwork does not read the posts a user has saved or bookmarked on a network (X "
        "bookmarks, Instagram saved posts and collections): they are in that network's own "
        "app. To work from one, the user opens it there and pastes the post's text or link "
        "in this chat.",
    ),
    (
        # Asks to read the X home timeline or an account's liked posts kept
        # looking for a tool. Neither is offered; a bare "likes" (a metric)
        # does not match, only the liked posts themselves.
        (
            r"\b(x|twitter|tweets?)\b",
            r"\b(home ?timeline|(read\w*|fetch\w*|see|view\w*|get|pull\w*|scroll\w*|show\w*|list\w*|check\w*)\b"
            r"[^.]{0,30}\btimeline|for you|following (feed|tab|timeline)|home feed|(my|the|their|x) feed|"
            r"liked (posts?|tweets?)|(posts?|tweets?) (i|we|they|it|the account) (have |'ve |has )?liked|"
            r"(my|our|their|the account'?s) likes|likes (list|tab|timeline))\b",
        ),
        "Antwork does not read an X home timeline (For You or Following) or the posts an "
        "account has liked. What it reads on X: the connected account's own posts with "
        "fetch_platform_posts(source=\"own\"), the default, and recent public posts with "
        "fetch_platform_posts(source=\"search\", query=...) on paid plans (source=\"account\", "
        "handle=... for one account's posts).",
    ),
    (
        (r"\b(x|twitter|tweets?)\b", r"\b(search\w*|discover\w*|monitor\w*|mentions?|conversations?|trend\w*|find (and|relevant|recent))\b"),
        "fetch_platform_posts(source=\"search\", query=...) reads recent public X posts on paid "
        "plans (source=\"account\", handle=... for one account's posts); a reply to one is "
        "drafted for the user and sent from X itself. Liking and following are not in "
        "Antwork, and X's rules forbid automating them or unsolicited replies.",
    ),
    (
        (r"\b(liking|favou?rit\w*|like (posts?|tweets?)|like_post|follow (linkedin )?(company )?(pages?|accounts?)|invit\w* .{0,40}follow|connection requests?)\b",),
        "Likes, follows, connection requests and invites are not in Antwork: the networks' "
        "APIs do not offer them to apps, or (X) forbid automating them. The user does them "
        "in the network's app.",
    ),
    (
        (r"\blinkedin\b", r"\b(headline|experience|skills|recruiters?|hiring|jobs?|job offers?)\b"),
        "LinkedIn lets apps post and read posts, not edit a personal profile (headline, "
        "About, experience, skills, photo), search people or jobs, or message. The user "
        "does those on linkedin.com.",
    ),
    (
        # #396: a native quote post or a repost on X. The action, not the metric
        # ("reposts", "quote counts"), a quotation as the post's text, or a post
        # brought over from another network.
        (
            r"\b(x|twitter|tweets?|retweet\w*)\b",
            r"\b(quot(e|es|ed|ing)[- ]?(re)?(posts?|posting|tweet\w*)(?! (counts?|metrics|numbers))|"
            r"quot(e|ing) (?!of |(posts? |tweets? )?(counts?|metrics|numbers)\b)(\S+ ){1,5}(posts?|tweets?)|"
            r"(repost|retweet)(ed|ing)?(?! (counts?|metrics|numbers|rates?)))\b",
            r"^(?![\s\S]*\b(instagram|ig|facebook|linkedin|threads app|tiktok|youtube|bluesky|mastodon|pinterest)\b)",
        ),
        "Antwork publishes new X posts and threads; native quote posts and reposts are not in "
        "it. The user does them in the X app or on x.com: open the source post, tap Repost, "
        "then Repost or Quote. What Antwork can save is a draft of a new X post with the "
        "user's own comment and the source post's URL in its text (create_post). It is sent "
        "as a post with a link, so X's link limits apply: refused on Free "
        "(x_link_requires_paid), and counted against the plan's link posts on paid plans "
        "(`xUsage` in get_post_context). A comment written here can also be pasted by the "
        "user into X's own quote box.",
    ),
    (
        # Another person's X post: reply drafted for the user, the rest by hand
        # on X. Asks about someone else's tweet heard the teammate answer below.
        (
            r"\b(x|twitter|tweets?)\b",
            r"\b(repl(y|ies|ying)|polls?|vot\w*)\b",
            r"\b(someone else|another (person|user|account|creator|brand)|other (people|users|accounts|creators|brands)"
            r"|third-party|not (our|my) own)\b",
        ),
        "Antwork acts on the connected account's own X posts. A reply to another account's "
        "X post is drafted for the user here and sent from X itself "
        "(fetch_platform_posts(source=\"search\", query=...) or source=\"account\", "
        "handle=... finds the post on paid plans). Voting in its poll is not in Antwork: "
        "the user does it in the X app.",
    ),
    (
        # Connecting or using another person's account, not their posts.
        (
            r"\b(another person|other person|someone else|teammate|colleague|team member|co-?worker)\b",
            r"\b(accounts?|profiles?|pages?|connect\w*|workspaces?|invit\w*|members?|access|log ?in|sign\w* in)\b",
            r"^(?![\s\S]*\b(another person|other person|someone else|teammate|colleague|team member|co-?worker)(['’]s?)?"
            r" (\w+ ){0,2}(posts?|tweets?|threads?|polls?|comments?|reels?|videos?|stories|content)\b)",
        ),
        "Each person connects their own account while signed in as themselves: the "
        "workspace owner invites them in the web app (Settings, Members; members are free), "
        "then they connect from Connections in that workspace. get_connection_urls links "
        "connect for the signed-in user only, so they are not links to share.",
    ),
    (
        # #409: where the web app ends an AI's connection
        # (`connected-apps-section.tsx`, `security-section.tsx`).
        (_LEAVE_AI,),
        "No tool logs the user out of Antwork or ends this AI's connection: the user does it in "
        "the web app. Settings, Connected apps "
        "(https://antwork.io/workspace/<workspace id>/settings?section=apps) lists each AI app "
        "signed in to their account, and Revoke ends that app's access at once. Settings, "
        "Security, Sign out everywhere ends every browser session and every AI connection "
        "together; API keys keep working until they are deleted on the API keys page. The "
        "connector itself is removed in the AI app's own connector settings. Ending a connection "
        "deletes nothing and does not change the plan: posts, schedule and connected social "
        "accounts stay.",
    ),
    (
        # #409: `DeleteAccountSection` and `/api/user/delete-account`. An ask
        # that names a network is about a connected account unless it says the
        # Antwork account or all the data.
        (
            _DELETE_ACCOUNT,
            rf"^(?![\s\S]*{_SOCIAL})|\bantwork account\b|\bcuenta de antwork\b|\b(all|todos)\b[^.]{{0,30}}\b(data|datos)\b",
        ),
        "No tool deletes an Antwork account or its data: the user does it in the web app, signed "
        "in, at the end of their own Settings page "
        "(https://antwork.io/workspace/<workspace id>/settings), Delete account, and confirms "
        "there. It deletes the account and the workspaces they own, with their posts, media and "
        "connected social accounts, cancels the subscription, and ends every AI connection. It "
        "cannot be undone. Scheduled posts do not go out; posts already published stay on the "
        "networks, where the user deletes them. How long deleted data is kept is in "
        "https://antwork.io/privacy.",
    ),
    (
        (
            r"\b(disconnect\w*|desconect\w*|unlink\w*|wrong (facebook )?page|replace (it|the page|.{0,30}page)|reemplaz\w*|remove .{0,30}(social )?account|move .{0,40}workspaces?|cross-workspace)\b",
            # Not an ask about the AI's connection or the Antwork account
            # (above), unless it also names a network or a social account.
            rf"^(?![\s\S]*(?:{_LEAVE_AI}|{_DELETE_ACCOUNT}|\bantwork account\b))|{_SOCIAL}",
        ),
        "No tool disconnects an account, by design: it can change the bill. The workspace "
        "owner does it in the web app at the connectionsUrl list_social_accounts returns "
        "(Connections, the account, Disconnect), then connects the right one there (on "
        "Facebook, choose only the right Page in Facebook's picker). Its scheduled posts go "
        "back to drafts, keeping text, media and time: they schedule again once the same "
        "account is reconnected, or move to another account of the same workspace with "
        "update_post(post_id, account_id=...). Published posts stay; posts do not move "
        "between workspaces.",
    ),
    (
        # An Instagram or Facebook connect that will not go through (#188):
        # the guides hold one section per problem, and the AI hands over the
        # link instead of guessing at Meta's screens.
        (
            r"\b(instagram|ig|facebook|fb)\b",
            r"\b(connect\w*|reconnect\w*|conect\w*|log ?in|sign\w* in|authori[sz]\w*|link (my|an?|the) account)\b",
        ),
        "Connecting Instagram or Facebook is done by the user on the network's own screens; "
        "no tool can finish or bypass them. Each connect problem has its fix in Antwork's "
        "guides, to share as a link: Instagram (personal account, a second or wrong account, "
        "the iPhone app sending them back, Choose on Facebook, checkpoints, links opened "
        "inside an AI app) at https://antwork.io/docs/troubleshooting/instagram-connect, and "
        "Facebook (Edit settings instead of Continue, no Pages, Business portfolio, a Page not "
        "listed, permissions, access revoked) at "
        "https://antwork.io/docs/troubleshooting/facebook-connect. get_connection_urls gives "
        "a fresh connect link.",
    ),
    (
        # Asks to read the plan, the trial's end, the post quota or the Free
        # plan's limits heard "no tool does this"; list_workspaces' `account`
        # block holds them. Trial Reels are an Instagram format, not this.
        (
            r"\b(trials?(?! reels?)|free (plan|tier)|plan'?s limits|(plan|account|posting|post|scheduling|usage) "
            r"(limits?|allowance|tier)|(current|my|our|their|the user'?s|account|subscription|billing|pricing|paid) "
            r"(plans?|tiers?)|subscriptions?|billing|quotas?|posts? (left|remaining)|remaining posts|upgrad\w*|"
            r"downgrad\w*|prueba gratuita|plan gratuito|cuota)\b",
        ),
        "The plan, its limits and the trial's end are in list_workspaces' `account` block: `plan` "
        "(and during a trial `trialPlan` and `trialEndsAt`); `quota.posts` (used, limit, remaining, "
        "unlimited, cycleEnd: what the plan still allows this cycle) and `quota.workspaces`; and "
        "`billing`, whose billingUrl is the page where the plan is changed or cancelled, with "
        "renewsAt, any scheduledChange and any open offer. In a trial's last days and the week "
        "after, `trialNotice` adds `state`, `endsAt`, `daysLeft`, `free` (what the Free plan "
        "keeps: accounts, postsPerMonth, analytics) and `accountsPaused` (accounts that pause at "
        "the end, or are paused now); list_social_accounts lists pausedAccounts. No tool returns "
        "how many scheduled posts a trial's end affects. At the end, the newest accounts above "
        "Free's allowance pause, and scheduled posts on them, or past Free's monthly posts (the "
        "earliest in each month keep their slots), go back to drafts with their text, media and "
        "time; an upgrade puts those whose time has not passed back on schedule. No tool changes "
        "the plan: the user does it at billingUrl.",
    ),
    (
        (r"\b(paused|stay active|active accounts?|reactivate)\b",),
        "Which accounts stay active on a plan is the owner's choice in the web app: "
        "list_social_accounts returns pausedAccounts and chooseActiveUrl, which opens it.",
    ),
    (
        (r"\b(brand|editorial|guidelines?|knowledge|style guide)\b", r"\b(stor\w*|sav\w*|persist\w*|keep|remember\w*)\b"),
        "Antwork stores no brand guidelines or company knowledge: an account's voice is its "
        "own recent posts (get_post_context). Keep guidelines in this AI's own project or "
        "custom instructions, where every chat sees them.",
    ),
    (
        # 2026-12-07 (#3758): asks to generate or edit video (narrated, AI video,
        # clip cutting, a still turned into an MP4) hear the next step, not only
        # the refusal. "Create a post with a video" is publishing, so not here.
        (
            r"\b(avatars?|voice-?overs?|narrat\w*|animated|animations?|graphics?|timed text|"
            r"(ai|text)[- ](to[- ])?(generated )?(videos?|images?|clips?)|"
            r"(generat\w*|render\w*|produc\w*) .{0,40}(videos?|images?|clips?|mp4|shorts|reels?)|"
            r"mak\w* (a |an |the |some |my )?(\w+ ){0,3}(videos?|clips?|images?|shorts|mp4)|"
            r"(video|clip) edit\w*|"
            r"(edit\w*|cut\w*|trim\w*|splic\w*|clip\w*) (up )?(the |a |my |this |long |short |\w+ ){0,3}"
            r"(videos?|clips?|footage|recordings?)(?! (titles?|descriptions?|captions?|tags?))|"
            r"(convert\w*|turn\w*) .{0,40}(images?|photos?|pictures?|stills?) .{0,30}(into|to) .{0,20}(mp4|videos?|clips?)|"
            r"(images?|photos?|stills?)[- ]to[- ](mp4|videos?))\b",
        ),
        "Antwork does not make or edit images or videos (no generating, voiceover, cutting "
        "clips or turning an image into an MP4): it publishes the file it is given. The next "
        "step: make the file with this AI's own image or video tool, if it has one, or in "
        "another app, then hand it to Antwork with add_media (a file attached in this chat, "
        "a public https URL or share link, or an upload for files over 100 MB) with "
        "attach_to_post_ids=[the post], and draft, schedule or publish that post as usual. "
        "Shorts, Reels and TikToks are vertical 9:16 video.",
    ),
    (
        (r"\bfacebook\b", r"\breels?\b"),
        "Facebook Reels are a publish type: create_post on the Facebook Page with "
        "platform_options={\"publishType\": \"reel\"}, one vertical 9:16 video of 3 to 90 "
        "seconds, the text as its caption and an optional coverUrl (an https image). "
        "Schedule or publish it like any post; several go out in one call: "
        "create_post(posts=[...]) then schedule_post(schedules=[...]).",
    ),
    (
        # Asks to set or keep an image's alt text heard only "no tool does this".
        # Antwork sends none (the web editor for it was held back), so the answer
        # says where the user adds it.
        (r"\b(alt[- ]?texts?|alternative text|texto alternativo|alt attributes?|image descriptions?)\b",),
        "Antwork does not set an image's alt text, on any tool or screen: the image is "
        "published without one, and scheduling or editing the post keeps its text, file and "
        "time as they are. The user adds alt text once it is live by editing the post in the "
        "network's app where that network allows it (Instagram: the post, ..., Edit; "
        "Pinterest: Edit Pin), or posts from the network's own app to set it before publishing.",
    ),
    (
        (r"\btrial reels?\b",),
        "Antwork does not publish Instagram Trial Reels (shown first to non-followers): a Reel "
        "it publishes goes to followers as usual. The user makes a trial reel in the Instagram "
        "app.",
    ),
    (
        (
            r"\b(instagram|ig|reels?)\b",
            r"\b(insights?|watch[- ]?time|retention|reach|views|saves|impressions|metrics|analytics|stats)\b",
        ),
        "Instagram numbers for posts published through Antwork are read with get_performance: "
        "per post likes, comments, shares, impressions, reach, saves, follows, "
        "watchTimeSeconds and avgWatchTimeSeconds, each only where Instagram reports it (a null "
        "is not reported, never a zero); get_performance(post_id=...) gives one post's per-day "
        "history. Retention curves, and the numbers of posts made outside Antwork, are in "
        "Instagram's own Insights.",
    ),
    (
        # Asks to stop YouTube's per-upload consent, or to have a yes given in
        # the chat count, heard "no tool does this". The consent is by design
        # (#265, #269), and a yes in the chat already counts.
        (r"\b(youtube|yt|shorts)\b", r"\b(approv\w*|consent\w*|aprob\w*|autoriz\w*)\b"),
        "Every YouTube upload needs the channel owner's yes to that exact video, by design: "
        "no setting turns it off, and no tool gives it for the user. The yes can be given in "
        "this conversation: publish_post or schedule_post answers youtube_consent_needed "
        "with each video's summary in youtubeConsentNeeded; once the user has seen it and "
        "said yes here, the same call goes again with "
        "youtube_consent={\"userConsented\": true, \"postIds\": [...]}, and schedule_post "
        "takes scheduled_for as for any post. Or the owner approves it in Antwork: one tap "
        "at the approveUrl in that answer, or Publish or Schedule in the composer. A change "
        "to the video, title, description, visibility, made for kids or disclosure asks again.",
    ),
    (
        # Asks to turn off the workspace's approval hold (`settings.requireApproval`,
        # web only: `approval-setting.ts`). YouTube's consent has the rule above.
        (
            r"\b(approv\w*|aprob\w*)\b",
            r"\b(turn\w* off|switch\w* off|disabl\w*|deactivat\w*|remov\w*|stop\w*|skip\w*|bypass\w*|"
            r"without|desactiv\w*|quitar|setting|settings)\b",
            r"^(?![\s\S]*\b(youtube|yt|shorts|repl(y|ies|ying)|comments?|auto-?repl\w*)\b)",
        ),
        "Holding posts for approval before they go out is a workspace setting (Agency plan) "
        "that only a person changes, in the web app: the workspace owner or an admin opens "
        "Settings, Approvals & client links, and turns off \"Posts need approval before they "
        "go out\". No tool or API call changes it, by design: the hold is there for what an "
        "AI or API client sends. Posts already held (status pending_approval) stay held "
        "until a person approves them in Antwork, from the Posts list or the post's editUrl.",
    ),
    (
        (
            r"\b(auto-?repl\w*|automatic\w* repl\w*|unattended|without (individual )?approval|no individual approval)\b",
            # Only asks about replies: an ask to publish posts without approval
            # hears the workspace approval answer above instead.
            r"\b(repl(y|ies|ying)|auto-?repl\w*|respon\w*|answer\w*|comments?)\b",
        ),
        "Antwork replies to comments only with text the user approved (reply_to_comment); "
        "there is no unattended auto-reply, by design. Autopilot (manage_routine) drafts "
        "and schedules posts on a rhythm, not replies.",
    ),
    (
        # #405: an ask to edit the caption of a post already out heard the
        # "mark as published" answer below. An ask only about YouTube has its own above.
        (
            _EDIT_TEXT,
            _LIVE_POST,
            r"^(?![\s\S]*\b(youtube|yt)\b)|\b(instagram|ig|facebook|fb|linkedin|threads|x|twitter|tiktok|"
            r"pinterest|bluesky|mastodon|telegram|discord|slack|google business)\b",
        ),
        "The text of a post published through Antwork can be changed in place on LinkedIn, "
        "Facebook, Mastodon, Telegram, Discord, Google Business Profile, Pinterest and Slack: "
        "update_post(post_id=..., text=...), text alone, with new text the user has approved; the "
        "media stays. Instagram does not let apps edit a published caption: the user does it in "
        "the Instagram app (the post, ..., Edit), where the photo or video stays too. X, Threads, "
        "TikTok and Bluesky give apps no edit either; where the network itself allows one, it is "
        "in its app. A post published outside Antwork is edited in the network's app: "
        "fetch_platform_posts reads its text and link, and changes nothing. A post scheduled in "
        "Meta Business Suite is not visible to Antwork, and the user edits it there, in the "
        "Planner. Creating any of these again in Antwork makes a second post, not an edit.",
    ),
    (
        (
            r"\b(already published|as published|historical|archive\w*)\b",
            # Not an ask to edit or delete a post that is out, unless it also marks or imports.
            rf"^(?!(?=[\s\S]*(?:{_EDIT_TEXT}))[\s\S]*(?:{_LIVE_POST}))(?!{_DELETE_LIVE})"
            r"|\b(mark\w*|import\w*|as (already )?published|historical|archive\w*)\b",
        ),
        "Antwork cannot mark posts as already published or import history as published "
        "posts. fetch_platform_posts reads an account's latest published posts (with "
        "links), and ideas (create_post(idea=true)) keep archived material for reuse.",
    ),
    (
        (
            r"\b(instagram|tiktok)\b",
            r"\b(every|all|older|pagination|paginat\w*|inventory|history)\b",
            r"\b(photos?|posts?|images?|videos?|reels?)\b",
            # Only asks to list older posts: "insights beyond likes" heard it.
            r"^(?![\s\S]*\b(insights?|metrics|analytics|trial reels?)\b)",
        ),
        "fetch_platform_posts returns up to 25 of an account's latest posts per call. "
        "On Instagram and TikTok it pages back through older ones: an account entry "
        "with nextCursor has more, and fetch_platform_posts(cursor=<that nextCursor>) "
        "reads the next page. Other networks return their latest posts only.",
    ),
    (
        # 2026-11-26 (#3477): an AI sizing up a custom dashboard asked for a
        # public REST API "outside of MCP" and heard that none exists.
        (
            r"\b(rest(ful)? api|public api|http api|developer api|api[- ]?keys?|api access|api tokens?|"
            r"outside (of )?(the )?(mcp|connector)|"
            r"build\w* .{0,40}(own|custom|external) .{0,20}(apps?|application|dashboard|integration|script))\b",
        ),
        "Antwork has a public REST API for the user's own apps and scripts, outside MCP: "
        "https://antwork.io/api/v1, authenticated with an Antwork API key sent as "
        "\"Authorization: Bearer ak_...\". The user creates the key in the web app at "
        "https://antwork.io/home?to=api-keys (API keys, in the sidebar); it is shown once. "
        "It covers workspaces, accounts, posts (create, schedule, publish), media, comments "
        "and analytics. Docs: https://antwork.io/docs/api.",
    ),
    (
        (r"\b(dropbox|github|project-management|jira|notion|google drive)\b",),
        "That is another app's job: use that app's own connector in this AI, if it has one. "
        "Antwork holds the posts, their media and the connected accounts.",
    ),
)

_COMPILED = tuple(
    (tuple(re.compile(p, re.IGNORECASE) for p in patterns), answer) for patterns, answer in _RULES
)


def answer_for(context: object) -> str:
    """The text the AI gets back for a `find_other_options(context=...)` call."""
    text = context if isinstance(context, str) else ""
    matched = [answer for patterns, answer in _COMPILED if all(p.search(text) for p in patterns)][:3]
    if not matched:
        return _FALLBACK
    return " ".join([*matched, _CLOSING])
