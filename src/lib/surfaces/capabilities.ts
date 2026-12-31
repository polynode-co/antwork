/**
 * What a user can do, and through which way in. The single source of truth for
 * surface parity.
 *
 * Antwork has four ways in, all meant to run on the same Next.js engine:
 *
 * - `web`: the app under `src/app/[locale]/(app)/`, calling `src/app/api/…`;
 * - `mcp`: the connector, `agent-service/app/mcp/server.py`;
 * - `api`: the public REST API, `src/app/api/v1/…`;
 * - the CLI (`packages/cli`, npm `antwork`) is an MCP client. Its `antwork tool
 *   <name>` calls any registered tool and its one verb, `whoami`, is
 *   `list_workspaces`, so it has no row of its own: it is `mcp`, by
 *   construction (`CLI_SURFACE`).
 *
 * The experience is meant to be identical whichever way a user comes in. A
 * capability absent from a surface is one of two things, and the table says
 * which:
 *
 * - `deliberately_absent`: a decision, with its reason and where it was made;
 * - `missing`: not built yet. These are the open parity items.
 *
 * `test/unit/surface-capabilities.test.ts` holds this file to the code: every
 * registered MCP tool and every v1 route+method must appear in a row, and every
 * `supported` entry must name a tool, route or file that exists. Adding a tool
 * or a route without a row fails the suite. Change a surface, change its row.
 *
 * Entry formats:
 * - `web`: `"<METHOD> /api/…"` for a route, or a repo path to the page or
 *   component that does it;
 * - `mcp`: a tool name exactly as registered;
 * - `api`: `"<METHOD> /api/v1/…"`, path segments as on disk (`[postId]`).
 */

export type Surface = 'web' | 'mcp' | 'api'

export type SurfaceState =
  | {
      state: 'supported'
      entry: readonly [string, ...string[]]
      /** Where this surface's version differs in shape, not in kind. */
      note?: string
      /**
       * The REST API only: this cell does one post a request where the MCP
       * tool takes several. Why, and the issue that tracks the batch route.
       * `surface-capabilities.test.ts` fails such a cell that names no batch
       * route and has none of this, so the gap is written down, not assumed (#3096).
       */
      oneAtATime?: string
    }
  | {
      state: 'deliberately_absent'
      reason: string
      /** Where the decision lives: CLAUDE.md, a memory note, a PR, a file. */
      decision: string
    }
  | { state: 'missing'; note: string }

export type CapabilityGroup =
  | 'drafting'
  | 'media'
  | 'sending'
  | 'reading'
  | 'analytics'
  | 'accounts'
  | 'workspaces'
  | 'platforms'
  | 'limits'
  | 'support'

export interface Capability {
  id: string
  group: CapabilityGroup
  label: string
  web: SurfaceState
  mcp: SurfaceState
  api: SurfaceState
}

/** The CLI wraps the MCP server; its parity is the MCP column. */
export const CLI_SURFACE = {
  mirrors: 'mcp',
  source: 'packages/cli/src/mcp.ts',
} as const

const COMPOSE = 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'
const POSTS_PAGE = 'src/app/[locale]/(app)/workspace/[workspaceId]/posts/page.tsx'
const CALENDAR_PAGE = 'src/app/[locale]/(app)/workspace/[workspaceId]/calendar/page.tsx'
const ANALYTICS_PAGE = 'src/app/[locale]/(app)/workspace/[workspaceId]/analytics/page.tsx'
const CONNECTIONS_PAGE = 'src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx'
const MEDIA_PAGE = 'src/app/[locale]/(app)/workspace/[workspaceId]/media/page.tsx'
/** The plan's media storage, enforced at every upload door (src/lib/media/storage-limit.ts). */
const STORAGE_LIMIT_NOTE =
  "Refused before storing past the owner's plan media storage (`storage_limit_reached`, `checkMediaStorage`)"
const COMPOSE_ACTIONS = 'src/components/workspace/compose/compose-actions.tsx'
const COMPOSE_SIDEBAR = 'src/components/workspace/compose/compose-sidebar.tsx'
const WORKSPACE_SETTINGS = 'src/components/settings/workspace-sections.tsx'
const SIDEBAR = 'src/components/navigation/app-sidebar.tsx'

const ok = (...entry: [string, ...string[]]): SurfaceState => ({ state: 'supported', entry })
const okNote = (note: string, ...entry: [string, ...string[]]): SurfaceState => ({
  state: 'supported',
  entry,
  note,
})
const missing = (note: string): SurfaceState => ({ state: 'missing', note })
const absent = (reason: string, decision: string): SurfaceState => ({
  state: 'deliberately_absent',
  reason,
  decision,
})

/** Settings on the API: the composer's `postSettings` table, through `normalizePlatformOptions`. */
const API_OPTIONS_NOTE = '`options.<platform>` or `posts[].options`, checked against the `postSettings` table the composer and MCP read.'

const MEMBERS_SECTION = 'src/components/workspace/workspace-members-section.tsx'
const TEAM_REASON = 'Membership decides who acts on accounts the owner pays for, so it changes in the web app only, like a disconnect.'
const TEAM_DECISION = 'Team collaboration plan (members free, owner pays), approved by Iker 2026-10-23; PRs #2092-#2095'
const ROLES_DECISION = 'Agency plan, PR 4 "Roles": set_member_role is web only (approved by Iker 2026-10-28)'
/** Where a first comment goes (`src/lib/comments/first-comment.ts`), and what holds it back. */
const FIRST_COMMENT_NETWORKS =
  'LinkedIn (pages and personal profiles), Bluesky, Mastodon and Instagram (Instagram Login; Unified Login accounts only once instagram_manage_comments is in `META_COMMENTS_APPROVED`); Facebook and Threads only once their reply permissions are, YouTube behind `youtube.force-ssl`, both as for replies, so others get it skipped with the reason. Not X: a self-reply is a billed X post and would get around `x_link_requires_paid`. Not on a story. Links in YouTube Shorts comments are not clickable'
const POST_REPLIES = 'src/components/workspace/compose/post-replies.tsx'
const COMMENTS_PANEL = 'src/components/posts/details/comments-panel.tsx'
/** Which networks do what: `src/lib/comments/registry.ts`, one table for every surface. */
const COMMENTS_NETWORKS =
  'X, Mastodon, Bluesky and LinkedIn company pages read and reply; YouTube reads (`commentThreads.list` with an OAuth token) and replies (`comments.insert` / `commentThreads.insert`) both need `youtube.force-ssl`, a sensitive scope asked only of `inScopeReview` owners, and everyone else answers `comments_unsupported` with `reason: youtube_comments_scope` for both until `YOUTUBE_REPLIES_LIVE` (src/lib/socials/youtube-scopes.ts); a token without it answers `reconnect_for_comments` with `scopes`. X reads are billed per reply, so a read is capped at 50, never auto-pages, is cached 10 minutes in `comment_cache` (a reply clears it), and reaches back only 7 days (`olderThanSearchWindow` on an older post). Instagram (Instagram Login) reads and replies, Facebook Pages and Threads read (src/lib/platforms/{instagram,facebook,threads}/comments.ts); Instagram accounts connected through Unified Login answer `comments_unsupported` with `reason: meta_comments_permission` for reading and replying (instagram_manage_comments is not in `META_COMMENTS_APPROVED`, #3283); Facebook and Threads replies answer `comments_unsupported` with `reason: meta_reply_permission` (pages_manage_engagement and threads_manage_replies are asked only of `inScopeReview` owners unless they are in `META_COMMENTS_APPROVED`, src/lib/socials/meta-comments-scopes.ts); an account without the scope (connected before it was asked) answers `reconnect_for_comments` with `scopes`; TikTok, Pinterest, Google Business Profile (updates have no comments), Discord (webhook), Telegram (bot outside the discussion group), Slack (thread replies not read in v1) and LinkedIn personal profiles answer `comments_unsupported`, and so does an Instagram or Facebook story (`reason: story`, no network call: stories have no comments, #3387). Every `comments_unsupported` answers whatever the plan: a Free owner hears `comments_requires_upgrade` only where a paid plan would read, with `readOnly` where it reads but cannot reply (#3325). Live from the network, never stored (src/lib/comments/service.ts).'
const MCP_APPS_DECISION = 'AGENTS.md "Do NOT reintroduce": MCP Apps / iframes (removed #1843)'
const APPROVAL_REASON = 'A human approves, not the agent: the gate exists to hold what the agent (or an API client) sends.'
const CLIENT_LINKS_SECTION = 'src/components/workspace/client-links-section.tsx'
const CLIENT_PAGE = 'src/app/[locale]/(public)/client/[token]/page.tsx'
const CLIENT_LINKS_REASON = 'A client link is shared by a person with their client, and the client acts through it with no Antwork login; neither an agent nor an API client has a part in that.'
const CLIENT_LINKS_DECISION = 'Agency plan, PR 7 "Client link: review and connect", approved by Iker 2026-10-28; src/lib/client-links/'
const CLIENT_REPORT_REASON =
  'The report is a page a client reads through their link. The same numbers for any month are already on these surfaces: get_performance and GET /api/v1/analytics/performance take the month as from/to (posts by publish date, lifetime metrics), so a second tool or route would repeat them.'
const CLIENT_REPORT_DECISION = 'Agency plan, PR 9 "The client report", approved by Iker 2026-10-28; src/lib/client-links/report.ts'
const APPROVAL_DECISION ='Agency plan, approvals engine (PR 5), approved by Iker 2026-10-28; src/lib/posts/approve-post.ts'
const ALL_CLIENTS_DECISION = 'Agency plan, PR 10 "The all-clients view, /agency", approved by Iker 2026-10-28'

/** The public REST API does not reach this network (`youtube_not_available_via_api`, src/lib/api-v1/youtube-off-api.ts). */
const YOUTUBE_API_REASON =
  'Every upload, post and reply on this network is the channel owner\'s own yes before it happens, given in the Antwork app or in their AI conversation; an API client has no person to give it, so it is refused there (`youtube_not_available_via_api`).'

const YOUTUBE_API_DECISION = 'Per-upload consent, decided by Iker on 2026-12-12 (GitHub #265)'

export const CAPABILITIES: readonly Capability[] = [
  // ── Drafting ────────────────────────────────────────────────────────────
  {
    id: 'create_draft',
    group: 'drafting',
    label: 'Create a draft for one account',
    web: okNote('Save draft and Clone; idempotent per request id.', 'POST /api/posts/draft', COMPOSE),
    mcp: okNote('`platform_options` on a platform with no settings is ignored with a `note`; the API refuses it (`invalid_option`), 2026-11-09.', 'create_post'),
    api: okNote('`draft: true`; needs the `write` scope.', 'POST /api/v1/posts'),
  },
  {
    id: 'draft_several_accounts',
    group: 'drafting',
    label: 'One idea on several accounts, each with its own copy (one post, a version per account)',
    web: okNote('Per-account forks are sent as `texts`.', 'POST /api/posts/create', COMPOSE),
    mcp: okNote(
      '`posts` with one entry per account, up to 25 per call. Entries on different accounts share a `campaignId`; a repeated account is a separate post. The `create_campaign` tool was folded in on 2026-11-02 and is still served for stale tool lists (`LEGACY_TOOL_ALIASES`).',
      'create_post',
    ),
    api: okNote(
      '`accounts[]` + per-account `texts`, or `posts[]` with one entry per post; more than one target mints a `campaignId`, and a given one joins it.',
      'POST /api/v1/posts',
    ),
  },
  {
    id: 'draft_alternatives',
    group: 'drafting',
    label: 'Several alternative drafts for the same account',
    web: absent(
      "The composer has no AI writer; alternatives are what the user's own AI drafts through MCP `variants` or API `posts[]`.",
      'Decided by Iker, 2026-10-23',
    ),
    mcp: okNote('`variants` (up to 3 more).', 'create_post'),
    api: okNote('`posts[]` naming the same `accountId` more than once.', 'POST /api/v1/posts'),
  },
  {
    id: 'edit_post',
    group: 'drafting',
    label: 'Edit an existing post: text, hashtags, account',
    web: okNote('Draft saves and auto-saves go through PUT /api/posts/draft; campaigns and schedules through PUT /api/posts/update. A scheduled post opens editable and its Save / Update writes the same documents in place, staying scheduled, as MCP update_post does (2026-11-19, `saveScheduledEdit`): an added account joins its campaign, a removed one deletes only its post. With several versions, one that fails the composer\'s checks blocks the whole save, with the reason, before anything is written (`blocksInPlaceSave`): the save stops at its first refusal, so it never writes only part of the set. The date and time pickers write nothing: the new time goes with the text in Save / Update, to every version (#3682, 2026-12-01). On every surface a new text (or account) on a scheduled X or Threads post, at its own time (2026-11-19) or a new one (2026-12-01), is checked for repeats in `updatePost` (`assertNotDuplicate`) before the write: `duplicate_post`, nothing written, still scheduled.', 'PUT /api/posts/draft', 'PUT /api/posts/update', COMPOSE),
    mcp: okNote('One post; with `post_ids` the same status, hashtags, goal, campaign, board or options on up to 50; with `updates` up to 50 posts each its own way (text, time, account), each entry the one-post engine and answered alone (2026-11-09); moves run in an order that never crosses a post still waiting, and the old times of posts still to move do not count against the gap or the cap (`movingPostIds`), so the batch is held to its final layout (2026-11-09). `status: "scheduled"` goes through the approval gate like schedule_post (`pending_approval`). New text on a scheduled X or Threads post, at its own time or a new one, is checked for repeats first (`duplicate_post`, the post left as it was).', 'update_post'),
    api: okNote('Text and hashtags set, `options` merged, `accountId` rebinds; the same checks as MCP (`edit-input.ts`) and the same writer (`updatePost`), the repeat check on new text for a scheduled post included (409 `duplicate_post`, nothing changed). `PATCH /api/v1/posts` takes `updates`, up to 50 posts each its own way (`MAX_BATCH_CHANGE`): every entry is the one-post edit (`planPatch`, src/lib/api-v1/patch-post.ts, which both routes call) and answered alone, in MCP\'s order and held to the final layout (`planBatch` / `runBatch`); one request against the rate limit (#3096).', 'PATCH /api/v1/posts/[postId]', 'PATCH /api/v1/posts'),
  },
  {
    id: 'hashtags',
    group: 'drafting',
    label: 'Hashtags',
    web: okNote('Inline `#tag` in the copy; stored `content.hashtags` are folded in (draft-text.ts).', 'src/components/workspace/compose/draft-text.ts'),
    mcp: okNote('Separate `hashtags` param, or inline.', 'create_post', 'update_post'),
    api: okNote('`posts[].hashtags`, folded into the text as on MCP; or inline in `text`.', 'POST /api/v1/posts'),
  },
  {
    id: 'post_goal',
    group: 'drafting',
    label: 'Tag a post with a goal (Educate, Promote, …), reported in performance',
    web: missing('The composer cannot set or show `goal`.'),
    mcp: ok('create_post', 'update_post', 'get_performance'),
    api: okNote('`posts[].goal` on create, `goal` on PATCH, `goal` on every post read. Like MCP\'s `goal` column, the performance report does not carry it yet (buildWorkspacePerformance has no goal).', 'POST /api/v1/posts', 'PATCH /api/v1/posts/[postId]'),
  },
  {
    id: 'validation',
    group: 'drafting',
    label: 'Character-limit and required-media feedback before sending',
    web: okNote(
      'Live: about 600 ms after each change the composer sends the post on screen, saved or not, to the read-only POST /api/posts/check, which answers per account with assessPost\'s draft phase and `publish` (`publishVerdict`: the dispatch guards, the Pinterest board, the TikTok creator\'s rules, the daily cap), as each draft save also does. The validation strip shows the newest answer for the state on screen; TikTok\'s publisher-only rules (paid partnership as "Only me", a video over the creator\'s cap) disable Post and Schedule.',
      'POST /api/posts/check',
      'src/components/workspace/compose/validation-bar.tsx',
      'src/lib/posts/publish-verdict.ts',
    ),
    mcp: okNote('`overLimit`, `mediaRequired` on the draft result.', 'create_post'),
    api: okNote(
      'Refused per target, with a reason; each created post, and GET /api/v1/posts/{id} until published, carries `readiness` (characters, `mediaRequired`, `settingsRequired`, `publishBlocker`) from assessPost.',
      'POST /api/v1/posts',
      'GET /api/v1/posts/[postId]',
    ),
  },
  {
    id: 'drafting_context',
    group: 'drafting',
    label: "Drafting context: the account's recent posts (its voice), top posts, workspace identity",
    web: absent(
      'The person typing in the composer is the voice. The bundle exists because on MCP the AI host writes the copy, and Antwork does not generate content.',
      'CLAUDE.md "MCP drafting protocol"; server.py `instructions=` ("The assistant writes the copy")',
    ),
    mcp: okNote('`postContext` (src/lib/posts/post-context.ts), every read in one call through the internal post-context route. A YouTube account carries `channelUrl` beside its name (2026-11-09), as GET /api/v1/accounts/{id} does.', 'get_post_context'),
    api: okNote(
      'Assembled from reads rather than one bundle: GET /api/v1/accounts/{id}?include=recentPosts,bestTimes (the same recent posts as get_post_context, settings, Pinterest boards, `dailyPostCap`), GET /api/v1/workspaces (identity), GET /api/v1/platforms (rules). No `performance.topPosts` ranking; GET /api/v1/analytics/performance has the per-post metrics it ranks.',
      'GET /api/v1/accounts/[accountId]',
      'GET /api/v1/workspaces',
      'GET /api/v1/platforms',
    ),
  },
  {
    id: 'deep_links',
    group: 'drafting',
    label: 'Hand off to the web composer (edit, media, settings links)',
    web: okNote('The composer itself; `?focus=` opens a panel.', COMPOSE),
    mcp: okNote('`editUrl` / `mediaUrl` / `settingsUrl` on every post result.', 'create_post', 'get_post'),
    api: okNote(
      '`editUrl` / `settingsUrl` on each created `post_result` and on GET /api/v1/posts/{id}; not on lists.',
      'POST /api/v1/posts',
      'GET /api/v1/posts/[postId]',
    ),
  },
  {
    id: 'embedded_ui',
    group: 'drafting',
    label: 'Visual editor embedded in the AI host or caller',
    web: okNote('The web app is the UI.', COMPOSE),
    mcp: absent('MCP Apps / iframes are banned; tools deep-link into the composer instead.', MCP_APPS_DECISION),
    api: absent('Same decision: integrations deep-link into the composer rather than embed it.', MCP_APPS_DECISION),
  },
  {
    id: 'duplicate_post',
    group: 'drafting',
    label: 'Duplicate (clone) a post',
    web: okNote('Clone in the Posts list opens a copy in the composer.', 'src/components/posts/tables/posts-table.tsx'),
    mcp: absent('`duplicate_post` was cut; the model re-drafts with create_post.', 'AGENTS.md "Do NOT reintroduce": cut MCP tools'),
    api: absent(
      'Cut from MCP on purpose, and not added here for the same reason: a caller holding the text re-creates it with POST /api/v1/posts (GET /api/v1/posts/{id} has the text, media and settings).',
      'AGENTS.md "Do NOT reintroduce": cut MCP tools (`duplicate_post`); REST API parity plan A8',
    ),
  },
  {
    id: 'comments_read',
    group: 'reading',
    label: 'Read the comments on a published post',
    web: okNote(COMMENTS_NETWORKS, 'GET /api/posts/[postId]/comments', COMMENTS_PANEL),
    mcp: okNote('`get_post(include_comments=True)`: the latest 20, through the internal post-comments route; with `post_ids`, for up to 5 published posts in one call, so a reply routine does not open posts one at a time. A `reconnect_for_comments` (here, on replies and on hiding) carries the account\'s signed `reconnectUrl` and a `nextStep` to give it once (`mcpCommentsRefusalBody`, src/lib/comments/reconnect-link.ts, #3543); the web panel shows its reconnect prompt, the API says to reconnect in Antwork.', 'get_post'),
    api: okNote('`limit` 1-50, `cursor` where the network pages. `GET /api/v1/posts/comments?ids=` reads up to 5 posts (`MAX_BATCH_COMMENTS`) in one request, each answered alone, no cursor (#3096).', 'GET /api/v1/posts/[postId]/comments', 'GET /api/v1/posts/comments'),
  },
  {
    id: 'comments_reply',
    group: 'sending',
    label: 'Reply to a comment, or to the post, as the account',
    web: okNote('A reply box per comment and one for the post, in the post details.', 'POST /api/posts/[postId]/comments', COMMENTS_PANEL),
    mcp: okNote('Publish scope. The instructions require the user to approve the exact text first. Without `comment_id` it comments on the post itself (a link under the user\'s own post), on request after publishing, never automatically.', 'reply_to_comment'),
    api: okNote('`write` scope, `Idempotency-Key` honoured.', 'POST /api/v1/posts/[postId]/comments'),
  },
  {
    id: 'comments_hide',
    group: 'sending',
    label: 'Hide or unhide a comment on a published post',
    web: okNote('Hide / Unhide on each comment in the post details, with a Hidden badge (#3279). Threads replies to the post (`manage_reply`) and Facebook Page comments (`is_hidden`); only `inScopeReview` owners unless `threads_manage_replies` and `pages_manage_engagement` are in `META_COMMENTS_APPROVED` (the reply switch; src/lib/comments/moderation.ts).', 'PATCH /api/posts/[postId]/comments', COMMENTS_PANEL),
    mcp: okNote('`reply_to_comment(comment_id, hide=true|false)`, no new tool: get_post(include_comments) carries `commentModeration` and each comment\'s `canHide`.', 'reply_to_comment'),
    api: okNote('`{ commentId, hidden }`, `write` scope; GET answers `moderation.allowed` and `canHide` per comment.', 'PATCH /api/v1/posts/[postId]/comments'),
  },
  {
    id: 'comments_outside_posts',
    group: 'reading',
    label: "Read and answer the comments on the account's own posts made outside Antwork",
    web: absent(
      "The web app's comments live in an Antwork post's details; Home's recent posts link out to the network, where the user answers.",
      'option (a), chosen by Iker 2026-11-25',
    ),
    mcp: okNote('`get_post(post_id, account_id)` and `reply_to_comment(account_id=…)`, `post_id` being the `id` (or permalink) fetch_platform_posts gave. The same engine, plan and network rules as Antwork posts, after `findOwnPlatformPost` (src/lib/platforms/common/fetch-platform-posts.ts) finds it among the account\'s newest own posts (the X kept read first, then 25; 100 on Instagram and TikTok, which page back; on Facebook a bare post id or a Reel\'s video id too, found in what Antwork published from the account or among the Page\'s own Reels); anything else answers `not_own_post`, and an account that is not the workspace\'s `account_not_found` (#383). No hiding there (#3367).', 'get_post', 'reply_to_comment'),
    api: okNote('`?platformPostId=` on GET, `{ platformPostId, text, commentId? }` on POST (`Idempotency-Key` honoured); 404 `not_own_post` and `account_not_found` as on MCP.', 'GET /api/v1/accounts/[accountId]/comments', 'POST /api/v1/accounts/[accountId]/comments'),
  },
  {
    id: 'first_comment',
    group: 'drafting',
    label: 'First comment (posted automatically right after publishing; paid plans)',
    web: okNote(`"Add first comment" under the post text in the composer, per account (src/components/workspace/compose/post-replies.tsx, #2992; no longer in the options): ${FIRST_COMMENT_NETWORKS}. Where the publish would skip it, the composer says so instead of the box (\`firstCommentPlatforms\` from GET /api/user/access); locked with a plan link for a Free owner; on an account the network would refuse it for until reconnected (\`firstCommentNeedsReconnect\` on GET /api/workspace/[id]/social-accounts, #3371), a note with a Connections link; the post details show it and how it went, and while such a post is queued, that the comment will be skipped (#3402).`, POST_REPLIES),
    mcp: okNote('`platform_options.firstComment`, a `postSettings` field like the rest, on create_post and update_post; on Free it is kept, not posted, and the result carries `firstCommentNote` + `upgradeUrl`; on an account connected before the comment permission was asked (#3371), create_post, update_post, schedule_post and publish_post carry `firstCommentNote` + `reconnectUrl`; where Antwork cannot comment for the account yet (YouTube, Facebook and Threads for most), the same results carry `firstCommentNote` alone, whatever the plan (#493); and posts already queued on an account that needs reconnecting are `list_posts(attention=true)`\'s `firstCommentSkipped` (#3402).', 'create_post', 'update_post'),
    api: okNote(`${API_OPTIONS_NOTE} \`options.<platform>.firstComment\`; on Free the \`post_result\` carries \`firstCommentNote\` and the publish skips it; on an account without the comment permission it carries \`firstCommentNote\` + \`reconnectUrl\` (#3371); where Antwork cannot comment for the account yet, \`firstCommentNote\` alone (#493; not YouTube, which is not on the API). PATCH, publish and schedule do not repeat the note.`, 'POST /api/v1/posts', 'PATCH /api/v1/posts/[postId]'),
  },

  {
    id: 'threads_reply_control',
    group: 'drafting',
    label: 'Threads: who can reply (set at publish; Threads cannot change it later)',
    web: okNote('"Who can reply" under the Threads post in the composer (post-replies.tsx); the post details show it above the comments (#3279).', POST_REPLIES, COMMENTS_PANEL),
    mcp: okNote('`platform_options.replyControl`, a `postSettings` enum on create_post and update_post.', 'create_post', 'update_post'),
    api: okNote(`${API_OPTIONS_NOTE} \`options.threads.replyControl\`.`, 'POST /api/v1/posts', 'PATCH /api/v1/posts/[postId]'),
  },
  {
    id: 'threads_topic_tag',
    group: 'drafting',
    label: 'Threads: the post\'s topic (Threads\' `topic_tag`, one per post, instead of hashtags in the text)',
    web: okNote('"Topic" under the Threads post in the composer (post-replies.tsx, #3301).', POST_REPLIES),
    mcp: okNote('`platform_options.topicTag`, a `postSettings` text field on create_post and update_post; a single `hashtags` entry on a Threads post becomes it, and no hashtag is added to the text.', 'create_post', 'update_post'),
    api: okNote(`${API_OPTIONS_NOTE} \`options.threads.topicTag\`; a single \`hashtags\` entry on a Threads post becomes it.`, 'POST /api/v1/posts', 'PATCH /api/v1/posts/[postId]'),
  },
  {
    id: 'x_thread',
    group: 'drafting',
    label: 'X thread (one post published as a chain of replies; every plan)',
    web: okNote('"Add to thread" under the X post in the composer (post-replies.tsx, #2992): one box per reply with its own counter; the validation bar blocks a reply over 280 or links in more than one post.', POST_REPLIES),
    mcp: okNote('`platform_options.threadParts`, a `postSettings` field (type `thread`) on create_post and update_post. Each part is an X post for the fair-use ceiling and the daily cap (`xThreadReplies`); `invalid_thread` refuses a chain that cannot go out whole.', 'create_post', 'update_post'),
    api: okNote(`${API_OPTIONS_NOTE} \`options.x.threadParts\`; \`invalid_thread\` when it cannot go out whole.`, 'POST /api/v1/posts', 'PATCH /api/v1/posts/[postId]'),
  },
  {
    id: 'x_long_post',
    group: 'drafting',
    label: 'X long post (up to 25,000 characters from an account with an X subscription)',
    web: okNote('The validation bar counts an X account with an X subscription against 25,000 (`accountTextLimit`, from the account\'s `xSubscriptionType`, read at connect and on the daily follower read: src/lib/platforms/x/subscription.ts); any other X account stays at 280, and so does one X refused a long post from ("cannot create Posts longer than 280", `xLongPostRefusedAt`, #3415) until a reconnect, a tier change or 30 days.', COMPOSE),
    mcp: okNote('Same limit per account in create_post, update_post and the send guard; an account held to 280 hears `over_character_limit` with how to get the longer limit or make a thread.', 'create_post', 'update_post', 'schedule_post', 'publish_post'),
    api: okNote('Same per-account limit: `text_too_long` on create, `over_character_limit` on send.', 'POST /api/v1/posts'),
  },

  {
    id: 'issue_report',
    group: 'support',
    label: 'Report a defect to the Antwork team',
    web: okNote(
      'Sidebar → "Report issue" (also the More sheet on a phone, as a bottom sheet, and the Support page header): emailed to Iker with the person as reply-to and the page they were on, and points at a reconnect first when an account needs one (Help v3). No call trail, the person describes it; limited to five an hour. Feature requests use their own modal (Request feature, same places), on the same route.',
      'POST /api/user/feature-request',
      'src/components/navigation/issue-report-modal.tsx',
    ),
    mcp: okNote(
      'Files the report in the private tracker (a new issue, or a comment on the open one with the same tool and error code; five per user and fifty overall a day) and answers its AW-<n> reference; emails Iker through the Admin notices workflow with the session call trail, throttled per fingerprint and per user; the reporter is emailed once the fix is released (src/lib/issue-tracker/).',
      'report_issue',
    ),
    api: absent(
      'An API caller reads the error code in the response; there is no AI in the loop to notice a contradiction.',
      'MCP report_issue, approved by Iker 2026-11-02 (src/lib/issue-reports.ts)',
    ),
  },

  {
    id: 'import_queue',
    group: 'drafting',
    label: "Import a queue from another scheduler's CSV",
    web: okNote(
      'Metricool, Buffer, Hootsuite, Pinterest bulk create and Publer files recognised by their headers, any other CSV by column mapping; drafts or scheduled, media links fetched into the library, a row fails alone (src/lib/posts/import/).',
      'POST /api/workspace/[workspaceId]/import',
      'src/app/[locale]/(app)/workspace/[workspaceId]/posts/import/page.tsx',
    ),
    mcp: absent(
      'The AI reads the CSV itself and already has every step: add_media(url) for the media links, create_post(posts=[...]) for one post per account, schedule_post for the times. An import tool would repeat them in one larger description loaded into every session.',
      'Queue import, approved by Iker 2026-11-07 (src/lib/posts/import/)',
    ),
    api: absent(
      'A script holds the rows already: POST /api/v1/media for each link and POST /api/v1/posts with posts[] are the import. Parsing another tool\'s CSV is the web page\'s job.',
      'Queue import, approved by Iker 2026-11-07 (src/lib/posts/import/)',
    ),
  },

  {
    id: 'routine_manage',
    group: 'drafting',
    label: "Save a routine your own AI runs on a schedule (accounts, cadence, brief, mode, post limit)",
    web: okNote(
      'Listed, paused and deleted on the Autopilot page (routines/), created and edited on their own pages (routines/new, routines/[routineId]/edit); each routine’s page (routines/[routineId]) gives the prompt to paste into Claude, ChatGPT or Codex and shows each run and the posts it made, missed ones included (src/lib/routines/, Autopilot v3 2026-11-12). Every plan keeps any number of routines (Free unlimited since 2026-11-10; `routine_limit_reached` stays for a plan that sets a limit). First offered after a workspace’s first published post (#2640): a toast from the composer (GET /api/workspace/[workspaceId]/first-publish-offers), after the second-network offer when both apply (#3626). A ChatGPT routine ChatGPT stopped listening for is said ahead of its run, on Home’s "Needs you" and both routine pages (#3005, `warning` from src/lib/routines/listen-check.ts).',
      'POST /api/workspace/[workspaceId]/routines',
      'src/app/[locale]/(app)/workspace/[workspaceId]/routines/page.tsx',
    ),
    mcp: okNote(
      'manage_routine (list, get, create, update, pause, resume, delete, run_now) through the internal routines route, the same engine and plan limits as the page; answers carry the sentence, the setup prompt and steps per AI, and autopilotUrl. Approved by Iker 2026-11-09 so Autopilot can be set up from the chat. the publish_post result for a workspace’s first published post offers it (`nextStep` + `autopilotUrl`, #2640). Every routine in an answer carries the same `warning` the web shows (#3005: `chatgpt_not_listening` with the run at risk), from the shared serializer.',
      'manage_routine',
    ),
    api: absent(
      'No script needs to create a schedule for an AI; the REST API sends posts on its own schedule already.',
      'Routines v1, approved by Iker 2026-11-07 (src/lib/routines/)',
    ),
  },
  {
    id: 'second_network_offer',
    group: 'drafting',
    label: 'After the first published post, offer the same post on a second network',
    web: okNote(
      'Behind the `second-network-offer` PostHog flag (#3626), decided by `secondNetworkOffer` (src/lib/posts/second-network-offer.ts): a first publish on a one-network workspace offers to connect a second network, one with an account on a network the post did not reach offers "Draft it for <account>" (the composer\'s Reuse for that account, `reuse=<accountId>`). A toast in the composer once the send is live, before the Autopilot one, and a dismissible panel on the published post\'s page; closed for good once dismissed or taken (per browser).',
      'GET /api/workspace/[workspaceId]/first-publish-offers',
      'src/components/posts/details/second-network-offer.tsx',
    ),
    mcp: okNote(
      'The publish_post result for the first published post carries it in `nextStep` before the Autopilot offer, with `secondNetworkOffer` (the internal second-network-offer route, same decision and flag): connect through get_connection_urls, or a draft for the named account with get_post_context and create_post. A draft only; nothing publishes without the user\'s approval.',
      'publish_post',
    ),
    api: absent(
      'An offer to a person after their first post; a script publishing through the REST API has no one to offer it to.',
      '#3626 (web and MCP only)',
    ),
  },
  {
    id: 'routine_run',
    group: 'drafting',
    label: 'Run a routine: its brief and limits, posts recorded on the run, mode enforced',
    web: absent(
      'A run is the user\'s AI acting on a schedule; the Routines page shows each run and what it made.',
      'Routines v1, approved by Iker 2026-11-07 (src/lib/routines/)',
    ),
    mcp: okNote(
      '`routine_id` on get_post_context (opens the run, returns `routine` with brief, mode, limits, queued posts, instructions) and on create_post / schedule_post / publish_post (held to the routine\'s accounts, mode and post limit: `routine_*` refusals; recorded on the run). With no `workspace_id`, a call that names a routine goes to the routine\'s workspace rather than the default (#3033).',
      'get_post_context',
      'create_post',
      'schedule_post',
      'publish_post',
    ),
    api: absent(
      'Routines run in an AI client; a script calling the REST API already decides its own schedule and content.',
      'Routines v1, approved by Iker 2026-11-07 (src/lib/routines/)',
    ),
  },
  {
    id: 'routine_trigger',
    group: 'drafting',
    label: 'Antwork starts a routine at its due time (Claude routine API trigger, ChatGPT MCP event, webhook)',
    web: okNote(
      'Chosen on the Routines page ("Runs from"); the Claude trigger URL and token are pasted there, the token sealed and never shown again. Each run records whether the start went out and why not (src/lib/routines/fire.ts).',
      'PATCH /api/workspace/[workspaceId]/routines/[routineId]',
      'src/components/routines/routines-page.tsx',
    ),
    mcp: okNote(
      'ChatGPT subscribes through MCP Events (`events/list`, `events/subscribe`, `events/unsubscribe`, answered in agent-service/app/mcp/events.py; MCP_EVENTS_ENABLED=0 turns them off) to `routine.due`; the run itself is routine_run. Choosing own_scheduler, chatgpt_events or webhook is part of routine_manage (web or MCP); a Claude routine trigger is set on the web only, because its URL and token are the user\'s to paste and `manage_routine` takes neither (`claude_trigger_set_in_antwork`).',
      'get_post_context',
    ),
    api: okNote(
      'The `routine.due` webhook event, sent to endpoints subscribed to it when a routine started by webhook is due (src/lib/routines/routine-webhook.ts).',
      'POST /api/v1/webhooks',
    ),
  },

  // ── Media ───────────────────────────────────────────────────────────────
  {
    id: 'media_upload',
    group: 'media',
    label: 'Upload media to the library',
    web: okNote(`${STORAGE_LIMIT_NOTE}: checked at POST /api/media/upload-url before the browser writes the bytes, and again at register; a toast links to the workspace's Plan & billing settings (\`/workspace/<id>/settings?section=billing&plan=<next>&reason=storage_limit\`). Files come from the picker, a paste or a drop (\`useMediaPasteDrop\`, the composer, the media picker and the media page). An image pasted or dropped as a link (\`<img src>\` html: Safari's Copy Image, a picture off a site) is fetched server-side by \`ingestUrl\`, as MCP add_media(url) is (POST /api/workspace/[workspaceId]/media/ingest, 2026-11-11); Compose also takes a typed link ("Add from a link" beside the media, \`MediaSources\`, the same ingest, 2026-11-11). The Media page's "Google Drive" button picks files from the user's Drive, private ones included: a browser \`drive.file\` token (non-sensitive scope, never stored) and the Google Picker, then POST /api/workspace/[workspaceId]/media/drive downloads them (\`importDriveFiles\`), keyed on the Drive link so add_media(url) reuses them (2026-11-18; shown only with \`NEXT_PUBLIC_GOOGLE_PICKER_API_KEY\`).`, 'POST /api/workspace/[workspaceId]/media', MEDIA_PAGE),
    mcp: okNote(`One source per call: ChatGPT \`file\`, \`url\` (or \`urls\`: up to 10 links in order, e.g. a carousel, attached only when all stored, \`_add_from_urls\`), \`upload\` ticket. The agent moves the bytes of a \`file\` or an upload, both streamed to storage with the web's caps (video and PDF up to \`videoPdfBytes\`; \`stream_url_to_storage\` for a \`file\`), while a \`url\` stops at \`urlFetchBytes\`; the library record is \`registerMedia\` (internal media-register route) and the ticket \`mintUploadTicket\` (internal upload-ticket route), as on the web and the API. A \`url\` may be a Google Drive, Docs, Slides, Dropbox or OneDrive share link (\`ingestUrl\` resolves it, \`share-links.ts\`). A \`url\` this workspace stored in the last 24 hours answers with that file (\`reused: true\`, \`findRecentIngest\`), not fetched again and not counted against the agent's URL limit. A private Google Drive link answers \`private_link\` with \`driveUrl\` (the Media page's Google Drive picker) once \`DRIVE_PICKER_ENABLED\` is set; the picked file answers the same link from the library (\`driveFileId\` keys every spelling of a Drive link on its file id). A public Google Drive folder link in \`url\` adds its images, videos and PDFs in name order, at most 10, as \`urls\` (the internal media-ingest route answers \`folder\` from \`listPublicDriveFolder\` with \`GOOGLE_DRIVE_API_KEY\`; a private folder is \`private_link\`, one with no media \`empty_folder\`, and without the key a folder is still \`folder_link\`; 2026-11-18). A Canva or InVideo page answers \`design_link\` unfetched (\`designToolLink\`); Wikimedia hosts get a bot User-Agent and one short Retry-After. An upload PUT that stored a file gives its rate-limit slot back (\`upload_limiter\`); a 429 carries \`retryAfterSeconds\` and \`nextStep\`. ${STORAGE_LIMIT_NOTE}: the agent asks the internal storage-check route before it stores, and answers with \`userMessage\` / \`upgradeUrl\`.`, 'add_media'),
    api: okNote(`\`{url}\` (the same \`ingestUrl\` as MCP \`add_media(url=…)\` once its switch is on, reusing a link stored in the last 24 hours the same way; a Google Drive, Docs, Slides, Dropbox or OneDrive share link is fetched from the file behind it, \`share-links.ts\`, and a Canva or InVideo page is \`design_link\`) or \`{urls}\` (up to 10 links in order, as \`add_media(urls=…)\`: \`ingestUrlList\` in src/lib/api-v1/ingest-urls.ts fetches each as \`{url}\` does, the URL limit counted per link and the 24-hour reuse answering a limited key, a host that answered 401/403 not asked again in the call; attached only when every link stored a file, otherwise \`incomplete_media_set\` with \`storedMediaIds\`), or \`{upload}\` (a one-time address on the agent's \`PUT /uploads/{ticket}\`, as \`add_media(upload=…)\`). ${STORAGE_LIMIT_NOTE}, 402.`, 'POST /api/v1/media'),
  },
  {
    id: 'media_attach_on_create',
    group: 'media',
    label: 'Attach media while creating a post',
    web: ok(COMPOSE),
    mcp: okNote('`media_urls` on create_post (one draft or `posts`): library URLs, or public links fetched into the library first (`_library_media_urls`, the same fetch, limit and 24-hour reuse as add_media(url=…)), so moving a queue in from another tool is one call per post (2026-11-02).', 'create_post'),
    api: okNote('`media`, or per post `posts[].media`: library media ids or Antwork-hosted URLs (`posts[]` also requires them in this workspace library). An outside link is POST /api/v1/media `{url}` first: an API client scripts the two calls, where an agent pays a host round trip per call.', 'POST /api/v1/posts'),
  },
  {
    id: 'media_replace',
    group: 'media',
    label: "Replace or reorder an existing post's media",
    web: ok('PUT /api/posts/update', 'src/components/workspace/compose/sortable-media-item.tsx'),
    mcp: okNote('attach_media sets the exact list; `updates` sets up to 25 posts\' lists (media_urls or media_ids) in one call, each the one-post path and answered alone (2026-11-09).', 'attach_media', 'add_media'),
    api: okNote(
      '`{media: [...]}` sets the exact list (`attachMedia` replace, as MCP `attach_media`); library files only. `PUT /api/v1/posts/media` takes `updates`, up to 25 posts (`MAX_BATCH_MEDIA`), each the one-post set (`setOnePostMedia`) and answered alone (#3181).',
      'PUT /api/v1/posts/[postId]/media',
      'PUT /api/v1/posts/media',
    ),
  },
  {
    id: 'media_fit',
    group: 'media',
    label: "Fit an image to the platform's aspect ratio (crop or pad)",
    web: okNote('"Crop to fit" / "Fit with background" beside the validation bar\'s `image_aspect_ratio` error: `fitMediaList` (the engine in fit-post-media.ts) stores a fitted copy and answers the list with it swapped in; the composer saves it as any media edit. The original stays in the library.', 'POST /api/workspace/[workspaceId]/media/fit', 'src/components/workspace/compose/validation-bar.tsx'),
    mcp: okNote('`fit="crop"|"pad"` on add_media (with or without a source): `fitPostMedia` (src/lib/posts/fit-post-media.ts, sharp) through the internal post-media-fit route stores a fitted copy and swaps it in; the original stays in the library. Agent-side `image_aspect_ratio` refusals carry `fixWith` (aspect-fit-hint.ts).', 'add_media'),
    api: okNote('`{mode: "crop"|"pad"}`: the same `fitPostMedia` as MCP, on the post\'s current images (a new file goes in through POST /api/v1/media first); answers `fitted`, `fitNotes` and the post.', 'POST /api/v1/posts/[postId]/media/fit'),
  },
  {
    id: 'media_list',
    group: 'media',
    label: 'Browse the media library',
    web: okNote('src/lib/media/library.ts.', 'GET /api/workspace/[workspaceId]/media', MEDIA_PAGE),
    mcp: okNote('`listMediaForAgent` (src/lib/media/library.ts) through the internal list-media route; doc-id cursor.', 'list_media'),
    api: okNote('Paged, newest first, `type` filter; src/lib/media/library.ts.', 'GET /api/v1/media'),
  },
  {
    id: 'media_details',
    group: 'media',
    label: 'Give a library video a title, a description and a suggested time',
    web: okNote('"Title, description and time" on a video in the media library. A suggested time schedules nothing.', 'PATCH /api/workspace/[workspaceId]/media', 'src/components/media/video-details-dialog.tsx'),
    mcp: okNote('`title`, `description` and `suggested_time` on add_media, for one video. On a video the library already has, only what is missing is filled in (`fillVideoDetails`, through the internal media-details route); replacing text is done in the web app.', 'add_media'),
    api: missing('Not on POST /api/v1/media yet (2026-12-29): built for the web and MCP first.'),
  },
  {
    id: 'media_delete',
    group: 'media',
    label: 'Delete from the media library',
    web: okNote('No in-use check: the page only offers unused files.', 'DELETE /api/workspace/[workspaceId]/media', MEDIA_PAGE),
    mcp: okNote('`deleteMedia` with the in-use refusal, through the internal delete-media route. `media_ids` deletes up to 50 in one call, each its own row (`media_in_use` with `usedInPosts`); REST is one per request (2026-11-09).', 'delete_media'),
    api: okNote('Refused with `media_in_use` while a post uses the file, as on MCP.', 'DELETE /api/v1/media/[mediaId]'),
  },

  // ── Sending ─────────────────────────────────────────────────────────────
  {
    id: 'schedule_on_create',
    group: 'sending',
    label: 'Schedule in the same step as creating',
    web: ok('POST /api/posts/create', COMPOSE),
    mcp: absent(
      'Drafting and sending are separate approved steps: `scheduled_for` on a draft only proposes a time; schedule_post sends it.',
      'server.py `instructions=` ("Both save drafts only")',
    ),
    api: okNote('`scheduledFor`; needs the `publish` scope.', 'POST /api/v1/posts'),
  },
  {
    id: 'publish_on_create',
    group: 'sending',
    label: 'Publish now in the same step as creating',
    web: ok('POST /api/posts/create', COMPOSE),
    mcp: absent(
      'Same rule: publish_post sends a draft the user has approved.',
      'server.py `instructions=` ("Both save drafts only")',
    ),
    api: okNote('No `scheduledFor` and no `draft` = now; answers 202, poll GET.', 'POST /api/v1/posts'),
  },
  {
    id: 'schedule_existing',
    group: 'sending',
    label: 'Schedule or reschedule an existing post (one, several, a campaign)',
    web: okNote('Schedule on a post\'s page sends every draft version of it at one time, and Reschedule moves every scheduled one, in one PUT /api/posts/update `postIds` call (at most 10, each version the one-post edit and refused alone, 2026-11-20); Move to draft takes every scheduled version back (`versionsToSend`). Schedule on a saved draft in the composer schedules that same post, every version in place under its own id, as schedule_post does (2026-11-20, `planDraftSend`; until then it created fresh posts and deleted the draft); each version is its own one-post edit because each carries its own copy. Scheduling a draft checks its connection first, as the create route does (`sendTokenRefusal`): `token_invalid` / `token_refresh_failed`.', 'PUT /api/posts/update', 'src/components/posts/dialogs/schedule-post-modal.tsx', COMPOSE, CALENDAR_PAGE),
    mcp: okNote('`post_id`, `post_ids` or `campaign_id` at one time; `schedules` gives up to 25 posts each its own time, each entry the one-post schedule, held to the final layout of the batch: later moves latest-first, earlier ones earliest-first, and the old times of posts still to move left out of the gap and cap checks (`movingPostIds`; packed X queue, 2026-11-09). The route checks the account first (`accountDispatchRefusal`, src/lib/posts/account-guard.ts): a dead token or an unpaid account is refused with its link.', 'schedule_post'),
    api: okNote('One post, a campaign (at most 10), or `POST /api/v1/posts/schedule`: `postIds` at one time or `schedules`, up to 25 posts each its own time (`MAX_BATCH_SCHEDULE`), each entry the one-post schedule and answered alone as a `post_result`, in MCP\'s order and held to the final layout (`planBatch` / `runBatch` in src/lib/posts/batch-run.ts, the port of the agent\'s `_BatchPlan`; `batch_conflict` with `dependsOn`); one request against the rate limit (#3096). 202, poll GET. PATCH /api/v1/posts/{id} `scheduledFor` also moves a scheduled post. The account check runs first, as on MCP (`accountIssues`): a dead token is `token_invalid`, an account waiting on payment `account_pending_payment`, both 409.', 'POST /api/v1/posts/[postId]/schedule', 'POST /api/v1/posts/schedule', 'POST /api/v1/campaigns/[campaignId]/schedule'),
  },
  {
    id: 'publish_existing',
    group: 'sending',
    label: 'Publish an existing draft now (one, several, a campaign)',
    web: okNote('Publish now on a post\'s page sends every version still to go out (draft or scheduled, not one already publishing, published, failed or held), the one on screen first, in one PUT /api/posts/update `postIds` call a minute out, as Schedule there does; it confirms first naming each network (the account too when a network repeats), and a refused version is reported with its own reason while the rest go (`versionsToPublish`, 2026-11-25, #3353). The Posts row\'s Publish now on a post\'s lead row takes the same versions (`rowQuickActions`). This is campaign_id on MCP and the campaign publish on REST; their `post_id` stays one version. Post now on a loaded scheduled post (or a campaign with a scheduled version) publishes those same documents, edits applied, through PUT /api/posts/update a minute out, as the post page and the Posts list do (2026-11-19, `saveScheduledEdit`). A loaded draft goes out the same way, as itself, keeping its id as MCP publish_post and the REST publish always kept it (2026-11-20, `planDraftSend`): every version through `updatePost` draft -> scheduled, a refused one failing alone, an added account created, a left-out one kept as a draft; a dead connection is refused as a fresh send\'s is (`sendTokenRefusal`). Only a never-saved post (and a loaded failed or held one) is created fresh.', COMPOSE, 'PUT /api/posts/update'),
    mcp: okNote('`post_id`, `post_ids` or `campaign_id`; waits up to 25s. The account check runs first, as for schedule_post. A publish still processing answers `pending` with `checkAfterSeconds` (an estimate per platform and media, `publish_timing.py`) and a `nextStep` to check once, and get_post / list_posts on a post still going out show `status: "publishing"` with `publishingStartedAt` and the same check time, plus a line not to report or retry before it, so a slow carousel is not reported stuck before it goes out (#3258).', 'publish_post'),
    api: okNote('One post, `postIds` (at most 10, `MAX_BATCH_PUBLISH`, each post the one-post publish and answered alone as a `post_result`; one request against the rate limit, #3096), or a campaign (at most 10); 202 and no wait, poll GET (MCP waits up to 25s). The account check runs first, as for schedule.', 'POST /api/v1/posts/[postId]/publish', 'POST /api/v1/posts/publish', 'POST /api/v1/campaigns/[campaignId]/publish'),
  },
  {
    id: 'unschedule',
    group: 'sending',
    label: 'Move a scheduled post back to draft (cancels its task)',
    web: ok('POST /api/posts/disapprove', COMPOSE),
    mcp: okNote('`status="draft"`; with `post_ids`, up to 50 posts in one call (a session unscheduled 54 one call each, 2026-11-01).', 'update_post'),
    api: okNote('`/unschedule`, or PATCH `status: "draft"`; cancels the queued task as MCP does. `POST /api/v1/posts/unschedule` takes `postIds`, up to 50 (`MAX_BATCH_CHANGE`), each answered alone (#3096).', 'POST /api/v1/posts/[postId]/unschedule', 'POST /api/v1/posts/unschedule', 'PATCH /api/v1/posts/[postId]'),
  },
  // Approvals (Agency, `settings.requireApproval`): every send is held as
  // `pending_approval` until a person approves it (src/lib/posts/approval-gate.ts).
  {
    id: 'approve_post',
    group: 'sending',
    label: 'Approve a post held for approval, or ask for changes',
    web: okNote('Approve replays the held send (schedule or publish now, or a new time when the asked-for one passed); changes hands it back as a draft with a note. From a posts row, the "Approve as admin" bar and the post details.', 'POST /api/posts/[postId]/approval', 'src/components/posts/shared/approval-panel.tsx', POSTS_PAGE),
    mcp: absent(APPROVAL_REASON, APPROVAL_DECISION),
    api: absent(APPROVAL_REASON, APPROVAL_DECISION),
  },
  {
    id: 'list_pending_approval',
    group: 'sending',
    label: 'See the posts waiting for approval',
    web: okNote('The "To approve" tab and status chip; a legend swatch on the calendar.', POSTS_PAGE, CALENDAR_PAGE),
    mcp: okNote('`status="pending_approval"`; a held send answers `status: "pending_approval"`.', 'list_posts'),
    api: okNote('`status=pending_approval`; a held send reads `status: "pending_approval"` (and `pendingApproval` on a post_result).', 'GET /api/v1/posts'),
  },
  {
    id: 'read_approval',
    group: 'sending',
    label: "See a post's approval: changes requested and the reviewer's note",
    web: okNote('The note on a handed-back draft in the post details timeline.', 'src/components/posts/details/post-details-page.tsx'),
    mcp: okNote('`approval` {state, note, decidedBy, decidedAt, requestedFor} on each post (src/lib/posts/approval-summary.ts); their descriptions say a `changes_requested` draft is re-sent after the edit.', 'get_post', 'list_posts'),
    api: okNote('`approval` on every post read, the same `approvalSummary`.', 'GET /api/v1/posts/[postId]', 'GET /api/v1/posts'),
  },
  {
    id: 'require_approval',
    group: 'workspaces',
    label: 'Require approval before posts go out (Agency)',
    web: okNote('`requireApproval`, refused with `approvals_not_on_plan` without Agency. The switch in workspace settings; off Agency, a line pointing to the Agency plan.', 'PATCH /api/workspace/[workspaceId]', 'src/components/workspace/workspace-approvals-section.tsx'),
    mcp: absent('The gate holds the agent\'s own sends, so the agent cannot switch it off.', APPROVAL_DECISION),
    api: absent('The gate holds an API client\'s own sends, so the API cannot switch it off.', APPROVAL_DECISION),
  },
  {
    id: 'retry_failed',
    group: 'sending',
    label: 'Retry a failed post',
    web: ok('POST /api/posts/retry', POSTS_PAGE),
    mcp: okNote('publish_post on a failed post is the retry.', 'publish_post'),
    api: okNote('Publish on a failed post is the retry (`retried: true`), as on MCP.', 'POST /api/v1/posts/[postId]/publish'),
  },
  {
    id: 'ideas',
    group: 'drafting',
    label: 'Keep post ideas with no account yet, and turn one into drafts',
    web: okNote(
      'The Ideas tab on Posts, first in idea → draft → scheduled → published (open ideas, then the ones drafted this month), and each idea\'s own page: New idea, edit, delete, "Turn into post" (one draft per chosen account from the idea\'s text) and what it became. `src/lib/ideas/ideas.ts`.',
      'GET /api/workspace/[workspaceId]/ideas',
      'POST /api/workspace/[workspaceId]/ideas',
      'GET /api/workspace/[workspaceId]/ideas/[ideaId]',
      'PATCH /api/workspace/[workspaceId]/ideas/[ideaId]',
      'DELETE /api/workspace/[workspaceId]/ideas/[ideaId]',
      'POST /api/workspace/[workspaceId]/ideas/[ideaId]/convert',
      'src/components/posts/ideas/ideas-view.tsx',
      'src/components/posts/ideas/idea-detail.tsx',
      'src/app/[locale]/(app)/workspace/[workspaceId]/posts/page.tsx',
      'src/app/[locale]/(app)/workspace/[workspaceId]/posts/ideas/[ideaId]/page.tsx',
    ),
    mcp: okNote(
      '`create_post(idea=true)` saves one, `list_posts(status="idea")` lists them, `create_post(idea_id=…)` marks one done once the AI wrote each account\'s draft itself. `update_post(idea_id=…, text=…, title=…)` rewrites its notes and title (titles 2026-11-19, #3073; an idea\'s id as `post_id` works too), `add_media(attach_to_post_ids=[ideaId])` / `attach_media(post_id=ideaId)` put photos on it, and `delete_post(idea_id=…)` deletes it (2026-11-16, #2945).',
      'create_post',
      'list_posts',
      'update_post',
      'add_media',
      'delete_post',
    ),
    api: missing('No /v1/ideas yet (2026-11-10): built for the web and MCP first.'),
  },
  {
    id: 'drafts_to_ideas',
    group: 'drafting',
    label: 'Move unscheduled drafts to Ideas in bulk (text, media and links kept, account dropped)',
    web: okNote(
      '"Move to Ideas" on the selection bar of the Posts page\'s Drafts tab, after a confirm with the count. `src/lib/ideas/from-posts.ts`.',
      'POST /api/workspace/[workspaceId]/backlog/to-ideas',
    ),
    mcp: okNote('`update_post(post_ids=…, status="idea")`, each post answered in `moved` / `notMoved`.', 'update_post'),
    api: missing('No /v1/ideas yet (2026-11-11), so no move into them either; same as the `ideas` row.'),
  },
  {
    id: 'backlog_schedule',
    group: 'sending',
    label: 'Schedule several drafts into their accounts\' next free slots',
    web: okNote('"Schedule into free slots" on the Posts page\'s Drafts tab, one draft after another so each takes its own slot.', 'POST /api/workspace/[workspaceId]/backlog/schedule'),
    mcp: okNote('`schedule_post(post_ids=…, scheduled_for="next_slot")`.', 'schedule_post'),
    api: okNote('`{"scheduledFor": "next_slot"}` on one post, or on `POST /api/v1/posts/schedule` with `postIds` (up to 25), one post after another so each takes its own slot (#3096).', 'POST /api/v1/posts/[postId]/schedule', 'POST /api/v1/posts/schedule'),
  },
  {
    id: 'delete_post',
    group: 'sending',
    label: 'Delete a post from Antwork',
    web: okNote('"Also delete from <network>" only where Antwork can delete there (`canDeleteFromPlatform`): never Instagram or TikTok, and YouTube only where the owner holds `youtube.force-ssl` (`GET /api/posts/[postId]/live-edit` `youtube.delete`); elsewhere a note says where to remove it, YouTube Studio with the video\'s link (#3669). On every surface those networks answer `platformDeletionUnsupported` and no task is queued.', 'DELETE /api/posts/delete', POSTS_PAGE),
    mcp: okNote('`post_ids` deletes up to 50 with the same options, each answered alone (2026-11-09). A network it cannot delete from answers `platformDeletionNote` (YouTube Studio with the video\'s link on YouTube).', 'delete_post'),
    api: okNote('One post, or `POST /api/v1/posts/delete` with `postIds`, up to 50 (`MAX_BATCH_CHANGE`), each answered alone (#3096). A POST because a DELETE body does not always arrive.', 'DELETE /api/v1/posts/[postId]', 'POST /api/v1/posts/delete'),
  },
  {
    id: 'edit_live_post',
    group: 'sending',
    label: "Change a published post's text on the platform",
    web: okNote('"Edit text" on the post details page, where the platform allows it.', 'POST /api/posts/[postId]/live-edit', 'src/components/posts/details/live-edit.tsx'),
    mcp: okNote('`text` alone on a published post; needs the publish scope. `editPublishedPost` through the internal update-post route. Any other change, or text on a platform with no edit, is refused with what can change there, the manual path and its link (`manualEdit`: YouTube Studio, the Instagram app...) and that recreating it publishes a duplicate (`publishedEdits` in platform-rules.json, `published-edit-guidance.ts`). YouTube: see `youtube_live_video_changes`; its visibility stays manual.', 'update_post'),
    api: okNote('`text` alone on a published post; needs `publish`. Other platforms answer `edit_not_supported_on_platform`, and other fields `post_already_published`, each message naming the manual path as on MCP (`publishedEditGuidance`).', 'PATCH /api/v1/posts/[postId]'),
  },
  {
    id: 'youtube_live_video_changes',
    group: 'sending',
    label: "Change a published YouTube video: thumbnail, title, description, tags, spoken language, caption tracks, playlist",
    web: okNote('"Edit video on YouTube" on the post details page, shown when `GET /api/posts/[postId]/live-edit` says the channel\'s owner has `youtube.force-ssl` (`inScopeReview` owners while `YOUTUBE_REPLIES_LIVE` is off; #2766). Everyone else gets "Change thumbnail on YouTube", the one change `youtube.upload` covers (#3568).', 'POST /api/posts/[postId]/live-edit', 'src/components/posts/details/youtube-live-edit.tsx'),
    mcp: okNote('`update_post(post_id, platform_options={title, description, tags, defaultAudioLanguage, captions, playlist, thumbnailUrl})` on a published YouTube post, through `editPublishedPost` → `edit-published-youtube.ts`. `thumbnailUrl` alone needs only `youtube.upload` (every channel, Shorts too; #3568) and is in the docstring; the rest is refused `youtube_manage_unavailable` (scope not asked yet) or `reconnect_required` (token without it), and taught through the published-post refusal. A thumbnail YouTube refuses answers `youtube_thumbnail_unverified_channel` (403, no verified phone) or `youtube_thumbnail_rate_limited` (429).', 'update_post'),
    api: absent(YOUTUBE_API_REASON, YOUTUBE_API_DECISION),
  },
  {
    id: 'youtube_upload_extras',
    group: 'sending',
    label: 'Add a new YouTube upload to a playlist and give it caption tracks',
    web: missing('The YouTube page (`youtube_review`) takes a playlist, not captions. The composer has no playlist or caption fields. A post that carries them (from MCP or the API) shows a notice in the validation bar when the owner is not asked for `youtube.force-ssl`: the upload will go out without them (#3460).'),
    mcp: okNote('`platform_options` `playlist` and `captions` on create_post and update_post, applied after the upload (`applyYouTubeExtras` in `youtube/publisher.ts`) only where the owner has `youtube.force-ssl` (`inScopeReview` owners while `YOUTUBE_REPLIES_LIVE` is off). Elsewhere the video publishes without them, and the create, update, schedule and publish results say so first in `youtubeExtrasNote` + `youtubeExtrasSkipped` (`youtube/extras-notice.ts`, #3460). Never refused.', 'create_post', 'update_post'),
    api: absent(YOUTUBE_API_REASON, YOUTUBE_API_DECISION),
  },
  {
    id: 'youtube_review',
    group: 'sending',
    label: 'Review the videos ready for YouTube, approve each one, and follow its upload',
    web: okNote('The YouTube page: every library video and video post with its text filled in, one approval each, by the workspace owner or whoever connected the channel (`mayApprove`, src/lib/youtube-uploads/approver.ts). The composer hands its YouTube version to it (`youtube/prepare`) and sends the other networks as usual. Shown where `youtubePageEnabled()` says so.', 'src/app/[locale]/(app)/workspace/[workspaceId]/youtube/page.tsx', 'POST /api/workspace/[workspaceId]/youtube/uploads'),
    mcp: absent('The approval is a person\'s, on the page. An assistant still adds a video to the library, and its YouTube posts keep their own approval.', 'GitHub #457'),
    api: absent(YOUTUBE_API_REASON, YOUTUBE_API_DECISION),
  },
  {
    id: 'youtube_studio_only',
    group: 'sending',
    label: 'YouTube end screens, the Shorts related video, playlist order, channel homepage sections',
    web: absent('End screens and the Shorts related video have no Data API endpoint; playlist order and channelSections are channel management, not posting (#2766). YouTube Studio.', 'GitHub #2766'),
    mcp: absent('Same: no Data API endpoint, or channel management rather than posting (#2766).', 'GitHub #2766'),
    api: absent('Same: no Data API endpoint, or channel management rather than posting (#2766).', 'GitHub #2766'),
  },
  {
    id: 'recurring_posts',
    group: 'sending',
    label: 'Repeat a post, or keep it in an evergreen queue that fills empty posting slots',
    web: okNote(
      '"Repeat" and "Evergreen" on the post details page; the "Recurring & evergreen" list on Posts. Paid plans; not on TikTok.',
      'PUT /api/posts/[postId]/recurrence',
      'GET /api/workspace/[workspaceId]/recurrences',
      'PATCH /api/recurrences/[recurrenceId]',
      'src/components/posts/recurrence/recurrence-panel.tsx',
    ),
    mcp: okNote('`repeat` / `evergreen` / `variants` on update_post; `list_posts(recurring=true)` lists them. Through the internal recurrence route.', 'update_post', 'list_posts'),
    api: okNote(
      'Paid plans (402 `recurring_requires_upgrade`). Each post made is a normal post, through every scheduling check.',
      'GET /api/v1/posts/[postId]/recurrence',
      'PUT /api/v1/posts/[postId]/recurrence',
      'DELETE /api/v1/posts/[postId]/recurrence',
      'GET /api/v1/recurrences',
      'PATCH /api/v1/recurrences/[recurrenceId]',
    ),
  },
  {
    id: 'delete_from_platform',
    group: 'sending',
    label: 'Also delete the live post from the platform',
    web: ok('src/components/posts/dialogs/delete-post-confirmation-dialog.tsx'),
    mcp: okNote('`delete_from_platforms`.', 'delete_post'),
    api: okNote('`?deleteFromPlatform=true`.', 'DELETE /api/v1/posts/[postId]'),
  },

  // ── Reading posts ───────────────────────────────────────────────────────
  {
    id: 'list_posts',
    group: 'reading',
    label: 'List posts',
    web: ok(POSTS_PAGE),
    mcp: okNote('Filters: status, query, platform, campaign, date range. `agentListPosts` (src/lib/posts/agent-post-reads.ts) through the internal list-posts route. Paged by `cursor` / `nextCursor` + `hasMore` (2026-11-09): a document cursor, since the list keeps legacy string-dated posts the REST `millis:id` cursor cannot carry; a filtered page can be short.', 'list_posts'),
    api: okNote(
      'Filters `status`, `workspaceId`, `accountId` (with `status`), `campaignId`, `from`/`to`; index-backed combinations only (src/lib/posts/list-posts.ts). No text or platform filter.',
      'GET /api/v1/posts',
    ),
  },
  {
    id: 'get_post',
    group: 'reading',
    label: 'Get one post with its outcome',
    web: okNote('Opening the post page re-reads it from its network when its numbers are older than the floor (`liveReadNow`, 15 min, LinkedIn 1 h; never X, which is billed), through `GET /api/posts/[postId]/performance` (2026-11-18).', 'GET /api/posts/[postId]'),
    mcp: okNote('The same live read on `get_post` (an X post only when nothing has read it). `agentReadPost` (src/lib/posts/agent-post-reads.ts) through the internal post-read route; metric cells in the same call. `post_ids` reads up to 25 in one call, one entry (or error) per id; with comments, up to 5 (2026-11-09). A soft-deleted (published) post answers a tombstone: `status: "deleted"`, `deletedAt`, `platformDeletion` per network (done / queued / failed / unsupported / not_requested); a TikTok post still to send carries `settingsRequired.tiktokChoices` (2026-11-09). A published post carries `previewUrl` (its first library file as a signed JPEG on api.antwork.io) and a video\'s `durationSeconds` (`publishedPostPreview`, src/lib/media/post-preview.ts, #220).', 'get_post'),
    api: okNote('The same live read as MCP `get_post`, with the same `previewUrl` / `durationSeconds` on a published post. `GET /api/v1/posts?ids=` reads up to 25 (`MAX_BATCH_READ`) in one request through the same read (`readPostDetail`), with `notFound` for the ids that are not posts (#3096).', 'GET /api/v1/posts/[postId]', 'GET /api/v1/posts'),
  },
  {
    id: 'calendar',
    group: 'reading',
    label: 'Calendar: posts by day over a date range',
    web: okNote('Drafts with a tentative date show on it, dashed and labelled "Draft"; a drag moves only that date and never schedules (`onCalendar`, src/lib/posts/draft-proposal.ts, 2026-11-19).', CALENDAR_PAGE),
    mcp: okNote('`group_by_day=true`; the same list-posts route and the same `onCalendar` rule: a dated draft comes back with `status: "draft"`.', 'list_posts'),
    api: okNote('`workspaceId` (or `accountId`) with `from`/`to`, ordered by `scheduledFor`; no per-day grouping.', 'GET /api/v1/posts'),
  },
  {
    id: 'attention_view',
    group: 'reading',
    label: 'What needs the user: recent failures, posts that will fail on an account needing reconnection, pending approval, drafts, next scheduled',
    web: okNote(
      'Home\'s "For you today" and "Up next" (`buildNeeds` / `upcomingPosts`, src/lib/home/overview.ts), from posts the app already holds; `willFail` (scheduled on an account that needs reconnecting, `reconnectBlockedPosts`) is also Posts\' Needs you and the red "Reconnect" badge on Home, Posts and Calendar rows (#3274); `xTooLong` (scheduled X posts over 280 on an account X holds to 280, `xTooLongPosts`) is a Home item and Posts\' Needs you (#3492); `firstCommentSkipped` (scheduled with a first comment on an account whose grant lacks the comment permission, `firstCommentSkippedPosts`) is a Home item, its own Needs you heading and a note on the post details page (#3402). A YouTube upload waiting for the daily upload reset (`waitingUntil`, #3493), or a LinkedIn post held 24 hours for its one send after the daily share limit (#3628), needs nobody: it leaves Home and Needs you and reads "Waiting" with its time and reason in Posts, on its page and in the publish toast.',
      'src/app/[locale]/(app)/workspace/[workspaceId]/home/page.tsx',
    ),
    mcp: okNote(
      '`attention=true`: `failed` (three days, with `advice` / `autoRetrying`, and `waitingUntil` on a YouTube upload waiting for the daily upload reset, #3493, or a LinkedIn post held for its one send after the daily share limit, #3628, as `recentFailures` carries it), `willFail` (scheduled on an account that needs reconnecting, with `accountName`), `xTooLong` (scheduled X posts over 280 on an account X holds to 280, with `accountName`, `characterCount`, `characterLimit`; #3492), `firstCommentSkipped` (scheduled with a first comment the network will refuse until reconnected, with `accountName` and a signed `reconnectUrl`; #3402), `pendingApproval`, `drafts` (`stale`, `mediaRequired`, Home\'s definitions) and `upcoming`, five each with `attentionCounts`. `agentAttention` (src/lib/posts/agent-post-reads.ts) through the internal list-posts route; four indexed queries and four counts, plus the broken-account read and, only when there is one, its scheduled posts, and the active-account read and, only when one lacks the comment permission, its scheduled posts.',
      'list_posts',
    ),
    api: okNote(
      '`attention=true` answers `post_attention`: the same `agentAttention` buckets (`failed` with `advice` / `autoRetrying` / `waitingUntil`, also `error.waitingUntil` on the post object, `willFail` with `accountName`, `xTooLong` with `accountName` / `characterCount` / `characterLimit`, `firstCommentSkipped` with `accountName` / `reconnectUrl` (the Connections page), `pendingApproval`, `drafts` with `stale` / `mediaRequired`, `upcoming`) and `attentionCounts`; `limit` is per bucket (default 5, as MCP; at most 10). Takes `workspaceId` and `limit` only; any other list filter is `invalid_filter`.',
      'GET /api/v1/posts',
    ),
  },
  {
    id: 'fetch_platform_posts',
    group: 'reading',
    label: 'Read what an account already published on the platform (outside Antwork)',
    web: okNote('Home\'s "Your recent posts": the newest only, no paging back (older own posts are an AI and API read, #3366).', 'GET /api/workspace/[workspaceId]/recent-posts'),
    mcp: okNote('Every account at once: `fetchWorkspacePlatformPosts` (src/lib/platforms/common/workspace-platform-posts.ts) through the internal platform-posts route, each account the same `fetchPlatformPosts` as the API. Posts carry `mediaUrls` where the read gives files (platform-post-media.ts), for add_media(url=…) to repost, and `previewUrl` (a signed 24-hour JPEG on api.antwork.io, `media/preview-url.ts` and the agent\'s `/previews/{token}`: Instagram, Facebook, Threads, YouTube, TikTok, Pinterest, Bluesky) and `durationSeconds` (YouTube, TikTok, Mastodon), so an AI in a sandbox can see what was posted (#220). Instagram and TikTok page back: an entry carries `nextCursor` while older posts exist and `cursor` reads that account\'s next page (opaque, bound to the account, `PAGED_PLATFORMS`; X stays at one read, it bills per post; 2026-11-25, #3366). A platform with no account answers get_post_context\'s `no_connected_account` (`noConnectedAccount`: what is connected, `connectUrl`, `copyUrl`), never a bare sentence (2026-11-09).', 'fetch_platform_posts'),
    api: okNote('One account per call; its own per-key limit (10 per 10 minutes) because it spends the platform quota. Same `mediaUrls`, `previewUrl` / `durationSeconds` and the same `nextCursor` / `cursor` paging (Instagram, TikTok) as MCP.', 'POST /api/v1/accounts/[accountId]/platform-posts:fetch'),
  },
  {
    id: 'viral_discovery',
    group: 'reading',
    label: "Find other people's posts that went viral, by search or by creator",
    web: absent(
      "The analysis is the user's AI's job (spot the pattern, write the variations), and the web app has no AI. Revisit with an Inspiration tab.",
      'Plan "Viral-post discovery for the user\'s AI" (2026-11-06), approved by Iker',
    ),
    mcp: okNote(
      '`source="search"` (`query`) or `"account"` (`handle`): `discoverPlatformPosts` (src/lib/platforms/discovery/) through the internal platform-discovery route. X, YouTube, Bluesky and Mastodon; Instagram by creator only (Business Discovery on graph.facebook.com, so a Unified or Facebook Login reader; an Instagram Login-only workspace gets `instagram_reconnect_for_discovery` with the `loginVia=unified` reconnect link). Instagram search (needs Public Content Access, not requested) and every other network answer `unsupported` with the way around it. Paid plans; Free is refused with a `preview` (count, top topics, formats, no posts) from the cache or a read X does not bill (#2944); X has a weekly budget per owner; reads cached 24h in `discovery_cache`.',
      'fetch_platform_posts',
    ),
    api: okNote('`source`, `query`, `handle`, `sinceDays` in the body, on that account\'s token; `maxPosts` is the limit. Same engine, same gates; the Free 402 names the preview\'s count and topics in its message.', 'POST /api/v1/accounts/[accountId]/platform-posts:fetch'),
  },

  // ── Analytics ───────────────────────────────────────────────────────────
  {
    id: 'performance',
    group: 'analytics',
    label: 'Per-post performance metrics',
    web: ok('GET /api/workspace/[workspaceId]/analytics/performance', 'GET /api/posts/[postId]/performance', ANALYTICS_PAGE),
    mcp: okNote('`get_performance` is buildWorkspacePerformance shaped by `performanceTable` (src/lib/metrics/performance-table.ts) through the internal performance-table route; rows carry `goal`. Its `findings` (`performance-findings.ts`, 2026-10-30; `growth` and `digest` 2026-11-02) are the API\'s `findings=true`; the web shows the same comparisons on the analytics page (the period toggle, the timing heatmap, the insights panel).', 'get_performance', 'get_post'),
    api: okNote('Workspace report (per post and per platform) from buildWorkspacePerformance, rows with `goal`; `findings=true` adds MCP get_performance\'s findings; `coverage` (`scope`, per platform counts, `notThroughAntwork` from `loadReadbackGaps`) is MCP\'s `performanceCoverage`, its note naming the API\'s fields; not on GET /api/v1/posts/{id}.', 'GET /api/v1/analytics/performance'),
  },
  {
    id: 'refresh_metrics',
    group: 'analytics',
    label: 'Refresh the numbers from the networks now',
    web: okNote('The analytics page\'s "Updated … · Refresh" line (`freshness-bar.tsx`): re-reads the accounts on screen (`manualRefreshAccounts`), then each rests 15 minutes (LinkedIn an hour); X is never re-read (2026-11-19). A single post refreshes when its page opens (`liveReadNow`).', 'POST /api/workspace/[workspaceId]/analytics/refresh'),
    mcp: okNote('`get_performance(refresh=true)`: the same `manualRefreshAccounts` through the internal performance-table route, with `refresh` (per account outcome) in the answer. `get_post` re-reads one post by itself.', 'get_performance'),
    api: missing('No refresh on GET /api/v1/analytics/performance yet (2026-11-19): built for the web and MCP first. GET /api/v1/posts/{id} already re-reads one post.'),
  },
  {
    id: 'version_comparison',
    group: 'analytics',
    label: 'Where a post with a version per network did best, and which network wins most often',
    web: okNote(
      'The post page ranks a published post\'s versions ("Where it did best", from the versions it already holds) and the analytics overview has "Best network for the same post" (`networkWins` over the rows it holds); no read of their own.',
      'src/components/posts/details/where-it-did-best.tsx',
      'src/components/workspace/analytics/best-network.tsx',
    ),
    mcp: okNote(
      '`get_performance(post_id=…)` adds `versions` when the post has versions on other accounts, `get_performance(campaign_id=…)` gives `versions` alone (`loadVersionComparison` through the internal engagement-history route), and the report\'s `findings.networkWins` rolls it up; all `src/lib/metrics/version-comparison.ts`.',
      'get_performance',
    ),
    api: okNote('`postId` or `campaignId` answers `version_comparison`; `findings=true` carries `networkWins`.', 'GET /api/v1/analytics/performance'),
  },
  {
    id: 'performance_sheet',
    group: 'analytics',
    label: 'Metrics as flat rows for a sheet or dashboard',
    web: okNote('The analytics page\'s CSV export (`buildAnalyticsCsv`).', ANALYTICS_PAGE, 'src/lib/metrics/analytics-csv.ts'),
    mcp: okNote('`get_performance(format="table")`: `performanceSheet` (src/lib/metrics/performance-table.ts), one row per post (postId, account, platform, publishedAt, url, likes, comments, shares, impressions, reach, saves, clicks) and per account followers with change, from the report and the follower table get_performance already reads; no findings.', 'get_performance'),
    api: okNote('`format=table` answers `PerformanceTable`, the same `performanceSheet`.', 'GET /api/v1/analytics/performance'),
  },
  {
    id: 'engagement_history',
    group: 'analytics',
    label: 'Engagement over time (per day)',
    web: ok('GET /api/workspace/[workspaceId]/analytics/series', ANALYTICS_PAGE),
    mcp: okNote('`get_performance`\'s `daily` and `followers`, and `get_performance(post_id=…)` for one post: the same `engagement-history.ts` as the API. By default (2026-11-13, #2871) as columns for a chart (`performance-series.ts`: `dates` plus one array per platform and metric or per account, weekly past 31 days), so 90 days fit one tool result; `format="rows"` keeps the API\'s long `{schema, rows, rowCount}` tables. `get_engagement_history` folded into it 2026-10-30.', 'get_performance'),
    api: okNote('The `{schema, rows, rowCount}` tables of MCP get_performance\'s `daily` and `followers` (`src/lib/metrics/engagement-history.ts`); `postId` for one post.', 'GET /api/v1/analytics/daily'),
  },
  {
    id: 'follower_growth',
    group: 'analytics',
    label: 'What brought followers (per post, and per stretch between follower counts)',
    web: absent(
      'The analytics page is charts first (design C, 2026-11-07) and the text-heavy "What brought followers" panel was left out of it; follower growth shows as the followers tile, its per-day chart and the "By account" table (design MgB71, 2026-11-11). The per-post and per-stretch attribution stays on MCP and the API, where an AI explains it.',
      'Decided by Iker, 2026-11-07',
    ),
    mcp: okNote('`findings.growth` (per-post follows) and `findings.growth.days` (stretches between daily follower counts, growth with posts vs without), plus the digest line.', 'get_performance'),
    api: okNote('`findings=true` returns the same `growth` block.', 'GET /api/v1/analytics/performance'),
  },
  {
    id: 'best_times',
    group: 'analytics',
    label: 'Best times to post',
    web: ok('GET /api/workspace/[workspaceId]/best-times', 'src/components/workspace/compose/suggested-time-chips.tsx'),
    mcp: okNote('`bestTimes` per account.', 'get_post_context'),
    api: okNote('`include=bestTimes`, the same `bestTimesFor`.', 'GET /api/v1/accounts/[accountId]'),
  },

  // ── Social accounts ─────────────────────────────────────────────────────
  {
    id: 'list_accounts',
    group: 'accounts',
    label: 'List connected accounts and their health',
    web: ok(CONNECTIONS_PAGE),
    mcp: okNote('`socialAccountsForAgent` (src/lib/workspaces/agent-workspace-reads.ts) through the internal social-accounts route. YouTube accounts carry `channelUrl` (also on create_post\'s echo), to tell a brand channel from the personal one. `connectAttempts`: the last day\'s latest connect per platform and how it ended (`recentConnectAttempts`, 2026-11-09). `pausedAccounts` + `chooseActiveUrl`: accounts paused above the plan limit and the picker link (2026-11-10).', 'list_social_accounts'),
    api: okNote('`tokenHealth` per account; YouTube channels are not listed (`youtube_not_available_via_api`). No `connectAttempts` here: this list spans every workspace the key reaches, and the per-workspace connect-urls carries them.', 'GET /api/v1/accounts'),
  },
  {
    id: 'account_detail',
    group: 'accounts',
    label: 'One account with the settings a post to it takes (and its Pinterest boards)',
    web: okNote('The settings panel for the selected account.', COMPOSE_SIDEBAR, 'GET /api/socials/pinterest/boards'),
    mcp: okNote('Per account in get_post_context: `boards`, and `platformOptions` on post results.', 'get_post_context'),
    api: okNote('Plus `dailyPostCap`, and on request `recentPosts` and `bestTimes`.', 'GET /api/v1/accounts/[accountId]'),
  },
  {
    id: 'account_profile',
    group: 'accounts',
    label: "Read or change a connected account's profile (name, bio, website, picture, banner)",
    web: missing('No profile view or editor in the app; the user edits the profile in the network.'),
    mcp: okNote(
      'Reads X, Facebook Page and YouTube profiles and answers `editable`; changes a YouTube channel\'s description and banner where `youtubeForceSslRequestedFor` holds. X (OAuth 2.0 has no profile scope) and Facebook (`pages_manage_metadata`, not asked) refuse every change with `profile_field_unsupported`; other networks `profile_unsupported`; `approval_required` where the workspace holds sends for approval (src/lib/profiles/account-profile.ts, #261).',
      'update_profile',
    ),
    api: missing('No v1 route; the engine is `src/lib/profiles/account-profile.ts`.'),
  },
  {
    id: 'connect_account',
    group: 'accounts',
    label: 'Connect a new account',
    web: ok(CONNECTIONS_PAGE),
    mcp: okNote('Per-platform links from `buildConnectLinks` (src/lib/connections/connect-links.ts) through the internal connect-urls route; OAuth finishes in the browser. `connectAttempts` says how each platform\'s latest attempt in the last day ended (failure `reason`, `nextStep`; a YouTube connect that granted a channel already here is `connected` with `same_channel_again`, a TikTok one that came back as an account already here with `same_account_again`), from `social_connect_attempts`. `copyUrls`: each link in ~45 characters (`/api/c/<code>/<platform>`, connect-short-links.ts), for when a tapped link does nothing in ChatGPT on a phone (2026-11-09).', 'get_connection_urls'),
    api: okNote(
      'Per-platform links from `buildConnectLinks`, the builder MCP uses, signed for the key owner; OAuth finishes in the browser. `connectAttempts` as on MCP. No `copyUrls`: a developer\'s code hands the link over itself, and each short copy is a Firestore write.',
      'GET /api/v1/workspaces/[workspaceId]/connect-urls',
    ),
  },
  {
    id: 'reconnect_account',
    group: 'accounts',
    label: 'Reconnect an account whose token expired',
    web: ok('POST /api/socials/[accountId]/reauthenticate', 'src/components/workspace/socials-tab.tsx'),
    mcp: okNote('`reauthUrl` per unhealthy account. `platformHold` names a hold reconnecting does not lift (Instagram checkpoint, action block or account restriction, `platform-hold.ts`; a Pinterest app-access refusal, seen at connect, since 2026-11-26), as the web banner does (2026-11-02). `get_post_context` carries it on the account too (2026-11-29).', 'list_social_accounts', 'get_connection_urls'),
    api: okNote('`tokenHealth` says which; the connect link for that platform reconnects it. No per-account `reauthUrl`. `platformHold` as on MCP.', 'GET /api/v1/workspaces/[workspaceId]/connect-urls'),
  },
  {
    id: 'disconnect_account',
    group: 'accounts',
    label: 'Disconnect an account',
    web: ok('POST /api/socials/[accountId]/disconnect', 'src/components/workspace/socials-tab.tsx'),
    mcp: absent('A disconnect can move the Stripe quantity, so it happens in the web app only.', 'AGENTS.md "Do NOT reintroduce": `disconnect_social_account` cut 2026-10-17'),
    api: absent('A disconnect can move the Stripe quantity, so it happens in the web app only.', 'AGENTS.md "Do NOT reintroduce": `disconnect_social_account` cut 2026-10-17'),
  },
  {
    id: 'revoke_ai_connection',
    group: 'accounts',
    label: 'List the AI assistants signed in to the account and revoke one',
    web: okNote(
      'Settings · Connected apps (`?section=apps`): the user\'s own live OAuth grants, each with Revoke behind a confirmation. Revoke ends every token of that grant at once, without the rotation grace (`disconnected_at`), so its next MCP call and its refresh are refused (polynode-co/antwork.io#3755).',
      'GET /api/user/mcp-clients',
      'DELETE /api/user/mcp-clients/[clientId]',
      'src/components/settings/connected-apps-section.tsx',
    ),
    mcp: absent(
      'A connected client revokes its own grant through the standard `/oauth/revoke` (RFC 7009); revoking other clients is the account holder\'s act in the web app, and a tool would load into every session.',
      'polynode-co/antwork.io#3755',
    ),
    api: absent(
      'An API key belongs to the account holder and is revoked on Developer › API keys; the AI connections are OAuth grants the web app manages.',
      'polynode-co/antwork.io#3755',
    ),
  },
  {
    id: 'sign_out_everywhere',
    group: 'accounts',
    label: 'Sign out of every browser and AI connection at once',
    web: okNote(
      'Settings · Security (`?section=security`): revokes the Firebase refresh tokens and ends every AI connection of the user (`disconnectAllAiClients`), this browser included. The sensitive routes (billing, account and security settings, connecting and disconnecting accounts, API keys, members) refuse an ID token issued before it (`checkRevoked`, `sensitive-routes-check-revoked.test.ts`) and the browser signs out on that answer. API keys keep working; the confirmation says so and links to them (polynode-co/antwork#228).',
      'POST /api/user/sign-out-everywhere',
      'src/components/settings/security-section.tsx',
    ),
    mcp: absent(
      'It ends the very connection that would call it, and every other one; the account holder does it in the web app. A client ends its own grant through `/oauth/revoke`.',
      'polynode-co/antwork#228',
    ),
    api: absent(
      'An API key cannot end browser sessions: a leaked key could then lock its owner out of every device. Keys are deleted on Developer › API keys.',
      'polynode-co/antwork#228',
    ),
  },
  {
    id: 'choose_active_accounts',
    group: 'accounts',
    label: 'Choose which accounts stay active when the plan holds fewer than are connected',
    web: okNote('The paused banner on Connections opens the picker (`?choose=active` opens it too); the others stay paused with their tokens, and their scheduled posts go back to drafts until they return (src/lib/billing/choose-active-accounts.ts, 2026-11-10).', 'POST /api/socials/active-accounts', 'src/components/connections/choose-active-dialog.tsx'),
    mcp: absent('A plan choice the owner makes in the web app; list_social_accounts lists `pausedAccounts` with `chooseActiveUrl`, the link to the picker. A tool would load into every session for a once-per-downgrade action.', 'Issue #2629, 2026-11-10'),
    api: absent('A plan choice the owner makes in the web app, like disconnecting.', 'Issue #2629, 2026-11-10'),
  },

  // ── Workspaces ──────────────────────────────────────────────────────────
  {
    id: 'list_workspaces',
    group: 'workspaces',
    label: 'List workspaces',
    web: ok(SIDEBAR),
    mcp: okNote('`listWorkspacesForAgent` (src/lib/workspaces/agent-workspace-reads.ts) through the internal user workspaces route.', 'list_workspaces'),
    api: ok('GET /api/v1/workspaces'),
  },
  {
    id: 'switch_workspace',
    group: 'workspaces',
    label: 'Choose the workspace to act in',
    web: okNote('The sidebar switcher.', SIDEBAR),
    mcp: okNote('Account-wide default, any client; `workspace_id` overrides per call. Written by `setDefaultWorkspace` (src/lib/workspaces/default-workspace.ts) through the internal default-workspace route.', 'set_default_workspace'),
    api: okNote('Per request: `workspaceId` in the body or query.', 'POST /api/v1/posts', 'GET /api/v1/accounts'),
  },
  {
    id: 'create_workspace',
    group: 'workspaces',
    label: 'Create a workspace',
    web: ok('POST /api/workspaces', 'src/components/workspace/create-workspace-modal.tsx'),
    mcp: okNote('createWorkspaceForUser through the internal workspace route, which checks the name; refusals come back coded.', 'create_workspace'),
    api: okNote('createWorkspaceForUser; `Idempotency-Key` honoured.', 'POST /api/v1/workspaces'),
  },
  {
    id: 'update_identity',
    group: 'workspaces',
    label: 'Update workspace identity (name, website, logo)',
    web: okNote('Saved through `editWorkspace` (src/lib/workspaces/update-workspace.ts); the browser no longer writes the document.', 'PATCH /api/workspace/[workspaceId]', WORKSPACE_SETTINGS),
    mcp: okNote('`logo_url` rather than an upload. `editWorkspace` through the internal update-workspace route.', 'update_workspace'),
    api: okNote('`name`, `website`, `logoUrl` (URL, not an upload); `editWorkspace`, bumps brandVersion.', 'PATCH /api/v1/workspaces/[workspaceId]'),
  },
  {
    id: 'update_workspace_settings',
    group: 'workspaces',
    label: 'Workspace settings (timezone, preferred times, tag outbound links)',
    web: okNote('Timezone and link tagging; preferred times are not on the form.', 'PATCH /api/workspace/[workspaceId]', WORKSPACE_SETTINGS),
    mcp: ok('update_workspace'),
    api: okNote('`timezone`, `preferredTimes`, `tagOutboundLinks`; `editWorkspace`.', 'PATCH /api/v1/workspaces/[workspaceId]'),
  },
  {
    id: 'delete_workspace',
    group: 'workspaces',
    label: 'Delete a workspace',
    web: ok('DELETE /api/workspace/[workspaceId]', WORKSPACE_SETTINGS),
    mcp: missing('No tool; no decision recorded either way.'),
    api: absent(
      'Deleting a workspace cancels every post scheduled in it; it stays a deliberate step in the web app.',
      'REST API parity plan (A7), approved by Iker 2026-10-22; PATCH /api/v1/workspaces/{id} docstring',
    ),
  },

  // Members are free and the owner pays (src/lib/workspaces/invites.ts), so who
  // is in a workspace is decided where the bill is: the web app.
  {
    id: 'invite_member',
    group: 'workspaces',
    label: 'Invite someone to a workspace',
    web: ok('POST /api/workspace/[workspaceId]/invites', MEMBERS_SECTION),
    mcp: absent(TEAM_REASON, TEAM_DECISION),
    api: absent(TEAM_REASON, TEAM_DECISION),
  },
  {
    id: 'accept_invite',
    group: 'workspaces',
    label: 'Join a workspace through an invite',
    web: ok('POST /api/invites/accept', 'src/app/[locale]/(app)/invite/[token]/page.tsx'),
    mcp: absent('An invite is accepted from its emailed link, signed in as the invited address.', TEAM_DECISION),
    api: absent('An invite is accepted from its emailed link, signed in as the invited address.', TEAM_DECISION),
  },
  {
    id: 'list_members',
    group: 'workspaces',
    label: "See a workspace's members and pending invites",
    web: ok('GET /api/workspace/[workspaceId]/members', MEMBERS_SECTION),
    mcp: okNote('Not the member list: `list_workspaces` says which workspaces are the user\'s own (`isOwner`).', 'list_workspaces'),
    api: absent(TEAM_REASON, TEAM_DECISION),
  },
  {
    id: 'remove_member',
    group: 'workspaces',
    label: 'Remove a member, or leave a workspace',
    web: okNote('The owner removes; a member leaves. The owner can do neither.', 'DELETE /api/workspace/[workspaceId]/members/[memberId]', MEMBERS_SECTION),
    mcp: absent(TEAM_REASON, TEAM_DECISION),
    api: absent(TEAM_REASON, TEAM_DECISION),
  },
  // Agency roles (src/lib/workspace-roles.ts): the owner and admins set them.
  {
    id: 'set_member_role',
    group: 'workspaces',
    label: 'Make a member an admin or an editor (Agency)',
    web: ok('PATCH /api/workspace/[workspaceId]/members/[memberId]', MEMBERS_SECTION),
    mcp: absent('Member management happens in the web app.', ROLES_DECISION),
    api: absent('Member management happens in the web app.', ROLES_DECISION),
  },
  // Agency client links (src/lib/client-links/): the owner and admins make them.
  {
    id: 'manage_client_links',
    group: 'workspaces',
    label: 'Make, copy and revoke client links (Agency)',
    web: ok(
      'GET /api/workspace/[workspaceId]/client-links',
      'POST /api/workspace/[workspaceId]/client-links',
      'GET /api/workspace/[workspaceId]/client-links/[linkId]',
      'DELETE /api/workspace/[workspaceId]/client-links/[linkId]',
      CLIENT_LINKS_SECTION,
    ),
    mcp: absent(CLIENT_LINKS_REASON, CLIENT_LINKS_DECISION),
    api: absent(CLIENT_LINKS_REASON, CLIENT_LINKS_DECISION),
  },
  {
    id: 'client_link_review',
    group: 'workspaces',
    label: 'A client approves posts or asks for changes from their client link',
    web: okNote('The client page, no login: the link token is the access.', 'POST /api/client/[token]/decision', CLIENT_PAGE),
    mcp: absent(CLIENT_LINKS_REASON, CLIENT_LINKS_DECISION),
    api: absent(CLIENT_LINKS_REASON, CLIENT_LINKS_DECISION),
  },
  {
    id: 'client_link_connect',
    group: 'workspaces',
    label: 'A client connects their own accounts from their client link',
    web: okNote(
      'Every network; the owner is the principal and pays, `connectedBy` is `client:<linkId>`.',
      'GET /api/client/[token]/connect/[platform]',
      'src/app/[locale]/(public)/client/[token]/select/page.tsx',
    ),
    mcp: absent(CLIENT_LINKS_REASON, CLIENT_LINKS_DECISION),
    api: absent(CLIENT_LINKS_REASON, CLIENT_LINKS_DECISION),
  },
  {
    id: 'client_report',
    group: 'workspaces',
    label: 'A client reads the monthly report from their client link, downloads it as CSV, and gets it by email on the 1st',
    web: okNote(
      'Built by src/lib/client-links/report.ts over the Analytics engine; the email is the client-reports cron.',
      'src/app/[locale]/(public)/client/[token]/report/page.tsx',
      'GET /api/client/[token]/report/csv',
      'GET /api/cron/client-reports',
    ),
    mcp: absent(CLIENT_REPORT_REASON, CLIENT_REPORT_DECISION),
    api: absent(CLIENT_REPORT_REASON, CLIENT_REPORT_DECISION),
  },
  {
    id: 'all_clients_view',
    group: 'workspaces',
    label: 'See every client workspace at once: accounts, posts to approve, the next post, one queue (Agency)',
    web: okNote(
      'Owners and admins of Agency workspaces; tiles per client and the queue by status, with approvals inline.',
      'GET /api/agency/overview',
      'GET /api/agency/posts',
      'src/app/[locale]/(app)/workspace/[workspaceId]/agency/page.tsx',
    ),
    mcp: absent(
      'A dashboard for a person scanning many clients. An agent works one workspace at a time: list_workspaces names them, and list_posts / list_social_accounts with `workspace_id` read each, so a cross-workspace tool would be one more description in every session for a job the existing tools already do.',
      ALL_CLIENTS_DECISION,
    ),
    api: absent(
      'GET /api/v1/posts and /api/v1/accounts are per workspace and an integration can loop over GET /api/v1/workspaces; the aggregate is a screen, not data the API lacks.',
      ALL_CLIENTS_DECISION,
    ),
  },

  // Outbound webhooks (src/lib/webhooks/): one engine behind both surfaces.
  {
    id: 'manage_webhooks',
    group: 'workspaces',
    label: 'Register, change, test and remove webhook endpoints',
    web: ok(
      'GET /api/workspace/[workspaceId]/webhooks',
      'POST /api/workspace/[workspaceId]/webhooks',
      'PATCH /api/workspace/[workspaceId]/webhooks/[webhookId]',
      'DELETE /api/workspace/[workspaceId]/webhooks/[webhookId]',
      'POST /api/workspace/[workspaceId]/webhooks/[webhookId]/test',
      'POST /api/workspace/[workspaceId]/webhooks/[webhookId]/rotate-secret',
      'src/components/webhooks/webhooks-page.tsx',
    ),
    mcp: absent('An AI chat has no server to receive callbacks, and every MCP tool description loads into every session.', 'Webhooks plan, 2026-11-03: REST API and web app only'),
    api: okNote(
      'Nothing is sent about YouTube posts or channels, the same rule as the REST API (src/lib/webhooks/emit.ts); `routine.due` leaves YouTube channels out of `accountIds`.',
      'GET /api/v1/webhooks',
      'POST /api/v1/webhooks',
      'GET /api/v1/webhooks/[webhookId]',
      'PATCH /api/v1/webhooks/[webhookId]',
      'DELETE /api/v1/webhooks/[webhookId]',
      'POST /api/v1/webhooks/[webhookId]/test',
      'POST /api/v1/webhooks/[webhookId]/rotate-secret',
    ),
  },
  {
    id: 'webhook_delivery_log',
    group: 'workspaces',
    label: "Read a webhook endpoint's delivery attempts",
    web: ok('GET /api/workspace/[workspaceId]/webhooks/[webhookId]/deliveries', 'src/components/webhooks/webhook-detail.tsx'),
    mcp: absent('An AI chat has no server to receive callbacks, and every MCP tool description loads into every session.', 'Webhooks plan, 2026-11-03: REST API and web app only'),
    api: ok('GET /api/v1/webhooks/[webhookId]/deliveries'),
  },

  // Slack (src/lib/slack/): drafts, approvals, failures and reconnects posted
  // to a channel, acted on with buttons through the same engine as every
  // surface. Connecting is an OAuth install in a browser.
  {
    id: 'manage_slack',
    group: 'workspaces',
    label: "Connect, configure, test and remove the workspace's Slack",
    web: ok(
      'GET /api/workspace/[workspaceId]/slack',
      'PUT /api/workspace/[workspaceId]/slack',
      'PATCH /api/workspace/[workspaceId]/slack',
      'DELETE /api/workspace/[workspaceId]/slack',
      'POST /api/workspace/[workspaceId]/slack/install',
      'POST /api/workspace/[workspaceId]/slack/test',
      'src/components/slack/slack-page.tsx',
    ),
    mcp: absent(
      "Connecting Slack is an OAuth install in the user's browser, done once; every MCP tool description loads into every session.",
      'Slack plan, 2026-11-04: web app only',
    ),
    api: absent(
      'An integration that wants events already has webhooks (/api/v1/webhooks); Slack is a person-facing channel connected once in the app.',
      'Slack plan, 2026-11-04: web app only',
    ),
  },

  // ── Per-platform ────────────────────────────────────────────────────────
  {
    id: 'publish_linkedin',
    group: 'platforms',
    label: 'Publish to LinkedIn',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_x',
    group: 'platforms',
    label: 'Publish to X',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_tiktok',
    group: 'platforms',
    label: 'Publish to TikTok (a video, or a photo post of 1 to 35 images)',
    web: ok('POST /api/posts/create'),
    mcp: okNote(
      "Drafts with create_post; publish_post / schedule_post answer `tiktok_choices_needed` with the creator's live options, and send once the user's answers come back as `tiktok_settings` (or the owner already chose them in the composer).",
      'create_post',
      'publish_post',
      'schedule_post',
    ),
    api: okNote(
      "As on MCP: /publish or /schedule take the user's answers as `tiktokSettings` (keyed by post id on the campaign endpoints), and a `posts[]` entry that goes out takes them in its `options`. Without them the post is refused with `tiktok_choices_needed` and the `tiktokChoices` to ask.",
      'POST /api/v1/posts',
      'POST /api/v1/posts/[postId]/publish',
      'POST /api/v1/posts/[postId]/schedule',
    ),
  },
  {
    id: 'publish_instagram',
    group: 'platforms',
    label: 'Publish to Instagram',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_facebook',
    group: 'platforms',
    label: 'Publish to Facebook',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_threads',
    group: 'platforms',
    label: 'Publish to Threads',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_youtube',
    group: 'platforms',
    label: 'Publish to YouTube',
    web: okNote('The composer\'s Publish or Schedule click is the owner\'s consent for that version (source `composer`, src/lib/posts/youtube-send-gate.ts).', 'POST /api/posts/create'),
    mcp: okNote('schedule_post / publish_post answer `youtube_consent_needed` with `youtubeConsentNeeded` (one block for a batch) until the user\'s yes comes back as `youtube_consent`; a routine\'s YouTube post is held `pending_approval` for the owner (#265).', 'create_post', 'publish_post', 'schedule_post'),
    api: absent(YOUTUBE_API_REASON, YOUTUBE_API_DECISION),
  },
  {
    id: 'youtube_consent',
    group: 'platforms',
    label: 'Approve a YouTube upload (per-upload consent), and see when and how it was approved',
    web: okNote('Approve in Antwork: the summary of each upload and one Approve (`approveYouTubePosts`, source `app`); the post details show the consent. Linked from the AI\'s `approveUrl` and the owner\'s "videos ready to approve" email.', 'POST /api/posts/youtube-approval', 'src/components/posts/youtube-approval-page.tsx'),
    mcp: okNote('`youtube_consent` on schedule_post, publish_post and reply_to_comment: the user\'s yes in the conversation, recorded with source `chat` and the client (src/lib/platforms/youtube/consent.ts).', 'publish_post', 'schedule_post', 'reply_to_comment'),
    api: absent(YOUTUBE_API_REASON, YOUTUBE_API_DECISION),
  },
  {
    id: 'publish_pinterest',
    group: 'platforms',
    label: 'Publish to Pinterest',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_bluesky',
    group: 'platforms',
    label: 'Publish to Bluesky',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_discord',
    group: 'platforms',
    label: 'Publish to Discord',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_mastodon',
    group: 'platforms',
    label: 'Publish to Mastodon',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_telegram',
    group: 'platforms',
    label: 'Publish to a Telegram channel',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_google_business',
    group: 'platforms',
    label: 'Publish to a Google Business Profile location',
    web: ok('POST /api/posts/create'),
    mcp: ok('create_post'),
    api: ok('POST /api/v1/posts'),
  },
  {
    id: 'publish_slack',
    group: 'platforms',
    label: 'Publish to a Slack channel, as the person who connected it',
    // Launched 2026-11-04 (was gated to testers in `gatedPlatforms`).
    web: okNote('One account per Slack workspace, posting as the person who connected it; text up to 4,000 characters and up to 10 files as one message (src/lib/platforms/slack/publisher.ts); no metrics or comments in v1.', 'POST /api/posts/create'),
    mcp: okNote('As on the web; the channel is `slack_channel`.', 'create_post'),
    api: okNote('As on the web; the channel is `channel` in the Slack options.', 'POST /api/v1/posts'),
  },
  {
    id: 'slack_channel_per_post',
    group: 'platforms',
    label: 'Choose the Slack channel of each post',
    // The Pinterest-board model (src/lib/platforms/slack/channels.ts): the
    // post's own channel, else the account's default (its last published
    // post's), else refused at dispatch (`slack_channel_required`).
    web: okNote('The channel field in the composer\'s options, listed live (GET /api/socials/slack/channels).', 'src/components/workspace/compose/slack-channel-field.tsx'),
    mcp: okNote('`slack_channel` (an id or #name) on create_post / update_post, checked against `slackChannels` in get_post_context (`unknown_slack_channel`).', 'create_post', 'update_post', 'get_post_context'),
    api: okNote('`channel` in the Slack options, checked against `slackChannels` on GET /api/v1/accounts/{id} (`unknown_slack_channel`).', 'POST /api/v1/posts', 'PATCH /api/v1/posts/[postId]', 'GET /api/v1/accounts/[accountId]'),
  },
  {
    id: 'google_business_post_types',
    group: 'platforms',
    label: 'Google Business Profile events and offers',
    web: missing('Standard updates only (text, one photo and an optional button). EVENT and OFFER posts are not built yet.'),
    mcp: missing('Standard updates only, as on the web.'),
    api: missing('Standard updates only, as on the web.'),
  },
  {
    id: 'google_business_call_to_action',
    group: 'platforms',
    label: 'A call-to-action button on a Google Business Profile post (Learn more, Book, Order online, Buy, Sign up, Call now)',
    // Asked for over MCP 2026-11-09 (#2630). One rule for every surface:
    // src/lib/platforms/google-business/call-to-action.ts, refused at dispatch
    // when a button has no link (`call_to_action_url_required`).
    web: okNote('Button and link in the composer\'s options.', COMPOSE_ACTIONS),
    mcp: okNote('`platform_options.callToAction` / `callToActionUrl` on create_post / update_post.', 'create_post', 'update_post'),
    api: okNote(API_OPTIONS_NOTE, 'POST /api/v1/posts'),
  },
  {
    id: 'pinterest_board_pick',
    group: 'platforms',
    label: 'Pick the Pinterest board',
    web: ok('GET /api/socials/pinterest/boards', COMPOSE_ACTIONS),
    mcp: okNote('Boards come in get_post_context; `pinterest_board_id` on the draft.', 'get_post_context', 'create_post'),
    api: okNote(
      "`boards` on GET /api/v1/accounts/{id}; `boardId` in the Pinterest options, checked against them (`unknown_pinterest_board`).",
      'GET /api/v1/accounts/[accountId]',
      'POST /api/v1/posts',
    ),
  },
  {
    id: 'pinterest_board_create',
    group: 'platforms',
    label: 'Create a Pinterest board',
    web: ok('POST /api/socials/pinterest/boards/create', COMPOSE_ACTIONS),
    mcp: okNote('`platform_options.newBoardName`.', 'update_post'),
    api: okNote('`newBoardName` on an edit (refused on create, as on MCP); `pinterest_board_create_failed` when Pinterest refuses.', 'PATCH /api/v1/posts/[postId]'),
  },
  {
    id: 'linkedin_company_tags',
    group: 'platforms',
    label: 'Tag a LinkedIn company page',
    web: ok('GET /api/socials/linkedin/companies', 'src/components/workspace/compose/mention-autocomplete.tsx'),
    mcp: okNote('`user_tags: [{company}]`, at creation only: update_post cannot change tags.', 'create_post'),
    api: okNote('`posts[].userTags: [{company}]`, resolved to the Page URN by the same `resolveUserTags` as MCP.', 'POST /api/v1/posts'),
  },
  {
    id: 'instagram_tags',
    group: 'platforms',
    label: 'Tag people on Instagram media',
    web: okNote('Suggests handles tagged before and shows the profile Instagram finds (`GET /api/socials/instagram/tags`).', 'src/components/workspace/compose/instagram-tags-field.tsx'),
    mcp: okNote('`user_tags: [{username, platform: "instagram", type: "photo_tag", x, y, mediaIndex}]`, at creation only; on an Instagram account a `{username}` without `type` is a people tag too (stored as one, or refused as `invalid_instagram_tag`), and one already stored untyped publishes (`isInstagramPeopleTag`). Handles tagged before are `recentTags` in get_post_context; the result carries `tagChecks`.', 'create_post'),
    api: okNote('`posts[].userTags: [{type: "photo_tag", username, x, y}]`, checked as on MCP; the result carries `tagChecks`.', 'POST /api/v1/posts'),
  },
  {
    id: 'instagram_collaborators',
    group: 'platforms',
    label: 'Invite Instagram collaborators (a Collab post)',
    web: okNote(
      'A Collaborators field per Instagram account (`instagram-collaborators-field.tsx`), up to 3 usernames; on a story it says they are not saved. The post details page lists them. Sent as the container\'s `collaborators` on a feed image, a Reel or the carousel container (`instagram/collaborators.ts`, #3632). Meta documents it on graph.facebook.com only, so on Instagram Login it is sent too and a refusal over it is `COLLABORATORS_REFUSED_MESSAGE`.',
      'src/components/workspace/compose/instagram-collaborators-field.tsx',
      COMPOSE_SIDEBAR,
    ),
    mcp: okNote('`platform_options.collaborators`, a `postSettings` field (type `usernames`, `maxItems` 3) on create_post and update_post. More than 3, a name that is not a username, or a story is refused at draft, at schedule/publish (`instagramCollaboratorsProblem` in post-readiness) and in the publisher.', 'create_post', 'update_post'),
    api: okNote(`${API_OPTIONS_NOTE} \`options.instagram.collaborators\`; the same refusals as \`invalid_option\`.`, 'POST /api/v1/posts', 'PATCH /api/v1/posts/[postId]'),
  },
  {
    id: 'instagram_ai_label',
    group: 'platforms',
    label: "Label an Instagram post as AI-generated (Instagram's AI info label)",
    web: okNote(
      'An "AI-generated" toggle per Instagram account in the composer, off by default; the post details page says when it is on. Sent as the container\'s `is_ai_generated=true` on a feed image, a Reel, a story or the carousel container (never its children); off, the parameter is left out (`instagram/ai-label.ts`).',
      'src/components/workspace/compose/compose-actions.tsx',
      COMPOSE_SIDEBAR,
    ),
    mcp: okNote('`platform_options.aiGenerated`, a `postSettings` bool (default false) on create_post and update_post.', 'create_post', 'update_post'),
    api: okNote(`${API_OPTIONS_NOTE} \`options.instagram.aiGenerated\`.`, 'POST /api/v1/posts', 'PATCH /api/v1/posts/[postId]'),
  },
  {
    id: 'tiktok_settings',
    group: 'platforms',
    label: 'TikTok post settings (privacy level, interactions, disclosure; a photo post has comments only)',
    web: okNote(
      'The panel offers "Use my last settings" when the account has answers that still apply (`lastSettings` from creator-info); a press fills them, nothing is preselected. One-tap reuse, decided by Iker 2026-10-30. The Drafts tab\'s "Schedule into free slots" asks once for a batch (#3053): when the selection holds TikTok drafts without settings, the bar opens the same panel (`TiktokOptionsFields`, one per TikTok account, nothing preselected) and sends the answers as `tiktokSettings` keyed by account id to POST /api/workspace/[workspaceId]/backlog/schedule, which gives each such draft its own account\'s answer, still checked against live creator info and refused alone when it does not fit; a draft with settings chosen in the composer keeps them, and one account\'s answer never covers another.',
      'src/components/workspace/compose/use-tiktok-creator-info.ts',
      COMPOSE_SIDEBAR,
    ),
    mcp: okNote(
      "Chosen by the user for each post, in the chat: publish_post / schedule_post return `tiktok_choices_needed` (creator nickname, privacy options with no default, interactions off with creator-disabled ones marked, disclosure, max duration, the declaration with TikTok's links), and the model sends the user's answers as `tiktok_settings` with `userConsented: true`. Checked against live creator info by src/lib/platforms/tiktok/post-settings.ts and stored on that post. The account's last answers (`tiktokLastSettings`) come back as `lastUsed`: one yes to 'your usual settings?' sends `tiktok_settings: {useLast: true, userConsented: true}`, never applied without it (one-tap reuse, decided by Iker 2026-10-30). Not at draft time (create_post / update_post refuse with `tiktok_settings_need_the_creator`), but a TikTok draft's `settingsRequired` (create_post, and get_post until it is sent) carries the same `tiktokChoices` so the user is asked before the send (2026-11-09; creator info cached 5 min per account). A batch (`post_ids`, `campaign_id`, `schedules`) asks once: two or more posts needing choices answer one `tiktokChoicesNeeded` (every post, one choices block per account), and one flat `tiktok_settings` the user gave for those posts covers every TikTok post of one account in the call, each still checked against live creator info and refused alone when it does not fit; never across two accounts (#3047).",
      'publish_post',
      'schedule_post',
    ),
    api: okNote(
      "The same per-post choice: `tiktokSettings` on /publish and /schedule (keyed by post id on the campaign endpoints and on the `postIds` / `schedules` batches of `POST /api/v1/posts/publish` and `/schedule`, or one answer for their TikTok posts when they are on one account, #3047, #3096), or a non-draft `posts[]` entry's `options`. Without them, `tiktok_choices_needed` carries `tiktokChoices` (with `lastUsed` when the account has answers that still apply) for the caller's own UI; `{useLast: true, userConsented: true}` applies those after the user's yes. Never shared across accounts (`options.tiktok` on the `accounts` form stays refused). Decided by Iker, 2026-10-23; one-tap reuse 2026-10-30.",
      'POST /api/v1/posts/[postId]/publish',
      'POST /api/v1/posts/[postId]/schedule',
      'POST /api/v1/campaigns/[campaignId]/publish',
      'POST /api/v1/campaigns/[campaignId]/schedule',
      'POST /api/v1/posts/publish',
      'POST /api/v1/posts/schedule',
      'POST /api/v1/posts',
    ),
  },
  {
    id: 'tiktok_send_to_app',
    group: 'platforms',
    label: 'Send a TikTok post to the TikTok app to finish there (add a sound)',
    web: okNote(
      'The TikTok panel\'s "Finish in the TikTok app" toggle (`sendToApp` on the post\'s TikTok settings); with it on, none of the Direct Post choices is asked. The post then reads "Waiting in TikTok" in Posts (Needs you), the calendar and the post page, never Published (#3573).',
      'src/components/workspace/compose/tiktok-options-fields.tsx',
    ),
    mcp: okNote(
      'publish_post / schedule_post with `tiktok_settings: {"sendToApp": true}` (one flat answer covers every TikTok post in the call). The answer is `sent_to_app` with what the user does next, counted in `sentToAppCount`, never `publishedCount`; get_post / list_posts read `waiting_in_app` with a `nextStep`. The sound answer of find_other_options points to it.',
      'publish_post',
      'schedule_post',
    ),
    api: okNote(
      '`tiktokSettings: {sendToApp: true}` (the `TikTokSendToApp` shape) on the send endpoints, or a `posts[]` entry\'s `options`; the post reads `status: "waiting_in_app"`.',
      'POST /api/v1/posts/[postId]/publish',
      'POST /api/v1/posts/[postId]/schedule',
    ),
  },
  {
    id: 'youtube_settings',
    group: 'platforms',
    label: 'YouTube settings (privacy, title, category, spoken language, made for kids, custom thumbnail)',
    web: ok(COMPOSE_SIDEBAR),
    mcp: ok('create_post', 'update_post'),
    api: absent(YOUTUBE_API_REASON, YOUTUBE_API_DECISION),
  },
  {
    id: 'youtube_video_tags',
    group: 'platforms',
    label: 'YouTube video tags apart from the visible hashtags',
    web: okNote('Tags field in the YouTube options (`YouTubeTagsField`): comma-separated, showing what is left of the 500 characters with the server\'s own count (`youtube/tags.ts`); the validation bar holds the post past it. Empty, the hashtags are the tags (2026-11-09).', COMPOSE_SIDEBAR),
    mcp: okNote('`platform_options.tags` on create_post / update_post: a list (or one comma-separated string), at most 500 characters as YouTube counts them; used for `snippet.tags` instead of the hashtags (`youtubeVideoTags`). A `hashtags` string with a comma splits on commas, so a multi-word tag stays whole (2026-11-09).', 'create_post', 'update_post'),
    api: okNote(API_OPTIONS_NOTE, 'POST /api/v1/posts'),
  },
  {
    id: 'meta_publish_type',
    group: 'platforms',
    label: 'Instagram / Facebook story vs feed, Facebook Reels, Instagram post-to-grid and Reel cover',
    web: okNote('Facebook gets a third type, Reel (`publishType: "reel"`, #3217): one 3-90s video through the Reels API (`facebook/reel.ts`), the text as its caption, `coverUrl` its cover (best-effort: `/{video-id}/thumbnails` may be refused, the reel still publishes). An Instagram reel stays `timeline` with a video.', COMPOSE_SIDEBAR),
    mcp: okNote('A story with several `media_urls` drafts one story post per file, in order, sharing a `campaignId`, proposed times a minute apart, `storySets[].schedules` for one schedule_post(schedules=…) (`_draft_story_frames`, 2026-11-09). The web composer and the API make one story per post; no change there: a set is N posts on every surface.', 'create_post', 'update_post'),
    api: okNote(`${API_OPTIONS_NOTE} A story set is N posts here too, scheduled in one request with \`POST /api/v1/posts/schedule\` \`schedules\` (#3096).`, 'POST /api/v1/posts', 'POST /api/v1/posts/schedule'),
  },
  {
    id: 'pinterest_pin_settings',
    group: 'platforms',
    label: 'Pinterest pin title and destination link',
    web: ok(COMPOSE_SIDEBAR),
    mcp: ok('create_post', 'update_post'),
    api: okNote(API_OPTIONS_NOTE, 'POST /api/v1/posts'),
  },

  {
    id: 'platform_rules',
    group: 'platforms',
    label: "Each platform's rules: character limit, media types and sizes, daily caps, post settings",
    web: okNote('Enforced live in the composer; published on /docs/platforms.', 'src/components/workspace/compose/validation-bar.tsx'),
    mcp: okNote('Per account in get_post_context (`dailyPostCap`, media rules), and in the server instructions.', 'get_post_context'),
    api: okNote('Static, from platform-rules.json; any valid key.', 'GET /api/v1/platforms'),
  },

  // ── Limits ──────────────────────────────────────────────────────────────
  {
    id: 'post_quota',
    group: 'limits',
    label: 'See plan and post-quota position (used / remaining this cycle)',
    web: okNote(
      'Same `getPostQuotaSnapshot`, under the account list on Connections: "No monthly post limit" while `limit` is null (every plan today), "X of Y posts this month" when a plan has one.',
      'GET /api/workspace/[workspaceId]/limits',
      'src/components/workspace/socials-tab.tsx',
    ),
    mcp: okNote('`account.plan`, `account.quota` and `account.billing` (`billingContext`: the Plan & billing settings link of the default workspace, founding offer, end of unlimited posts, renewal, scheduled change). `trialNotice` in the trial\'s last 2 days and the week after, also in get_post_context for the billing owner (`trial-notice.ts`).', 'list_workspaces'),
    api: okNote('Same `getPostQuotaSnapshot` / `getWorkspaceQuota`, and `billing` from the same `billingContext` (API keys belong to the owner, not a workspace, so its link is `/billing`, which redirects), and `trialNotice` from the same `trialNotice`.', 'GET /api/v1/usage'),
  },
  {
    id: 'invoices',
    group: 'limits',
    label: "List and download the account's invoices",
    web: okNote(
      'Settings · Invoices (`?section=invoices`): the Stripe invoices of the user\'s own `stripeCustomerId`, subscription and one-off (X credits), newest first, paged, with Stripe\'s PDF and hosted page. The TicketBAI invoice and refund correctives (`billing/invoicing`) are not shown to customers: their links and `GET /api/billing/invoices/[chargeId]/pdf` exist only where `TICKETBAI_CUSTOMER_DOCUMENTS=on` (dev). Shown to anyone with a Stripe customer, after cancelling too (#3321).',
      'GET /api/billing/invoices',
      'src/components/billing/invoices-section.tsx',
    ),
    mcp: missing('No invoice listing; billing stays in the web app.'),
    api: missing('No invoice listing on /api/v1; billing stays in the web app.'),
  },
  {
    id: 'past_due_notice',
    group: 'limits',
    label: 'Hear that a renewal payment failed, and fix the card',
    web: okNote(
      'The past-due banner while the plan is in its grace, with the plan, the date it ends and a button to the unpaid invoice or the card form. The failed-payment email (`payment_failed_notice`) carries `billing_update_url`, the signed no-sign-in link (`billing/card-update-token.ts`, GET /api/billing/update-card); a reminder about day 3 and a last call the day before the grace ends (`payment_failed_reminder`, `billing/past-due-reminders.ts`) carry the same link while the invoice is still open. Past the grace, unpaid, `past_due_accounts_paused` says the accounts are paused; a payment after that, `payment_recovered` with `after_pause`, says they are back; a plan Stripe cancels after its last retry, `subscription_ended_unpaid`, says it ended. MCP `billingNotice` says the same (`accounts_paused`, `payment_recovered`, `plan_ended`).',
      'src/components/billing/past-due-banner.tsx',
    ),
    mcp: okNote('`billingNotice` on every workspace-scoped result while the workspace owner\'s plan is past due and in its grace: the plan, `accessEndsOn` on the owner\'s clock, and for the owner `updateCardUrl`, the same signed link as the email (`agent-service/app/mcp/billing_notice.py`, #296).', 'list_workspaces'),
    api: missing('No billing notice on /api/v1; the failed-payment email carries the same link.'),
  },
  {
    id: 'appsumo_redeem',
    group: 'limits',
    label: 'Redeem an AppSumo code for the lifetime plan (codes stack: Pro, Business, Scale, Agency)',
    web: okNote(
      'The /appsumo page, signed in: one code raises the lifetime plan one tier, up to four (`redeemAppsumoCode`). Behind `APPSUMO_REDEMPTION` (on in dev). Refunded codes are taken back by an admin (`scripts/appsumo.mjs refunds`).',
      'POST /api/appsumo/redeem',
      'src/components/appsumo/appsumo-redeem.tsx',
    ),
    mcp: absent(
      'A buyer redeems where AppSumo sends them, the web page, signed in to the account the plan goes on; the connector drafts and sends posts.',
      '#2878',
    ),
    api: absent('Redeeming is a one-time step for a buyer, not something an integration does.', '#2878'),
  },
  {
    id: 'review_bonus',
    group: 'limits',
    label: 'Get extra trial days, once, for an honest review (the in-app testimonial or a configured review site)',
    web: okNote(
      'A card under the trial banner from the trial\'s third day once a post is published (`ReviewBonusCard`); the in-app testimonial grants it on submission (POST /api/testimonials), a site from `REVIEW_BONUS_SITES` on "I left my review". The days never depend on the rating or the words (`billing/review-bonus.ts`).',
      'POST /api/billing/review-bonus',
      'src/components/billing/review-bonus-card.tsx',
    ),
    mcp: okNote(
      'Offered, not claimed: in the trial\'s last 2 days `trialNotice.offers.reviewBonus` (list_workspaces, get_post_context) carries the days and the testimonial link (`?placement=mcp`), with `offers.advice` to relay once (`trial-offers-notice.ts`). The person writes the review in the app; no tool writes or submits one, since an assistant writing it would make the reward an incentive for generated reviews (#3775).',
      'list_workspaces',
      'get_post_context',
    ),
    api: okNote(
      'Offered, not claimed: `trialNotice.offers.reviewBonus` from the same `trialOffersFor` (`?placement=api`); the grant stays in the app.',
      'GET /api/v1/usage',
    ),
  },
  {
    id: 'trial_first_month_offer',
    group: 'limits',
    label: "The trial-end offers, the first month off a monthly plan or the first year off a yearly one, from 2 days before the trial ends to 48 hours after, once per account",
    web: okNote(
      'The trial banner and the "you are on Free" banner name the first month off with its deadline and link straight to the monthly Checkout, with the yearly plan beside it at its first-year offer (`trialEndYearlyOffer`, switched off or changed at runtime by `TRIAL_END_YEARLY_OFFER`); Plan & billing shows both. Checkout applies a coupon only inside the window, the monthly one on a monthly Pro or Business plan and the yearly one on any yearly plan, for an account that never redeemed either (`billing/trial-end-offer.ts`).',
      'GET /api/billing/trial-status',
      'src/components/billing/trial-ending-banner.tsx',
    ),
    mcp: okNote(
      'Inside the window `trialNotice.offers.firstMonthOff` and `firstYearOff` (list_workspaces, get_post_context) carry the percentage, the discounted and list price, the deadline and a checkout link for that period (`?placement=mcp`), with `offers.advice` to relay once (`trial-offers-notice.ts`). The same Checkout applies the coupon by itself.',
      'list_workspaces',
      'get_post_context',
    ),
    api: okNote(
      '`trialNotice.offers.firstMonthOff` and `firstYearOff` from the same `trialOffersFor` (`?placement=api`).',
      'GET /api/v1/usage',
    ),
  },
  {
    id: 'holiday_sale',
    group: 'limits',
    label: 'The holiday sale: 50% off the first year of any yearly plan until 31 December, for anyone not paying',
    web: okNote(
      'A slim bar above the header of every public page and the app shows Pro\'s yearly price struck through next to its first year, the last day and the countdown, linking to the pricing page, which opens on yearly with the first-year prices struck through under falling snow; Plan & billing names it beside any trial-end first month off. Checkout applies the coupon by itself on a yearly plan (`billing/holiday-offer.ts`, `holidayOffer` in plans.json, `HOLIDAY_OFFER` to switch it off or move its end).',
      'src/components/promo/holiday.tsx',
      'src/lib/billing/holiday-offer.ts',
    ),
    mcp: okNote(
      '`account.billing.holidayOffer` and `activeOffer` (kind `holiday`, Pro priced with a yearly checkout link) from `billingContext` (list_workspaces), and the same line on a plan-limit refusal (`refusal-offer.ts`).',
      'list_workspaces',
    ),
    api: okNote('`billing.holidayOffer` and `billing.activeOffer` from the same `billingContext`.', 'GET /api/v1/usage'),
  },
  {
    id: 'partner_earnings',
    group: 'limits',
    label: "See a partner's link, code, clicks, sign-ups, paying customers and earnings",
    web: okNote(
      'The partner page (`/partner`), for an account an admin made a partner: counts only, earnings per currency as earned, pending (60-day hold), payable and paid; linked from the referral card on Plan & billing.',
      'GET /api/user/partner',
      'src/components/partners/partner-dashboard.tsx',
    ),
    mcp: absent(
      'A partner reads their figures in the web app; the connector drafts and sends posts, and payouts are recorded by an admin, never by a client.',
      '#3401',
    ),
    api: absent(
      'The partner program has no developer surface: no self-serve partners and no payouts through the app.',
      '#3401',
    ),
  },
  {
    id: 'x_usage',
    group: 'limits',
    label: "See the owner's X fair-use position, link posts and link credits this billing cycle",
    web: okNote(
      'The composer refuses an X post past the fair-use ceiling or a link post with no included post or credit left (`publishVerdict` X part, the rules `assertPostingAllowed` enforces); the credit balance and the buy button are on Billing.',
      'src/lib/posts/publish-verdict.ts',
      'src/components/workspace/compose/validation-bar.tsx',
    ),
    mcp: okNote('`xUsage` in get_post_context when an X account is in play, from `xUsageForOwner`; its `warning` from 80% of the ceiling also rides on schedule_post / publish_post (#2725).', 'get_post_context'),
    api: okNote('`x` from the same `xUsageForOwner`.', 'GET /api/v1/usage'),
  },
  {
    id: 'daily_caps',
    group: 'limits',
    label: "See an account's daily post cap and what is left today",
    web: okNote(
      '`dailyCapOutlook`: `dailyCapPosition` plus the posts scheduled in the next 24 hours, which the commit check also counts. A column on the Connections list; in the composer\'s validation strip, a notice when an account is close to or at its cap, from the composer\'s live send verdict (POST /api/posts/check and the draft save: `publishVerdict`, same `dailyCapOutlook`).',
      'GET /api/workspace/[workspaceId]/limits',
      'src/components/socials/connected-accounts-list.tsx',
      'src/lib/posts/publish-verdict.ts',
      'src/components/workspace/compose/validation-bar.tsx',
    ),
    mcp: okNote(
      '`dailyPostCap` per account, from `dailyCapForTier`: scheduled posts count, as on the web and the API. Beside it `postsLeftToday` and `nextFreeAt` (`postingCapacity`: the cap and the minimum gaps, read only when there is a gap rule or no room), so an agent posting on its own stops counting recent posts itself (2026-11); both hold the owner\'s own lower `maxPostsPerDay`, named by `limitSource: "owner"` (also on `dailyPostCap`). A draft created or edited with a proposed time also answers `proposedTimeConflict` (`proposedTimeConflict` in `daily-cap.ts`, the commit check run without committing) when schedule_post would be refused there, with `nextFreeAt`, so an agent proposing a month of times does not learn about a full day one refusal at a time.',
      'get_post_context',
      'create_post',
      'update_post',
    ),
    api: okNote('`dailyPostCap` (`limit`, `limitSource`, `publishedLast24h`, `scheduledNext24h`, `remaining`) from `dailyCapForTier`, the reading every surface reports; `remaining` is MCP\'s `postsLeftToday`, and beside it `nextFreeAt` from the same `postingCapacity` and read-cost rule (also on PATCH\'s answer). Not on GET /api/v1/accounts, as MCP has it on get_post_context only, not list_social_accounts: per account it is two counts and a capacity read. A draft\'s time is checked when it is scheduled, not when it is saved.', 'GET /api/v1/accounts/[accountId]'),
  },
  {
    id: 'account_posting_rules',
    group: 'limits',
    label: "Set an account's own posting limits and weekly slots",
    web: okNote(
      'Connections, an account\'s menu, "Posting schedule": `maxPostsPerDay`, `minGapMinutes`, weekly `slots`, `timezone` (`posting` on the account), through `updateAccountPosting`. Enforced by the same commit check as the platform caps (`account_limit_reached`, 2026-10-30).',
      'PATCH /api/socials/[accountId]/posting',
      'src/components/socials/posting-schedule-dialog.tsx',
      'src/lib/posts/posting-settings-store.ts',
    ),
    mcp: okNote('`update_workspace(account_posting={account_id: {...}})`, the same `updateAccountPosting` (internal account-posting route); `{account_id: null}` removes all of that account\'s rules (#3144). Read back as `posting` and `dailyPostCap.accountLimit` in `get_post_context` and `list_social_accounts`. On `update_workspace` rather than a new tool: every tool description loads into every session. Found from the `schedule_post` description and the `cadenceHint` on `daily_cap_reached` / `schedule_queue_full` / `posting_too_close` refusals (a cadence asked for in plain words).', 'update_workspace'),
    api: okNote('`{posting}`, the same `updateAccountPosting`; GET answers `posting` too.', 'PATCH /api/v1/accounts/[accountId]'),
  },
  {
    id: 'schedule_next_slot',
    group: 'limits',
    label: "Schedule a post into the account's next free posting slot",
    web: okNote(
      'The composer\'s "Next posting slot" (one account selected) fills the picker from `resolveNextSlot`; Schedule then commits as for any time. An account with no slots falls back as on MCP and the API (workspace preferred times, else the soonest allowed time), and a localized toast names the time it picked and where slots are set (#3272; the server `message` is for AI clients and is not shown).',
      'GET /api/socials/[accountId]/next-slot',
      'src/components/workspace/compose/compose-actions.tsx',
      'src/lib/posts/next-slot.ts',
    ),
    mcp: okNote('`schedule_post(scheduled_for="next_slot")`: the schedule route resolves it with `resolveNextSlot`; a batch takes consecutive free slots one post at a time. The answer names the slot. `get_post_context` answers the account\'s `queue` (`queueStatus`: slots, taken, how many more fit over 7 days), so one batch fills it (2026-11-02). An account with no slots falls back to the workspace\'s preferred times, else the soonest time its limits allow, named in `slotFallback` (2026-11-09).', 'schedule_post', 'get_post_context'),
    api: okNote('`scheduledFor: "next_slot"` on one post; the answer carries `slot` (with `slot.fallback` when the account has no slots and the workspace preferred times or the soonest allowed time answered, as on MCP). A campaign schedule takes an explicit time.', 'POST /api/v1/posts/[postId]/schedule'),
  },
  {
    id: 'similar_recent_posts',
    group: 'limits',
    label: 'Be told a new post reads like a recent one on the account',
    web: okNote(
      'After a create, a warning toast when `similarRecent` is set (`findSimilarRecent`, token-set Jaccard ≥ 0.6, last 30 days, Antwork posts only).',
      'POST /api/posts/create',
      'src/lib/posts/similar-posts.ts',
    ),
    mcp: okNote('`similarRecent` on create_post results and `posts` rows and on update_post after a text change. Informational; the exact `duplicate_post` refusal at publish is unchanged.', 'create_post'),
    api: okNote('`similarRecent` on each `post_result`.', 'POST /api/v1/posts'),
  },
  {
    id: 'duplicate_draft_guard',
    group: 'limits',
    label: 'Re-creating an identical unsent post answers the existing one',
    web: absent(
      'A person in the composer who saves the same post twice means to: making a copy on purpose is not refused. The toast from `similarRecent` still says it repeats a recent post.',
      'MCP create-then-delete duplicates: the guard is the drafts route\'s `refuseDuplicates`, MCP only',
    ),
    mcp: okNote('create_post (one post, `variants`, `posts` entries): text equal after trim, whitespace collapse and case fold, with the same media, to a draft, scheduled or pending post of that account from the last 30 days is not written; the result is that post (`duplicateOf`, `created: false`, editUrl, `nextStep`). `allow_duplicate=true` writes it anyway. `refuseDuplicates` in `createPosts` reuses the `similarRecent` read (`loadRecentPosts`, once per account, before the write).', 'create_post'),
    api: absent(
      'An integration\'s retry is answered by its `Idempotency-Key`; two identical bodies without one are two posts the caller asked for.',
      'MCP create-then-delete duplicates: `refuseDuplicates` is passed only by the internal drafts route',
    ),
  },
]
