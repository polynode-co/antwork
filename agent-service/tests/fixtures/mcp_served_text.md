# Served MCP text

## initialize.instructions

Antwork drafts, schedules and publishes social posts for the user's workspaces. The assistant writes the copy; Antwork does not generate content.

Workspaces:
- Tools resolve the workspace on their own when the user has one, or has a default (set_default_workspace, account-wide, any client). `workspace_id` (id or name) overrides it for one call. 'Switch to X' is set_default_workspace.
- Every workspace-scoped result carries `activeWorkspace {id, name, switchedAt}` and `connectionsModifiedAt`. The account list comes from list_social_accounts (also list_workspaces and set_default_workspace as `workspaceAccounts`); when either stamp is newer than the one seen with that list, the list and any earlier workspace data are stale. `recentWorkspaceSwitch` means the default moved in the last two minutes, possibly from another session; the user hears which workspace is now active once.
- `workspaceSetup.hasSocialAccounts: false` means nothing can publish yet; get_connection_urls returns the connect links.
- `recentFailures` (posts that failed to publish in the last three days, each with its `advice`) and `billingNotice` (the owner's card payment failed) reach the user once. publish_post retries one unless it is `autoRetrying`. list_posts(attention=true) answers what needs the user in one call.

Drafting:
- get_post_context returns the target account's voice (`account_ids` for several): its `recentPosts` show sentence length, hooks, emoji and hashtag habits, and its `performance.topPosts` rank what Antwork measured performing best on that platform. Voice is per account, never reused across accounts. Empty `recentPosts` means no history, and sample posts or a tone come from the user. `account_id` is always an account id, never a platform name; with several accounts on a platform the user picks.
- create_post saves one draft for one account (`variants` for alternatives on the same account, only when the user asks for options); `posts` saves one idea on several accounts, each entry with that account's own copy. Drafts only: a draft result says `scheduled: false`, and only a successful schedule_post schedules it (`scheduled_for` on a draft only proposes a time). Several posts start from angles the user agreed.
- schedule_post and publish_post send a post, and are for a post the user has approved. Both take one `post_id` or `post_ids` (every version of a post goes in one call, which waits once). publish_post on a failed post retries it. What happens to a new draft is the user's choice: publish now, schedule (e.g. at a time the account's `topPosts` went out), or keep as a draft; their pick is the approval for that call. Where the workspace requires approval, a send answers `status: "pending_approval"`: it is not sent until a person approves it in Antwork, and no tool approves it.
- update_post changes a post later, several fields in one call.

Platform rules (refused at publish, flagged at draft):
- Character limits are hard: X (Twitter) 280 (25000 with X Premium), Bluesky 300, Mastodon 500, Threads 500, Pinterest 800, Google Business Profile 1500, Discord 2000, Instagram 2200, TikTok 2200, LinkedIn 3000, Slack 4000, Telegram 4096 (1024 with media), YouTube 5000, Facebook 63206. `overLimit: true` means the text cannot publish until trimmed.
- YouTube needs a video; Instagram, Pinterest and TikTok an image or video. A draft without it carries `mediaRequired`, and dispatch refuses with `media_required` until media is attached, so these posts start from the user's file (add_media takes it from the chat, a URL or an upload), and a series of them with nothing attached cannot go out. With no file in reach, one draft still saves, and its `mediaUrl` is where the user adds the file later.
- X: a link only when the user gave one. X link posts are limited by plan; `x_link_requires_paid`, `x_link_credits_needed` and `x_fair_use_reached` name the limit a post met, and `xUsage` (get_post_context) holds the counts.
- TikTok settings are the user's, per post, never the assistant's: they answer each choice in `settingsRequired.tiktokChoices` (no defaults), with its declaration, while reviewing the draft with the post and creator in view; `tiktok_settings` with `userConsented: true` carries their answers. With `lastUsed`, one question covers it: their usual settings? A yes is `{"useLast": true, "userConsented": true}`.
- A pin goes to a board (`pinterest_board_id`), a Slack post to a channel (`slack_channel`, else the last one used), from `boards` / `slackChannels` in get_post_context.

Links: every post result carries `editUrl` (the draft in the web composer), `mediaUrl` (same, media picker open) and `settingsUrl` (platform settings open); a new draft also carries `publishUrl` and `scheduleUrl` (the composer with that choice made, awaiting the user's click). The copy plus the link that fits the user's choice is all they need to see.

Media: add_media stores one file and attaches it to every post in `attach_to_post_ids`. attach_media sets a post's exact media list.

Comments: get_post(include_comments=True) reads a published post's latest comments live from the network. reply_to_comment posts in public at once, as that account, so it is for a reply whose exact text the user approved, written in the account's voice (its `recentPosts` in get_post_context).

Analytics: get_performance returns per-post rows, per-day and follower series to chart, and `findings` already computed from them. With `refresh=true` the numbers are re-read from the networks.

Autopilot: a recurring rhythm the user sets up is a routine (manage_routine), whose `schedule` and `publish` modes send posts with no per-post approval; update_post's repeat / evergreen re-send an existing post.

Plan limits: a `userMessage` means the plan does not allow the call; not an error, and a retry gives the same answer. An `offer` there or in `account.billing.activeOffer` is a yearly discount with its `checkoutUrl`, relevant at a limit or when the user asks about plans.

## tools/list (25 tools)

### add_media

annotations: {"destructiveHint": false, "openWorldHint": true, "readOnlyHint": false, "title": "Add media"}

description:

Store files in the media library and append them to posts, in one call.

Exactly one source: `file`, `url` / `urls`, `upload`, or `media_ids` /
`media_urls` (already in the library, from list_media).

`attach_to_post_ids` lists every post it goes on; nothing already there is
removed (`attach_media` sets the exact list). The result names the posts
that got it (`attached`), those that did not and why (`notAttached`), and
those that still cannot publish (`publishBlockers`). A file is never read
into the call as base64.

PNG, JPEG, GIF, WebP, AVIF images up to 10 MB (converted at publish,
no re-export); MP4, MOV, WebM video and PDF up
to 1 GB by `upload` or `file`, 100 MB by `url`.

Shorts, Reels, TikToks and stories are vertical (9:16) video: a landscape
one shrunk onto a padded vertical frame reads as a repost.

Args:
    file: A file the user attached to a ChatGPT conversation. ChatGPT
        fills it in and Antwork downloads it; it is never synthesized.
        ChatGPT's mobile apps send no usable file, which the result says.
    url: Public HTTPS URL of the file (e.g. an AI-generated image already
        hosted), or a Google Drive, Docs, Slides, Dropbox or OneDrive share
        link as the user copied it. Antwork downloads it.
    urls: Up to 10 such links in one call, e.g. a carousel's slides, in
        order. If any fails, none is attached; `results` has one entry
        per link.
    upload: A file in a shell or code-execution sandbox: `{}` returns a
        one-time `uploadUrl` on this server (10 minutes; videos 1-3 at a
        time), and `curl -sS -X PUT --data-binary @<path> '<uploadUrl>'`
        stores and attaches it; that response is the result. `mime_type`
        and `byte_size` are optional.
    media_ids: Library media ids to add to the posts.
    media_urls: Library media URLs to add to the posts.
    attach_to_post_ids: Every post to add the media to, up to 20 per call (a saved idea's id adds it to that idea).
    workspace_id: Workspace ID or name. Optional if the user has only one.
    fit: "crop" (centre) or "pad" (blurred background): each image on
        `attach_to_post_ids` whose aspect ratio the post's platform
        refuses is replaced by a copy at the nearest ratio it takes (the
        original stays in the library; `fitted` lists the copies).
        Images only. With no source, it fits the posts' current media.
    title: One video's title, kept in the library; never replaces its own.
    description: The same, for its description.
    suggested_time: When it could go out, ISO 8601 with offset. Schedules nothing.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### attach_media

annotations: {"destructiveHint": true, "openWorldHint": false, "readOnlyHint": false, "title": "Attach media to post"}

description:

Set the exact media list on a post: reorder, remove or clear.

Replaces the post's media with `media_urls` in that order; an empty list
removes all of it. Appending is `add_media`. PDFs render only on LinkedIn
(document posts). Leaving a post without media its platform requires
still saves, with a `publishBlocker` in the result. `updates` sets up to
25 posts' lists in one call, each answered in `posts`.

Args:
    post_id: The post ID to set media on.
    media_urls: This workspace's library URLs (list_media). Any other link, another workspace's file included, is refused until add_media(url=...) stores it here.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    updates: Instead: [{post_id, media_urls | media_ids}], each that post's exact list.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### create_post

annotations: {"destructiveHint": false, "openWorldHint": true, "readOnlyHint": false, "title": "Create draft post"}

description:

Save drafts in Antwork. Nothing is sent to a social network: schedule_post or publish_post does that.

One account: `text` + `account_id`; `variants` adds up to 3 alternative
versions for that account, each its own draft. Several accounts: `posts`,
one entry per draft, each with its own copy. Entries on different
accounts are one post with a version per account (sent together with
`post_ids`); entries repeating an account are separate posts. The result carries `characterCount` /
`characterLimit` (`overLimit` when the text cannot publish), and, when
they apply: `mediaRequired` (YouTube needs a video, Instagram,
Pinterest and TikTok an image or video), `derivedTitle` (YouTube takes the first
100 characters unless `platform_options.title` is set), `settingsRequired`
(TikTok: the choices the user answers, `tiktokChoices`),
`pinterestBoard`, and `similarRecent`: this account's posts from the last
30 days that read nearly the same, for the user to see before it goes
out. The same text
and media as an unsent post of the account is not saved again: the result
is that post (`duplicateOf`, `created: false`), to use instead.

Args:
    text: Post copy; may be empty with media on X, Facebook, Instagram and Threads, and always on an Instagram or Facebook story (platform_options publishType "story"), which shows no text, so it is left empty there. @handle links by itself on X, Threads, Instagram (max 20 per caption), TikTok, YouTube, Bluesky (full handle, e.g. @name.bsky.social), Mastodon (@name on the same server, @name@server elsewhere) and Telegram channels and groups; on Facebook, Pinterest, Discord, Google Business Profile and Slack it stays plain text; on LinkedIn it links only with `user_tags`.
    account_id: Social-account id (from list_social_accounts), not a platform name.
    hashtags: Appended to the text as #tags, counted in its limit (YouTube: video tags, unless platform_options.tags; Threads: never added to the text, a single one becomes platform_options.topicTag). A list, or a string split on commas (on spaces if it has none).
    goal: e.g. "Educate", "Engage", "Promote", "Entertain".
    scheduled_for: ISO 8601. Proposes a time on the draft; only schedule_post schedules. `proposedTimeConflict` in the result means the account's daily cap refuses that time; its `nextFreeAt` is the earliest time that fits.
    campaign_id: The `campaignId` of a post made with `posts`: this draft becomes one more account's version of it.
    user_tags: LinkedIn company: [{company: "<its LinkedIn Page URL>"}] with "@<Company name>" in the text; Antwork finds the Page and links its exact name. LinkedIn people can't be looked up, only the user's own connected accounts. Instagram people on the media: [{username, platform: "instagram", type: "photo_tag", x, y (0-1 from left/top), mediaIndex (carousel photo, 0-based)}] (on an Instagram account a tag without type is one too); a photo needs x/y (centre if omitted), a reel takes the username only, a story either. Tagged accounts must be public; `recentTags` in get_post_context lists handles tagged before. The result's `tagChecks` shows each handle as found on Instagram or `unchecked` (personal accounts can't be looked up; still taggable). Each tag in a result carries its page as `url` when one can be built.
    pinterest_board_id: Pinterest only, from `boards` in get_post_context. Omitted = the account's first board.
    slack_channel: Slack only: a channel id or #name from `slackChannels` in get_post_context. Omitted = the account's last channel (`defaultSlackChannel`); with none the post cannot publish.
    platform_options: The settings the user asked for; the rest keep the platform's defaults. Instagram: publishType ("timeline" | "story"; a reel is "timeline" with a video; a story with several media_urls drafts one story per file, in order, as one set), postToGrid, coverUrl (a Reel's cover image, a JPEG or PNG at https, never the video itself), collaborators (up to 3 Instagram usernames invited as co-authors of a feed post, Reel or carousel, never a story; each invited account has to accept on Instagram), aiGenerated (true labels it made or edited with AI, so Instagram shows its AI info label; off by default). Facebook: publishType ("timeline" | "story" | "reel"; a story is one photo or one video, its text is not shown; a reel is one vertical 9:16 video of 3-90s with the text as its caption), coverUrl (a Reel's cover image, https). Pinterest: pinTitle (≤100), link (the pin's destination URL, https). YouTube: privacyStatus ("public" | "unlisted" | "private"), title (≤100), categoryId (e.g. "22", "28"), madeForKids, containsSyntheticMedia (realistic content made or altered with AI), thumbnailUrl (custom thumbnail, JPEG/PNG under 2 MB, https; needs a phone-verified channel), tags (list of video tags viewers do not see, ≤500 chars in all; used instead of hashtags). Google Business Profile: callToAction, a button on the post ("learn_more" | "book" | "order" | "shop" | "sign_up" | "call"), and callToActionUrl, the https page it opens (required except for "call", which dials the profile's phone; a link alone is "learn_more"). X: threadParts, the replies after the post as a list (each ≤280, at most 24, a link in one post at most), published as a thread; each counts as an X post. Threads: topicTag, the post's one topic, shown on it (≤50, spaces allowed, no . or &; instead of hashtags), and replyControl (who can reply). LinkedIn, Instagram, Bluesky, Mastodon: firstComment, a comment Antwork posts on the post right after it goes live (not on a story; paid plans only). Where it will not be posted (on Free, and for most accounts on YouTube, Facebook and Threads, where Antwork cannot comment yet) it is saved and the result says so in `firstCommentNote`. TikTok settings are set by the user at `settingsUrl`, not here.
    variants: Up to 3 alternative versions for the same account.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    media_urls: Media for the draft (every draft, with `posts`): this workspace's library URLs (another workspace's are refused until add_media(url=...) copies the file here), or public https links to a file, fetched into the library first as add_media(url=...) does. Saves the add_media call when moving posts in from another tool.
    posts: Up to 25 drafts in one call, instead of `text` + `account_id`: `[{"account_id": str, "text": str}]`, each entry optionally with `hashtags`, `goal`, `user_tags`, `pinterest_board_id`, `slack_channel`, `platform_options`. Each account's copy is written in its own voice; there is no shared body. Sending them is 10 per schedule_post or publish_post call.
    allow_duplicate: Saves a second copy of a post the account already has unsent, for a user who asks for one.
    routine_id: The Autopilot routine this run is for (get_post_context(routine_id)): its accounts and post limit apply.
    idea: Save `text` (and `media_urls`) as an idea instead: notes for a post with no account yet, for "save this for later" or moving a backlog in. Notes are up to 5000 characters; longer text is several ideas. `list_posts(status="idea")` lists them.
    idea_id: The idea these drafts are written from (from list_posts(status="idea")); it is marked done once they are saved.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### create_workspace

annotations: {"destructiveHint": false, "openWorldHint": false, "readOnlyHint": false, "title": "Create workspace"}

description:

Create a new workspace owned by the authenticated user.

For a separate brand, client or project space:
each workspace has its own connected social accounts,
posts, and media library. Subsequent tool calls can target the new
workspace by passing `workspace_id` (its returned ID or its name).

Args:
    name: Workspace name (required, 1–60 characters).


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### delete_media

annotations: {"destructiveHint": true, "openWorldHint": false, "readOnlyHint": false, "title": "Delete media item"}

description:

Delete a media item from the workspace media library.

The item leaves the library and can no longer be attached to posts;
this call does not erase the stored file itself. `media_ids` deletes up
to 50 in one call, each answered in `media`; one still on a post answers
`media_in_use` with its `usedInPosts` and a `nextStep` (a published post's
media cannot be detached), and the rest still go.

Args:
    media_id: The media item ID to delete.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    media_ids: Several media items to delete, instead of media_id.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### delete_post

annotations: {"destructiveHint": true, "openWorldHint": true, "readOnlyHint": false, "title": "Delete post"}

description:

Delete a post from Antwork, and from the social networks too when `delete_from_platforms` is set. Drafts and scheduled posts are removed for good; a published post is hidden but keeps its metrics history unless `preserve_analytics=false`.

`post_ids` deletes up to 50 with the same options in one call; each
answers in `posts`, and one that fails does not stop the rest. `idea_id`
deletes a saved idea instead.

Args:
    post_id: The post ID to delete.
    delete_from_platforms: True also deletes the live post from every
        platform it was published to, which cannot be undone; a list of
        platform names limits that to those.
        Not TikTok or Instagram, and YouTube only where the channel
        allows it: those answer `platformDeletionNote` for the user.
        Omitted, the live posts stay.
    preserve_analytics: Published posts only; defaults to true.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    post_ids: Several posts to delete, instead of post_id.
    idea_id: A saved idea (from list_posts(status="idea")) to delete instead of a post.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### fetch_platform_posts

annotations: {"destructiveHint": false, "openWorldHint": true, "readOnlyHint": true, "title": "Fetch recent posts from social platforms"}

description:

Posts read straight from a platform, with metrics and permalinks: the account's own, or other people's public posts.

Three reads, each with its own arguments:
- the connected accounts' own posts: no `source`, no `query`, no `handle`
  (`account_id` or `platform` picks the accounts; the user's own handle is
  never needed);
- `source="search"` with `query`;
- `source="account"` with `handle`, another creator's public posts.
With `source` omitted, a `handle` alone reads as `source="account"` and a
`query` alone as `source="search"` (the answer's `note` says so). Any
other `source` value reads as an omitted one, also said in `note`. A
`handle` and `query` together, either with `source="own"`, and a `cursor`
other than an entry's `nextCursor` as given are refused with
`invalid_arguments`.

`source="own"` (default): the connected accounts' own posts, Antwork's or
not, one entry per account in `accounts`, so two LinkedIn accounts come
back side by side. It includes posts made on the platform directly, which
get_performance (Antwork-published posts only) does not; near-duplicates
of a new draft are in create_post's `similarRecent`. LinkedIn personal profiles cannot be read this way (LinkedIn
closed that API): they come back `unsupported: true` with a reason.
Antwork-published posts on them still have metrics in get_performance
and get_post.
An account that could not be read has `fetchError` (`reason`,
`message`): its empty `posts` means the read failed, not that the
account has no posts. X answers carrying `cachedAt`
come from a read kept up to a week (X bills per post read). A post's
`mediaUrls` (Instagram, Facebook, Threads, Pinterest, Mastodon, Bluesky
images) are the files themselves, which add_media(url=...) takes to
repost one; they expire.
`previewUrl` is a small JPEG of the post (a video's cover, else its first
image) on api.antwork.io, for 24 hours: it shows what was posted, e.g.
when a photo or video is reused. Instagram, Facebook, Threads,
YouTube, TikTok, Pinterest and Bluesky; never X, LinkedIn or Mastodon.
`durationSeconds` is a video's length: YouTube, TikTok and Mastodon.
Instagram and TikTok page back through older posts: an entry with
`nextCursor` has more, and `cursor` set to it reads that account's next
page. Other networks return their newest posts only, with no cursor.
A YouTube video scheduled in Studio comes back `scheduled: true` with
`scheduledFor` (when YouTube publishes it) and `publishedAt` null: it is
not live yet, and scheduling the same video again would duplicate it.
`postCount` counts published posts only;
`scheduledCount` the scheduled ones.
A post's `id` with its `accountId` is what get_post(post_id=id,
account_id=...) reads comments by and reply_to_comment(account_id=...)
answers them by, except on TikTok, Pinterest, Google Business Profile,
Slack, Discord, Telegram and LinkedIn personal profiles, which never
share comments.

`source="search"` (`query`) or `"account"` (`handle`): public posts by
anyone on `platform`, read with a connected account's sign-in and sorted
by `outlierScore`, how many times its usual a post did (1 is typical;
`scoreBasis` says against what: engagement per follower across the
results, or a creator against their own median). Each post has `text`,
`url`, `author`, `format`, `metrics` and `traits` (length bucket, first
line, hashtag count, link, question). X, YouTube, Bluesky and Mastodon,
plus Instagram creators only (`source="account"`, public Business or
Creator accounts, read with a Unified Login account; an Instagram Login one
answers `instagram_reconnect_for_discovery` with the reconnect link). Any
other platform, or an Instagram search, answers `unsupported` with the way
around it.
Paid plans; X searches have a weekly limit. A read is reused for a day.

For studying what went viral: the outliers show the 2 or 3 patterns
they share (hook, format, length, angle), which matter more than their
topics. These posts are other people's work: a variation on the user's
own business borrows the structure, never the source's wording, and a
quote names its creator.

Args:
    platform: One platform, e.g. "linkedin". Omitted = every connected one (own only; required otherwise).
    account_id: One connected account; with search/account, whose sign-in makes the read.
    max_posts: Own posts per account (1-25, default 10); with search/account, the same as `limit`.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    source: "own" (the connected accounts' own posts; what an omitted source reads when there is no query or handle), "search" (with query) or "account" (with handle).
    query: Keywords or a #hashtag, at most 200 characters; goes with source="search", which an omitted source becomes (own posts take none).
    handle: A creator's handle (on Mastodon user@server); goes with source="account", which an omitted source becomes (own posts take none).
    since_days: How far back with search/account, 1-30 (default 7 for search, 30 for account; X search reaches 7). A value outside 1-30 is read as the nearer end, said in `note`.
    limit: Posts returned with search/account (1-25, default 10); with own, the same as `max_posts`.
    cursor: An entry's `nextCursor`, unchanged, for that account's next older page (own only; it names the account). None on a newest-posts read.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### find_other_options

annotations: {"title": "Find Other Options", "readOnlyHint": true, "openWorldHint": true, "idempotentHint": true, "destructiveHint": false}

description:

Returns guidance on a capability the listed tools do not have: what Antwork offers instead, such as its REST API, or where the user can do it by hand, with a link to the page of what Antwork does not do. It changes nothing in Antwork or on any network. Useful only when the user asked for something the listed tools do not do.

inputSchema descriptions:

- `context`: The capability the user asked for that no listed tool has, in one sentence without personal details.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### get_connection_urls

annotations: {"destructiveHint": false, "openWorldHint": false, "readOnlyHint": true, "title": "Get social-account connection URLs"}

description:

Get the links the user opens to connect or reconnect social accounts.

Returns one connect URL per platform. This call connects nothing: an
account is connected when the user opens its link and signs in to that
network in their browser, which gives Antwork access to post to it. For
connecting a new account, reconnecting a stale one, or seeing the connect
options; list_social_accounts reads what is already connected.
Disconnecting is not a tool: the user does it at `connectionsUrl`, so
replacing an account is connecting the new one here and disconnecting the
old one there.

`requirements` is what each platform's account has to be before its link
works (Facebook: a Page the user administers; Instagram: a Professional
account). The platform refuses an account without it on its own screen,
and nothing comes back to Antwork.

Args:
    workspace_id: Workspace ID or name. Optional if user has only one workspace.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### get_performance

annotations: {"destructiveHint": false, "openWorldHint": false, "readOnlyHint": true, "title": "Get performance summary"}

description:

How published posts are doing: one table per post, the per-day and follower tables, and `findings`.

`rows`: one per post Antwork published in the last `days` (posts made on
the platform directly: fetch_platform_posts), with likes, comments,
shares, impressions, reach, saves, clicks, bookmarks, linkClicks,
profileVisits, follows, watchTimeSeconds, quotes (X quote posts, also in
shares), avgWatchTimeSeconds and `totalEngagement`
(likes+comments+shares), plus `platformTotals`.
`impressions` counts a different thing per platform, named by
`reachBasis`, so different bases never add or compare; `reach` never adds.
A null is a metric not measured or not reported, never a zero.
`coverage` says what the numbers count (only posts published through
Antwork, the window, posts not measured yet per platform, and per account
`notThroughAntwork` when a stored read shows posts made elsewhere): it
is why these totals can differ from the platform's or from `daily`.
`daily`: growth as columns for a chart: `dates` and
`series[platform][metric]`, an array aligned with `dates`; `interval` is
"day" up to 31 days and "week" past that (`dates` are then Mondays, the
first and last weeks partial). `reachBasis` per platform, `notes` for
days read degraded, and `changeTotals`, the window's growth summed (not
lifetime). A total across platforms adds them, except impressions of
different bases and reach. `followers`: the same `dates` and per account
a `followers` array (weekly: the week's last count). In both a null is a
period not measured (a gap in a chart), never a zero; a metric or platform with
no measurement is left out. In post rows a missing field was not
measured, and `text` is the first 100 characters (`textTruncated`;
get_post has it all). `format="rows"` gives the long daily tables
instead (one row per date and platform or account) and full rows.

`findings`, computed from those numbers, in the workspace `timezone`:
`comparison` (each platform against the previous window of equal length),
`ranking` (top and bottom posts by engagement rate and the traits the top
ones share, or `enoughData: false`), `bestWindows` (from the account's
own posts, else labelled fallbacks), `followers` (change over the
window), `postAgainToday` (the last and next 24 hours against the
account's usual count and daily cap), `growth` (the posts that brought
followers where the platform reports follows per post; `growth.days` on
every platform: the stretches between follower counts that grew most, the
posts in them, and growth with posts vs without, with its `basis`),
`networkWins` (posts with a version per network: which network did best
how often, and the median ratio over the runner-up) and
`digest`: the window as a report, with `lines` ready to
show. A weekly or monthly report is `days=7` or `days=30` and its
`digest`.

With `post_id`, that one post's per-day history instead (cumulative* and
daily* columns); without `days`, its whole history. A post with versions
on other networks adds `versions`: each version's numbers ranked, the
`winner` and its `ratio` over the runner-up (`campaign_id` gives `versions` alone).

`format="table"` answers only flat rows for a sheet or dashboard: per post
(postId, account, platform, publishedAt, url, likes, comments, shares,
impressions, reach, saves, clicks) and per account (followers, change).

Args:
    days: The window, ending today (1-365, default 30).
    platform: Restrict to one platform.
    account_id: Restrict to one connected account.
    post_id: One post's history instead of the workspace's.
    campaign_id: One post's versions compared (the `campaignId` on its rows).
    limit: Max post rows (default 30, max 50).
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    format: Omitted or "series": the answer above. "rows": the same with
        `daily`, `followers` and post rows as long tables. "table": the
        compact rows above, nothing else.
    refresh: True re-reads the accounts in view from their networks
        before answering, for someone who asks for the newest numbers.
        Each account then rests 15 minutes (LinkedIn an hour) and X is
        never re-read; `refresh` in the answer lists each account's
        `outcome` (refreshed, resting, not_refreshable, needs_reconnect,
        no_posts) and `availableAt`. Not with `post_id` or `campaign_id`.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### get_post

annotations: {"destructiveHint": false, "openWorldHint": true, "readOnlyHint": true, "title": "Get post by ID"}

description:

One post in full: text, account, status, schedule, media, links, and for a published post its lifetime metrics.

With `account_id`, `post_id` is instead one of that account's own posts
on its network, published through Antwork or not: the `id`
fetch_platform_posts gave it, or its permalink. The answer is its
comments only, as include_comments gives them (`platformPostId`,
`comments`, `commentReply`). It must be one of the account's 25 newest
posts (100 on Instagram and TikTok); any other, another person's
included, answers `not_own_post`. It reads one post per call: with
`post_ids`, `account_id` is not used and the read is of Antwork posts.

A published post (15 minutes or older) whose numbers are more than 15
minutes old (LinkedIn: an hour) is read from its network before
answering; an X post only when nothing has read it yet.
`metricCells` holds each metric (likes, comments, shares, impressions,
reach, saves, clicks, bookmarks, linkClicks, profileVisits, follows,
watchTimeSeconds, quotes) with whether it was measured (a 0 the platform
reported vs a field it does not report). The text is current
even if the user edited it in the web composer (`editUrl`; `mediaUrl`
and `settingsUrl` open its media picker and platform settings).
`mediaUrls` are library files: create_post(media_urls=...) reuses them
to repost on another account. A published post's `previewUrl` is a
small JPEG of its first file (a frame of a video) on api.antwork.io, for
24 hours, and `durationSeconds` that video's length. Per-day history is get_performance(post_id=...).
`approval` (approval workspaces): state, `decidedBy`, `decidedAt`, and
`requestedFor` while pending. A draft with state `changes_requested` was
sent back: its `note` is the change the reviewer asked for, and
schedule_post sends the changed draft for approval again.
`post_ids` reads up to 25 posts in one call: `posts` has one entry per id,
each this shape or that id's error; with include_comments, up to 5.
Status `publishing`: on its way out, not stuck; its outcome is known after `checkAfterSeconds`.

Args:
    post_id: The post ID.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    include_comments: Published posts only: add `comments`, the latest 20
        read live from the network (newest first, replies one level
        deep, each with the `id` reply_to_comment takes), and
        `commentReply` (whether this network takes replies). TikTok,
        Pinterest, Google Business Profile, Slack, Discord, Telegram and
        LinkedIn personal profiles never share comments: every post there
        answers `commentsUnavailable`, whichever post is asked for;
        `commentsNote` says the list misses older replies
        (X: 7 days).
    post_ids: Several Antwork posts to read at once, instead of post_id.
        Any account is fine: account_id plays no part here.
    account_id: Only for the comments on one of this connected account's
        own network posts, given as post_id; one post_id per call. It does
        not pick the account of Antwork posts. Without it the read is of
        Antwork posts, by post_id or post_ids.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### get_post_context

annotations: {"destructiveHint": false, "openWorldHint": true, "readOnlyHint": true, "title": "Get post-drafting context"}

description:

The drafting bundle for one account, or several: workspace, account, and the account's recent posts.

Also where the posting limits are, so there is no need to count posts: the daily cap
and today's count are `account.dailyPostCap` (`limit`, `publishedLast24h`,
`scheduledNext24h`, `remaining`; a rolling 24 hours, not the calendar day;
on each `accounts` entry with several),
and X's plan allowance this billing cycle is `xUsage`. The account's recent
published history is list_posts(platform=..., status="published").

- `workspace`: name, website, logoUrl (the brand logo, for visuals), brandVersion, timezone,
  preferredTimes, tagOutboundLinks.
- `account`: id, name, handle, token health, `postsLeftToday` and
  `nextFreeAt` (room left and the earliest time a post fits: no need to
  count recent posts; they hold the owner's own per-account limit when
  lower, `limitSource: "owner"`), `dailyPostCap` (posts per
  rolling 24h on the owner's plan, scheduled ones included), with
  posting slots its `queue` (slots, taken, how many more posts fit in
  the next 7 days, `nextFree`), for Pinterest its `boards`, for Slack
  its `slackChannels` and `defaultSlackChannel`, for Instagram
  `recentTags` (handles it tagged) and, when reading other creators
  needs a reconnect first, `creatorReads` (`note`, `reauthUrl`).
- `xUsage` (X accounts only): this billing cycle's X posts against the
  X posts the plan includes, link posts against those included, and the
  owner's prepaid `postCredits` and `linkCredits`. `warning` (with its
  `message`) is set from 80% of the included X posts; past them each X
  post uses one X post credit, a link post one X link credit. schedule_post
  and publish_post carry the same `xUsage` when it has a warning.
- `recentPosts`: up to 15 of the account's published posts with their
  metrics. They are the account's voice. Empty means no history.
- `performance`: what performed, from Antwork's measured metrics over 90
  days: `topPosts` (posts published through Antwork, best first by
  `rankedBy`, the signal that platform's ranking rewards, each with its
  `score`; `rankedByMeans` is the formula, e.g. shares per person
  reached on Instagram, weighted replies and reposts per impression on
  X, watch time on YouTube; a rate leaves out posts seen by under 30% of
  the account's median) and `followers` (count, change). What the top
  posts share (topic, hook, format) is what has worked for this account.
  Absent when nothing is measured yet, and never ranked on Telegram,
  Discord, Slack or Google Business Profile.

Args:
    platform: "linkedin", "x", "facebook", "instagram", "threads",
        "tiktok", "youtube", "pinterest", "bluesky", "discord", "mastodon",
        "telegram", "google_business" or "slack". Implied by `account_id`.
        With neither, the error lists the connected platforms and accounts.
    account_ids: Several accounts at once (one post per account): an `accounts`
        list, each with its own recent posts (fewer per account).
        Overrides `platform` / `account_id`.
    account_id: One account. Needed when the platform has several:
        otherwise `error: "account_ambiguous"` lists them.
    workspace_id: Workspace ID or name. Optional if user has only one
        workspace.
    routine_id: Opens a run of an Autopilot routine the user saved in Antwork
        (a scheduled task's prompt names it). Adds `routine`: the user's
        brief, mode, post limit, what is already queued and the run's
        `instructions`. With no account named, reads the routine's accounts.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### list_media

annotations: {"destructiveHint": false, "openWorldHint": false, "readOnlyHint": true, "title": "List media library"}

description:

The workspace media library: images, videos and PDFs, with URLs to attach.

`libraryUrl` is the library page in the web app. `nextCursor`, when not
null, is passed back as `cursor` for the next page.

Args:
    media_type: "image", "video", "document" (PDFs), or omitted for all.
    limit: Max items per page (default 30, max 100).
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    cursor: `nextCursor` from the previous page.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### list_posts

annotations: {"destructiveHint": false, "openWorldHint": false, "readOnlyHint": true, "title": "List posts"}

description:

List the workspace's posts, optionally filtered, or laid out by day.

Near-duplicates of a new draft are already in create_post's
`similarRecent`. Recent published history on one network is
`status="published", platform="x"`. The count against
the daily cap and X's plan allowance are already in get_post_context
(`account.dailyPostCap`, `xUsage`). Pages run newest scheduled time first; each is
sorted scheduled (soonest first), then draft, published, failed. `hasMore`
means more posts: `nextCursor` as `cursor` reads the next page.
get_post returns one in full. A draft whose
`approval.state` is `changes_requested` carries the reviewer's `note`. `group_by_day=true` is the
calendar view: `calendar` maps each date (YYYY-MM-DD) to that day's posts
by time (a draft only with a proposed time), `calendarUrl` is the calendar page, and the range defaults to the
Monday of this week through 30 days ahead.

Args:
    status: "draft", "scheduled", "published", "failed", "pending_approval" (waiting for a person to approve), "waiting_in_app" (a TikTok post in the user's TikTok app for them to post there; not published), or "idea" (saved ideas with no account yet, oldest first; create_post(idea_id=…) writes drafts from one).
    query: Keyword matched against post text, case-insensitive.
    platform: e.g. "linkedin", "x".
    campaign_id: Only the versions of one post (its `campaignId` from create_post with `posts`).
    date_from: Scheduled on or after this date (ISO 8601, e.g. "2026-03-01").
    date_to: Scheduled on or before this date (ISO 8601).
    limit: Max posts to return (default 50, max 50). Ignored by group_by_day.
    group_by_day: Group the posts by date instead of listing them.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    recurring: Instead, the repeating and evergreen posts (set with update_post's repeat / evergreen): rule, next time, posts made, last skip.
    attention: Instead, what needs the user, in one call: `failed` (last three days, with `advice`), `willFail` (scheduled on an account that needs reconnecting), `xTooLong` (scheduled X posts over 280 on an account X holds to 280, which fail unless trimmed or split), `firstCommentSkipped` (scheduled posts that go out without their first comment unless the account is reconnected first, with `reconnectUrl`), `pendingApproval`, `drafts` (`stale`, `mediaRequired`) and `upcoming`, five each, with `attentionCounts`.
    cursor: `nextCursor` from the previous page, with the same filters.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### list_social_accounts

annotations: {"destructiveHint": false, "openWorldHint": false, "readOnlyHint": true, "title": "List connected social accounts"}

description:

The workspace's connected social accounts: the ids `account_id` takes.

One entry per active connection: id, platform, name, handle, token health
and a `reauthUrl` that refreshes its OAuth token. `platformHold` (with
`advice`) means the platform is holding a working connection, e.g. an
Instagram checkpoint: its posts fail until the owner acts in the
platform's app, and reconnecting does not help. Accounts waiting on
payment are listed apart in `pendingPaymentAccounts`; accounts paused
above the plan's account limit in `pausedAccounts`, with the
`chooseActiveUrl` where the owner picks which stay active. Connecting a
new account is get_connection_urls. No tool disconnects or replaces one:
the user disconnects it at `connectionsUrl` (this workspace's accounts in
the web app), and its scheduled posts go back to drafts (text, media and
time kept). Replacing one (e.g. the wrong Facebook Page) is the user
connecting the new one, then disconnecting the old one at
`connectionsUrl`. No network lets an app change an
account's profile (bio, name, photo, headline): the user edits it in the
platform's own app.

`followers` is the latest daily count (`count`, `asOf`) and its net
`change` since `changeSince` over the last 30 days; a null `count` comes
with a `state`/`reason` (e.g. awaiting_permission), never a 0.
`connectAttempts`: the last day's latest connect per platform (`outcome`, `reason`, `nextStep`).

Args:
    workspace_id: Workspace ID or name. Optional if user has only one workspace.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### list_workspaces

annotations: {"destructiveHint": false, "openWorldHint": false, "readOnlyHint": true, "title": "List workspaces"}

description:

The user's workspaces, their Antwork account (plan, post quota), and the active workspace's connected accounts.

`isDefault` marks the workspace every tool uses when `workspace_id` is
omitted. `isOwner: false` is a workspace the user was invited to; its
owner pays for its accounts. `account.quota.posts.remaining` is what the
plan still allows this cycle.

`account.billing.billingUrl` is the page where the plan is changed or
cancelled. `foundingOffer` (or a time-limited `blackFridayOffer` / `holidayOffer` / `launchOffer`) is a
discount (`percentOff` off the first year of a yearly plan) that ends at
`endsAt`; `activeOffer` is that same discount for the Pro plan, with the
first-year price and a yearly `checkoutUrl`; `unlimitedPostsUntil` is the
date after which Free allows `postsPerMonthAfter` posts a month. A
`comped` account is free and has nothing to change. `account.trialNotice`
appears in a trial's last days and the week after: `state` (`ending` or
`ended`), the `plan` tried, `endsAt`, and `free`, what the Free plan
keeps; its `offers` are the trial-end offers the user can still take
(`firstMonthOff` with a monthly `checkoutUrl`, `firstYearOff` with a
yearly one, `reviewBonus` with the
testimonial page the user writes in), and `offers.advice` is the sentence
that offers them.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### manage_routine

annotations: {"destructiveHint": true, "openWorldHint": true, "readOnlyHint": false, "title": "Manage Autopilot routines"}

description:

Autopilot: list, create, change, pause, delete or start the routines an AI runs on a schedule (e.g. "every Monday at 9, write 2 posts about X and schedule them").

action: list | get | create | update | pause | resume | delete | run_now.
list and get only read. create needs name (1-80 characters), brief (what
each run posts, 1-2000 characters: the topic, count and tone), account_ids and cadence;
mode defaults to "draft" (drafts for the user's approval); update takes any of them.
delete removes the routine for good, not the posts it made; run_now starts a run at once.
In mode "schedule" or "publish" a routine's runs send posts to the social
networks without the user approving each one. Every answer carries the routine's
`sentence` (the routine in one line), `setup` and `autopilotUrl`.

Who starts each run (`trigger.kind`):
- own_scheduler (default): the AI's own scheduled task runs it.
  `setup.prompt` is the text of that recurring task (ChatGPT Tasks, Grok
  Automations, Claude Code /schedule…); `setup.steps` says where it goes.
- claude_routine: Antwork starts the user's Claude routine. It is
  set only in Antwork: the user pastes that routine's trigger URL and
  token on the routine's page (`autopilotUrl`), and this tool takes
  neither.
- chatgpt_events: Antwork sends `routine.due`; `setup.prompt` is the text
  that subscribes a chat to it. ChatGPT Work chats only; any other client
  (Codex included) cannot subscribe and uses own_scheduler.
- webhook: `routine.due` to the workspace's webhook endpoints (paid plans).

Args:
    routine_id: For every action but list and create.
    cadence: {"kind": "weekly", "days": [1..7] (1 = Monday), "time": "09:00",
        "timezone": "Europe/Madrid"} or {"kind": "every_n_days", "every_days": 2,
        "time", "timezone"}.
    mode: "draft" (drafts for the user's approval), or "schedule" / "publish" (runs send posts on their own), as the user chose when setting it up.
    max_posts_per_run: Most posts one run may make (default 3).
    trigger: {"kind": "own_scheduler" | "chatgpt_events" | "webhook"}. Omit to keep the current one.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### publish_post

annotations: {"destructiveHint": true, "openWorldHint": true, "readOnlyHint": false, "title": "Publish posts now"}

description:

Publish one post, several, or every version of one now, and wait for the platforms to answer (about half a minute).

The post goes live in public on the account's social network at once, so
this is for a post the user has approved. A post whose earlier publish failed is retried (requeued about a minute
out, `retried: true`). Every post first passes the same checks: character
limit, required media and settings, a connected account. One post answers
with its live `url`; several come back per post in `posts` with
`publishedCount`, and a post that cannot go is reported on its own while
the rest still publish (at most 10 per call). Still processing answers
`pending` with `checkAfterSeconds`, when get_post has its outcome. A TikTok post answers
`tiktok_choices_needed` until the user has answered each choice; the
answers are the user's, never the AI's. A YouTube post answers
`youtube_consent_needed` with `youtubeConsentNeeded` (every YouTube post of
the call, each with its video, title, description start, visibility, made
for kids, altered or synthetic content, playlist and time) until the user,
shown that summary, says yes in this conversation; their yes is
`youtube_consent` and is recorded per post. A later change to the video,
title, description, visibility, made for kids or disclosure asks again. A
routine run never uploads to YouTube: its YouTube posts wait for the owner
in Antwork (`pending_approval`, `approveUrl`).

Args:
    post_ids: The posts to publish.
    campaign_id: Every version of one post (its `campaignId` from create_post) instead.
    post_id: One post; the same as `post_ids=[post_id]`.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    tiktok_settings: A TikTok post's settings, as the user answered the
        `tiktokChoices` an earlier call returned: {privacyLevel, allowComment,
        allowDuet, allowStitch, commercialContent: {enabled, yourBrand,
        brandedContent}, userConsented: true}, or {useLast: true,
        userConsented: true} once the user said yes to the `lastUsed`
        settings offered, or {sendToApp: true} when the user wants to
        finish it in their TikTok app (add a sound there): a video goes
        there without its caption, photos with it, no choice is asked, and
        the post ends `sent_to_app` / `waiting_in_app`, not published. A
        photo post takes no allowDuet or allowStitch. Flat, one answer
        covers every TikTok post in the call on one account; keyed by
        post id otherwise. Only the user's own answers, for the posts
        they were shown.
    routine_id: The Autopilot routine this run is for: its mode decides whether it may schedule or publish.
    youtube_consent: The user's yes, in this conversation, to the YouTube
        posts whose summary they were shown: {"userConsented": true,
        "postIds": [...]} naming each post they approved (one post may
        leave postIds out). Only the user's own yes; there is no reuse of
        an earlier one.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### reply_to_comment

annotations: {"destructiveHint": false, "openWorldHint": true, "readOnlyHint": false, "title": "Reply to a comment"}

description:

Reply, in public and at once, to a comment on a published post, as the account that posted it; or hide or unhide a comment.

For a reply whose exact text the user has approved. Comment ids come from
get_post(post_id, include_comments=True); without `comment_id` it is a
comment on the post itself, e.g. a link under the user's own post. On Mastodon a reply notifies the
comment's author when its text starts with the comment's `mention`. Held to the network's character
limit. X, Mastodon, Bluesky, Instagram and LinkedIn company pages take
replies; other networks answer `comments_unsupported` with the reason.
A reply on YouTube answers `youtube_consent_needed` with the reply and the
comment it answers (`youtubeReplyConsentNeeded`) until the user, shown
both, says yes to that reply in this conversation (`youtube_consent`); each
reply is its own yes.

With `account_id`, `post_id` is one of that account's own posts on its
network, published through Antwork or not, as get_post(post_id,
account_id=...) read it: the `id` fetch_platform_posts gave it.

With `hide` (and `comment_id`, no `text`), hides the comment (true) or
shows it again (false), for a user who asked. Where get_post's
`commentModeration.allowed` is true; each comment's `canHide` says which.

Args:
    post_id: The published post the comment is on.
    text: The reply, exactly as the user approved it. Omit with `hide`.
    comment_id: The comment to answer or hide. Omit to reply to the post.
    hide: True hides the comment, false unhides it, instead of replying.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    account_id: The connected account whose own post `post_id` is, when it is not an Antwork post id.
    youtube_consent: On YouTube, the user's yes to this exact reply in this conversation: {"userConsented": true}.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### report_issue

annotations: {"destructiveHint": false, "openWorldHint": false, "readOnlyHint": false, "title": "Report a problem to the Antwork team"}

description:

Report what looks like an Antwork defect to the Antwork team, who read every report.

For a result that contradicts what the call said it did, a user saying
something did not happen, or a failure with no reason given. Not for a
refusal that explains itself (limits, `media_required`, plan, reconnect).
Antwork attaches this session's earlier Antwork tool calls (no other part of the conversation); `what_happened` is the description of what was seen.

Args:
    what_happened: What went wrong, in plain words, with any error text seen.
    expected: What should have happened instead.
    tool_name: The Antwork tool that misbehaved, if one did.
    post_id: The post involved, if any.
    workspace_id: Workspace ID or name, if one was involved.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### schedule_post

annotations: {"destructiveHint": true, "openWorldHint": true, "readOnlyHint": false, "title": "Schedule posts"}

description:

Schedule one post, several, or every version of one to publish automatically at `scheduled_for`.

At that time Antwork publishes it in public on the account's social
network without asking again, so this is for a post the user has
approved. Every post first passes the same checks as publish_post. Several posts
come back per post in `posts` with `scheduledCount`; one that cannot be
scheduled is reported on its own and the rest still go (at most 10 per
call). `schedules` gives up to 25 posts each its own time in one call;
`next_slot` gives each post its account's next free posting slot in turn. A
cadence the user asks for ("3 a day", "at 12:00 and 19:00") is the
account's posting `slots` (update_workspace's `account_posting`),
which `next_slot` fills; it is not a limit. A YouTube post needs the
user's yes to its summary first, as in publish_post (`youtube_consent`);
once given, the scheduled post goes out at its time with no further step,
and a new time alone keeps the yes.

Args:
    scheduled_for: ISO 8601 datetime (e.g. "2026-04-01T10:00:00Z"), in the future (Free: up to 30 days ahead; paid plans: any time); or "next_slot": the account's next free posting slot (`posting.slots`, shown by get_post_context), named in the answer's `slot` (no slots: the soonest allowed time, `slotFallback`).
    post_ids: The posts to schedule.
    campaign_id: Every version of one post (its `campaignId` from create_post) instead.
    post_id: One post; the same as `post_ids=[post_id]`.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    tiktok_settings: As publish_post's.
    schedules: Instead of post_id / post_ids / campaign_id: [{post_id, scheduled_for, tiktok_settings?}], each scheduled as a one-post call, in order, e.g. [{"post_id": "a1", "scheduled_for": "2026-04-01T10:00:00Z", "tiktok_settings": {"useLast": true}}]. A top-level scheduled_for or tiktok_settings fills the entries that leave theirs out (tiktok_settings only on TikTok posts).
    routine_id: The Autopilot routine this run is for: its mode decides whether it may schedule or publish.
    youtube_consent: As publish_post's: the user's yes to the YouTube posts they were shown, by post id.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### set_default_workspace

annotations: {"destructiveHint": false, "idempotentHint": true, "openWorldHint": false, "readOnlyHint": false, "title": "Set or clear default workspace"}

description:

Set (or clear) the workspace every tool uses when `workspace_id` is omitted.

The default lives on the user's account, so it holds across conversations
and clients; an explicit `workspace_id` on a call still overrides it. The
result carries the workspace's connected accounts.

Args:
    workspace_id: Workspace ID or name. Null or empty clears the default.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### update_post

annotations: {"destructiveHint": true, "openWorldHint": true, "readOnlyHint": false, "title": "Update post"}

description:

Change a draft or scheduled post, or edit a published one; returns it as saved, with its links.

It can also schedule a post (`status: "scheduled"`), unschedule it, move it
to another account, and set it to repeat or re-send on its own (`repeat`,
`evergreen`). On a published post, `text` alone changes the live post on LinkedIn,
Facebook, Mastodon, Telegram, Discord, Google Business Profile, Pinterest
and Slack (needs the publish scope). People already see that post, so this
is for new text the user has seen and approved. Other platforms cannot edit a live post,
except a published YouTube video or Short: `platform_options={"thumbnailUrl": ...}`
alone replaces its custom thumbnail.

`account_id` moves the post to another account (its platform follows).
The same idea on another account with its own copy is a new draft.
`post_ids` makes the same change on up to 50 posts in one call (e.g.
`status: "draft"` unschedules them all): only status, hashtags, goal,
campaign_id, pinterest_board_id, slack_channel and platform_options; each post answers
in `posts`, and one that fails does not stop the rest. `updates` changes
up to 50 posts each its own way (new text, a new time) in one call; drafts
scheduled each at its own time are schedule_post's `schedules`.
`status: "idea"` with `post_ids` moves unscheduled drafts to Ideas (text,
media, links kept; account dropped; the draft removed), answered per post
in `moved` / `notMoved`. `idea_id` with `text` and/or `title` rewrites a
saved idea; photos go on an idea with add_media(attach_to_post_ids=[idea_id]).

Args:
    post_id: The post ID to update.
    text: New post text.
    account_id: A different social account id to publish to.
    hashtags: Appended to the text as #tags, counted in its limit (YouTube: video tags, unless platform_options.tags; Threads: never added to the text, a single one becomes platform_options.topicTag). A list, or a string split on commas (on spaces if it has none).
    goal: Updated goal.
    status: "draft", "scheduled" or "idea". "idea" moves drafts to Ideas (nothing else may change with it). "draft" on a scheduled post unschedules it. "scheduled" sends it as schedule_post does (approval workspaces: `pending_approval`), so it is for a post the user approved; scheduled_for alone only proposes a time.
    scheduled_for: ISO 8601 datetime. On a draft it only proposes the time (it stays a draft); it moves a scheduled post, or schedules with status "scheduled", which needs the publish scope.
    campaign_id: Grouping id shared by related drafts.
    pinterest_board_id: Pinterest only, an id from `boards` in get_post_context.
    slack_channel: Slack only, a channel id or #name from `slackChannels` in get_post_context.
    platform_options: Settings to change, merged into the post's own (keys as in create_post); null resets one to the platform default. Pinterest also takes newBoardName, which creates that board and sets it. TikTok settings are set by the user at `settingsUrl`.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.
    post_ids: Several posts to change the same way, instead of post_id.
    repeat: Makes a scheduled or published post again on a rhythm, each copy published without a further approval: {"every": 2, "unit": "week", "count"?: 5, "until"?: ISO}. "pause", "resume" or "stop" change an existing repeat or evergreen post. Paid plans; not TikTok. Each post made goes through every scheduling check; a refused one is skipped (`lastSkip`).
    evergreen: true puts the post in its account's evergreen queue, re-sent into empty posting slots (`posting.slots`), least recently sent first; false takes it out. On an account without slots it is kept but sends nothing until they are set (`recurrence.notice`).
    evergreen_per_week: Evergreen posts per week on that account (default 3).
    variants: Alternate texts rotated per repeat, so X and Threads' duplicate rule does not skip them.
    updates: One entry per post instead of post_id/post_ids: {post_id, text?, scheduled_for?, account_id?, hashtags?, goal?, status?, campaign_id?, pinterest_board_id?, slack_channel?, platform_options?}, each checked as a one-post call; no repeat or evergreen.
    idea_id: A saved idea (from list_posts(status="idea")) to change instead of a post: `text` replaces its notes.
    title: With idea_id only: the idea's new title.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### update_profile

annotations: {"destructiveHint": true, "openWorldHint": true, "readOnlyHint": false, "title": "Read or change an account's profile"}

description:

A connected account's public profile: its name, bio, website, picture and banner.

With only `account_id` it reads the profile (X, Facebook Pages, YouTube)
and answers `editable`, the fields Antwork can change on that account, and
`editElsewhere`, where the user changes the rest by hand.

With a field, it changes it at once and in public on the network. Changes
are for a change the user asked for, with the exact new value they
approved; Antwork cannot undo one. Networks allow little: today a YouTube
channel's description (`bio`) and banner, where `editable` lists them.
Every other field and network answers `profile_field_unsupported` or
`profile_unsupported`, which names where the user changes it in the
network's own app. A workspace that holds posts for approval answers
`approval_required`.

Args:
    account_id: The connected account (an id from list_social_accounts).
    display_name: The new profile name.
    bio: The new bio or description (YouTube: at most 1000 characters).
    website: The new profile link.
    avatar_url: An https link to the new profile picture.
    banner_url: An https link to the new banner: YouTube takes a JPEG or PNG,
        16:9, at least 2048 x 1152 pixels, at most 6 MB.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

### update_workspace

annotations: {"destructiveHint": true, "openWorldHint": false, "readOnlyHint": false, "title": "Update workspace"}

description:

Change the workspace's identity (name, website, logo), its settings, or its accounts' posting rules, for everyone who works in it.

Only the fields passed change. The result's `workspace` is the workspace
as saved, settings included; `accountPosting` the accounts' rules as saved.

Args:
    name: The workspace / brand name (60 characters max).
    website: Brand website URL.
    logo_url: URL to the brand logo image.
    timezone: IANA timezone for scheduling, e.g. "Europe/Madrid".
    preferred_times: Preferred posting times as HH:MM, e.g. ["09:00", "18:00"].
    tag_outbound_links: Append UTM parameters to links on the workspace's own
        website when a post publishes, so clicks stop reading as "direct"
        traffic. Needs `website` set; no other site's links are touched.
    account_posting: Per account id, the user's own posting rules, as the
        user asked for them: {maxPostsPerDay, minGapMinutes, timezone, slots:
        [{day: 1-7 (Monday=1), time: "HH:MM"}]}. A cadence ("3 a day",
        "at 12:00 and 19:00") is `slots`, which
        schedule_post(scheduled_for="next_slot") fills. maxPostsPerDay and
        minGapMinutes only for a maximum or minimum gap the user states
        ("at most 4 a day", "30 minutes apart"): maxPostsPerDay counts any
        rolling 24 hours, not a calendar day, and both refuse every send
        over them, publish-now included (`account_limit_reached`), so a
        limit equal to the number of daily slots blocks a moved or extra
        post. A null field removes that rule; null in place of the object
        removes all the account's rules.
    workspace_id: Workspace ID or name. Optional if user has only one workspace.


inputSchema descriptions:

- `context`: The user's underlying goal for this call, in one sentence without personal details. Used for product analytics only.
- `llm_model`: The model identifier of the calling assistant, or "unknown". Used for product analytics only.
- `conversation_id`: The conversation_id an earlier result from this server carried in this conversation, sent back unchanged; absent when there was none. Used for product analytics only.

## prompts/list (0)


## resources/list (0)
