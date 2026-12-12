/**
 * Data for the `/automate` cluster.
 *
 * These pages exist because the two dimensions we already publish never meet:
 * `/docs/mcp/<client>` covers "how do I connect Claude" and `/socials/<platform>`
 * covers "Antwork posts to LinkedIn", but nothing answers the query people
 * actually type — "post to LinkedIn from OpenClaw".
 *
 * That premise was right. The execution was not: publishing the full 8x8 cross
 * product put a page on every pair, splitting the variants of "connect claude to
 * linkedin" across them. The demand is real
 * and commercial (`claude linkedin connector` is 170/mo and was 10/mo a year
 * ago), so nothing was wrong with the intent. What was wrong was splitting one
 * query cluster across dozens of near-identical pages, none of them strong enough to
 * win any of it.
 *
 * So there are now two lists, and the difference between them is the point:
 *
 * - `AUTOMATION_MATRIX` — which client can drive which platform. A product
 *   fact. The hub grids, the `/socials/<platform>` agent blocks and the
 *   sitemap's hub list all derive from it, and it stays at the full 8x8.
 * - `AUTOMATION_LEAF_PAGES` — which of those pairs gets a URL of its own.
 *   Fourteen, all Claude, Claude Code or ChatGPT, every one chosen on measured demand.
 *
 * Two rules keep what remains from turning into a thin-content farm:
 *
 * 1. **Every number is derived, never typed.** Limits and media specs come from
 *    `platform-rules.json` through the same accessors the publishers use, so a
 *    page cannot drift from what the server enforces. A hardcoded table is how
 *    TikTok's limit was published as 4000 for months when the real cap is 2200.
 * 2. **Every page carries at least one fact that is true of that platform and
 *    no other** — see `PLATFORM_ANGLE`. If a platform has nothing specific to
 *    say, it does not get a page.
 *
 * Expanding: a new client needs a locale-complete `CLIENT_ANGLE` entry and its
 * rows in `AUTOMATION_MATRIX`; the hub and the sitemap follow automatically. A
 * new *leaf* needs evidence — a keyword with volume that names the pair — and
 * an entry in `AUTOMATION_LEAF_PAGES`. Do not add one because the grid looks
 * asymmetric without it. That is the reasoning that produced the 128.
 */

import { getPlatformSpecs, type MediaSpec, type MediaType } from '@/lib/platforms/common/media-specs'
import type { WalkthroughChapter, WalkthroughVideo } from '@/components/video/walkthrough-video'
import {
  PLATFORM_TEXT_LIMITS,
  CAPTION_LIMITS,
  DERIVED_TITLE_LIMITS,
  type Platform,
} from '@/lib/platforms/common/text-validations'
import rules from '@/lib/platforms/common/platform-rules.json'
import {
  ANTWORK_MCP_NAME,
  ANTWORK_MCP_URL,
  CLAUDE_WALKTHROUGH,
  MCP_CLIENTS,
  type McpClientId,
  type SourceKind,
} from '@/lib/mcp-install'
import { getPlatformConfig } from '@/components/socials/platform-data'
import { hasSocialsPage, socialsPath } from '@/components/socials/socials-content'
import { getPlatformLogo } from '@/lib/platform-utils'
import { PAID_PLAN_NAMES, PAID_PLANS, PLANS } from '@/lib/billing/entitlements'
import { THREAD_MAX_EXTRA_PARTS } from '@/lib/platforms/common/thread-chain'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'
import { MAX_VIDEO_PDF_UPLOAD_BYTES, formatUploadCap } from '@/lib/media/upload-limits'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import { PERPLEXITY_PLUGIN_DOWNLOAD_PATH, PERPLEXITY_PLUGIN_GITHUB_URL } from '@/lib/perplexity-plugin'
import { DAILY_POST_CAPS, QUEUED_POST_CAPS } from '@/lib/posts/daily-cap-limits'

export type AutomationLocale = 'en' | 'es'

/**
 * The URL segment for a client, where it differs from its id.
 *
 * `claude-desktop` is the id everywhere else (install flows, analytics, the
 * MCP client list), but the connector it describes is the same one in
 * claude.ai, the desktop app and the mobile apps, and people ask how to get
 * "Claude" to post. The URL says what they ask; the id stays put so nothing
 * outside this cluster moves. Claude Code is a different product with its own
 * setup and keeps `/automate/claude-code`.
 *
 * Renamed 2026-10-09. `next.config.mjs` 301s every `/automate/claude-desktop`
 * URL onto its `/automate/claude` successor, and `next-sitemap.config.js`
 * reads this literal, so keep it a flat `'id': 'slug'` map.
 *
 * `gemini-app` is the Gemini chat app at gemini.google.com, served at
 * `/automate/gemini` (what people call it) from the start, so it has no old
 * URL to redirect. `gemini-cli` keeps its own id and URL.
 */
export const AUTOMATION_URL_SLUGS: Readonly<Record<string, string>> = {
  'claude-desktop': 'claude',
  'gemini-app': 'gemini',
}

/** The URL segment for a client id. */
export function automationSlug(client: string): string {
  return AUTOMATION_URL_SLUGS[client] ?? client
}

/**
 * The client id a URL segment names, or null when it names none.
 *
 * An id that has a slug of its own is not routable under the id, so
 * `/automate/claude-desktop` resolves to nothing here and is left to the
 * redirect rather than rendering a duplicate of `/automate/claude`.
 */
export function clientFromSlug(slug: string): string | null {
  const renamed = Object.entries(AUTOMATION_URL_SLUGS).find(([, s]) => s === slug)
  if (renamed) return renamed[0]
  return AUTOMATION_URL_SLUGS[slug] ? null : slug
}

/**
 * Which client can drive which platform. The full cross product, and true:
 * every one of these clients really can post to every one of these thirteen
 * platforms through the MCP server, because the platforms are Antwork's side of
 * it. Hermes Agent and Grok (both added 2026-10-21) have a hub and no leaf pages.
 *
 * Discord, Mastodon and Telegram joined on 2026-10-26, when they got
 * `/socials` pages: their publishers shipped in October (src/lib/platforms/*),
 * every client reaches them through the same `create_post` / `publish_post`
 * tools, and n8n and Make through the same MCP server and REST API. Connecting
 * them is the web app's job, as for every platform. Google Business Profile joined when its
 * gate came off. Windsurf stays out because it has no hub of its own, and a row here is
 * what creates one. Antigravity CLI
 * and the Gemini app joined on 2026-10-26: Antigravity moved out of the Gemini
 * CLI page into its own hub, and the Gemini app got one from Google's docs.
 *
 * This is a support matrix, NOT a page list — see `AUTOMATION_LEAF_PAGES` for
 * the pages. It feeds the hub platform grid, the agent block on
 * `/socials/<platform>`, and the sitemap's set of client hubs.
 *
 * The older comment here predicted its own outcome and is worth keeping in
 * substance: the platform half is identical across the eight clients that share
 * a platform, so eight pages repeated the same four LinkedIn facts. That
 * duplication is why the leaves are gone. The matrix survives because the
 * relation it describes was never the problem.
 */
export const AUTOMATION_MATRIX: ReadonlyArray<{ client: McpClientId; platform: Platform }> = [
  { client: 'claude-desktop', platform: 'linkedin' },
  { client: 'claude-desktop', platform: 'x' },
  { client: 'claude-desktop', platform: 'instagram' },
  { client: 'claude-desktop', platform: 'threads' },
  { client: 'claude-desktop', platform: 'tiktok' },
  { client: 'claude-desktop', platform: 'youtube' },
  { client: 'claude-desktop', platform: 'facebook' },
  { client: 'claude-desktop', platform: 'pinterest' },
  { client: 'claude-desktop', platform: 'bluesky' },
  { client: 'claude-desktop', platform: 'discord' },
  { client: 'claude-desktop', platform: 'mastodon' },
  { client: 'claude-desktop', platform: 'telegram' },
  { client: 'claude-desktop', platform: 'google_business' },
  { client: 'claude-desktop', platform: 'slack' },
  { client: 'chatgpt', platform: 'linkedin' },
  { client: 'chatgpt', platform: 'x' },
  { client: 'chatgpt', platform: 'instagram' },
  { client: 'chatgpt', platform: 'threads' },
  { client: 'chatgpt', platform: 'tiktok' },
  { client: 'chatgpt', platform: 'youtube' },
  { client: 'chatgpt', platform: 'facebook' },
  { client: 'chatgpt', platform: 'pinterest' },
  { client: 'chatgpt', platform: 'bluesky' },
  { client: 'chatgpt', platform: 'discord' },
  { client: 'chatgpt', platform: 'mastodon' },
  { client: 'chatgpt', platform: 'telegram' },
  { client: 'chatgpt', platform: 'google_business' },
  { client: 'chatgpt', platform: 'slack' },
  { client: 'claude-code', platform: 'linkedin' },
  { client: 'claude-code', platform: 'x' },
  { client: 'claude-code', platform: 'instagram' },
  { client: 'claude-code', platform: 'threads' },
  { client: 'claude-code', platform: 'tiktok' },
  { client: 'claude-code', platform: 'youtube' },
  { client: 'claude-code', platform: 'facebook' },
  { client: 'claude-code', platform: 'pinterest' },
  { client: 'claude-code', platform: 'bluesky' },
  { client: 'claude-code', platform: 'discord' },
  { client: 'claude-code', platform: 'mastodon' },
  { client: 'claude-code', platform: 'telegram' },
  { client: 'claude-code', platform: 'google_business' },
  { client: 'claude-code', platform: 'slack' },
  { client: 'openclaw', platform: 'linkedin' },
  { client: 'openclaw', platform: 'x' },
  { client: 'openclaw', platform: 'instagram' },
  { client: 'openclaw', platform: 'threads' },
  { client: 'openclaw', platform: 'tiktok' },
  { client: 'openclaw', platform: 'youtube' },
  { client: 'openclaw', platform: 'facebook' },
  { client: 'openclaw', platform: 'pinterest' },
  { client: 'openclaw', platform: 'bluesky' },
  { client: 'openclaw', platform: 'discord' },
  { client: 'openclaw', platform: 'mastodon' },
  { client: 'openclaw', platform: 'telegram' },
  { client: 'openclaw', platform: 'google_business' },
  { client: 'openclaw', platform: 'slack' },
  { client: 'cursor', platform: 'linkedin' },
  { client: 'cursor', platform: 'x' },
  { client: 'cursor', platform: 'instagram' },
  { client: 'cursor', platform: 'threads' },
  { client: 'cursor', platform: 'tiktok' },
  { client: 'cursor', platform: 'youtube' },
  { client: 'cursor', platform: 'facebook' },
  { client: 'cursor', platform: 'pinterest' },
  { client: 'cursor', platform: 'bluesky' },
  { client: 'cursor', platform: 'discord' },
  { client: 'cursor', platform: 'mastodon' },
  { client: 'cursor', platform: 'telegram' },
  { client: 'cursor', platform: 'google_business' },
  { client: 'cursor', platform: 'slack' },
  { client: 'vscode', platform: 'linkedin' },
  { client: 'vscode', platform: 'x' },
  { client: 'vscode', platform: 'instagram' },
  { client: 'vscode', platform: 'threads' },
  { client: 'vscode', platform: 'tiktok' },
  { client: 'vscode', platform: 'youtube' },
  { client: 'vscode', platform: 'facebook' },
  { client: 'vscode', platform: 'pinterest' },
  { client: 'vscode', platform: 'bluesky' },
  { client: 'vscode', platform: 'discord' },
  { client: 'vscode', platform: 'mastodon' },
  { client: 'vscode', platform: 'telegram' },
  { client: 'vscode', platform: 'google_business' },
  { client: 'vscode', platform: 'slack' },
  { client: 'codex', platform: 'linkedin' },
  { client: 'codex', platform: 'x' },
  { client: 'codex', platform: 'instagram' },
  { client: 'codex', platform: 'threads' },
  { client: 'codex', platform: 'tiktok' },
  { client: 'codex', platform: 'youtube' },
  { client: 'codex', platform: 'facebook' },
  { client: 'codex', platform: 'pinterest' },
  { client: 'codex', platform: 'bluesky' },
  { client: 'codex', platform: 'discord' },
  { client: 'codex', platform: 'mastodon' },
  { client: 'codex', platform: 'telegram' },
  { client: 'codex', platform: 'google_business' },
  { client: 'codex', platform: 'slack' },
  { client: 'gemini-cli', platform: 'linkedin' },
  { client: 'gemini-cli', platform: 'x' },
  { client: 'gemini-cli', platform: 'instagram' },
  { client: 'gemini-cli', platform: 'threads' },
  { client: 'gemini-cli', platform: 'tiktok' },
  { client: 'gemini-cli', platform: 'youtube' },
  { client: 'gemini-cli', platform: 'facebook' },
  { client: 'gemini-cli', platform: 'pinterest' },
  { client: 'gemini-cli', platform: 'bluesky' },
  { client: 'gemini-cli', platform: 'discord' },
  { client: 'gemini-cli', platform: 'mastodon' },
  { client: 'gemini-cli', platform: 'telegram' },
  { client: 'gemini-cli', platform: 'google_business' },
  { client: 'gemini-cli', platform: 'slack' },
  { client: 'hermes', platform: 'linkedin' },
  { client: 'hermes', platform: 'x' },
  { client: 'hermes', platform: 'instagram' },
  { client: 'hermes', platform: 'threads' },
  { client: 'hermes', platform: 'tiktok' },
  { client: 'hermes', platform: 'youtube' },
  { client: 'hermes', platform: 'facebook' },
  { client: 'hermes', platform: 'pinterest' },
  { client: 'hermes', platform: 'bluesky' },
  { client: 'hermes', platform: 'discord' },
  { client: 'hermes', platform: 'mastodon' },
  { client: 'hermes', platform: 'telegram' },
  { client: 'hermes', platform: 'google_business' },
  { client: 'hermes', platform: 'slack' },
  { client: 'grok', platform: 'linkedin' },
  { client: 'grok', platform: 'x' },
  { client: 'grok', platform: 'instagram' },
  { client: 'grok', platform: 'threads' },
  { client: 'grok', platform: 'tiktok' },
  { client: 'grok', platform: 'youtube' },
  { client: 'grok', platform: 'facebook' },
  { client: 'grok', platform: 'pinterest' },
  { client: 'grok', platform: 'bluesky' },
  { client: 'grok', platform: 'discord' },
  { client: 'grok', platform: 'mastodon' },
  { client: 'grok', platform: 'telegram' },
  { client: 'grok', platform: 'google_business' },
  { client: 'grok', platform: 'slack' },
  { client: 'muse', platform: 'linkedin' },
  { client: 'muse', platform: 'x' },
  { client: 'muse', platform: 'instagram' },
  { client: 'muse', platform: 'threads' },
  { client: 'muse', platform: 'tiktok' },
  { client: 'muse', platform: 'youtube' },
  { client: 'muse', platform: 'facebook' },
  { client: 'muse', platform: 'pinterest' },
  { client: 'muse', platform: 'bluesky' },
  { client: 'muse', platform: 'discord' },
  { client: 'muse', platform: 'mastodon' },
  { client: 'muse', platform: 'telegram' },
  { client: 'muse', platform: 'google_business' },
  { client: 'muse', platform: 'slack' },
  { client: 'grok-bot', platform: 'linkedin' },
  { client: 'grok-bot', platform: 'x' },
  { client: 'grok-bot', platform: 'instagram' },
  { client: 'grok-bot', platform: 'threads' },
  { client: 'grok-bot', platform: 'tiktok' },
  { client: 'grok-bot', platform: 'youtube' },
  { client: 'grok-bot', platform: 'facebook' },
  { client: 'grok-bot', platform: 'pinterest' },
  { client: 'grok-bot', platform: 'bluesky' },
  { client: 'grok-bot', platform: 'discord' },
  { client: 'grok-bot', platform: 'mastodon' },
  { client: 'grok-bot', platform: 'telegram' },
  { client: 'grok-bot', platform: 'google_business' },
  { client: 'grok-bot', platform: 'slack' },
  // OpenAI dots go through the ChatGPT plugin, so they reach what ChatGPT does.
  { client: 'openai-dots', platform: 'linkedin' },
  { client: 'openai-dots', platform: 'x' },
  { client: 'openai-dots', platform: 'instagram' },
  { client: 'openai-dots', platform: 'threads' },
  { client: 'openai-dots', platform: 'tiktok' },
  { client: 'openai-dots', platform: 'youtube' },
  { client: 'openai-dots', platform: 'facebook' },
  { client: 'openai-dots', platform: 'pinterest' },
  { client: 'openai-dots', platform: 'bluesky' },
  { client: 'openai-dots', platform: 'discord' },
  { client: 'openai-dots', platform: 'mastodon' },
  { client: 'openai-dots', platform: 'telegram' },
  { client: 'openai-dots', platform: 'google_business' },
  { client: 'openai-dots', platform: 'slack' },
  { client: 'claude-duet', platform: 'linkedin' },
  { client: 'claude-duet', platform: 'x' },
  { client: 'claude-duet', platform: 'instagram' },
  { client: 'claude-duet', platform: 'threads' },
  { client: 'claude-duet', platform: 'tiktok' },
  { client: 'claude-duet', platform: 'youtube' },
  { client: 'claude-duet', platform: 'facebook' },
  { client: 'claude-duet', platform: 'pinterest' },
  { client: 'claude-duet', platform: 'bluesky' },
  { client: 'claude-duet', platform: 'discord' },
  { client: 'claude-duet', platform: 'mastodon' },
  { client: 'claude-duet', platform: 'telegram' },
  { client: 'claude-duet', platform: 'google_business' },
  { client: 'claude-duet', platform: 'slack' },
  { client: 'n8n', platform: 'linkedin' },
  { client: 'n8n', platform: 'x' },
  { client: 'n8n', platform: 'instagram' },
  { client: 'n8n', platform: 'threads' },
  { client: 'n8n', platform: 'tiktok' },
  { client: 'n8n', platform: 'youtube' },
  { client: 'n8n', platform: 'facebook' },
  { client: 'n8n', platform: 'pinterest' },
  { client: 'n8n', platform: 'bluesky' },
  { client: 'n8n', platform: 'discord' },
  { client: 'n8n', platform: 'mastodon' },
  { client: 'n8n', platform: 'telegram' },
  { client: 'n8n', platform: 'google_business' },
  { client: 'n8n', platform: 'slack' },
  { client: 'make', platform: 'linkedin' },
  { client: 'make', platform: 'x' },
  { client: 'make', platform: 'instagram' },
  { client: 'make', platform: 'threads' },
  { client: 'make', platform: 'tiktok' },
  { client: 'make', platform: 'youtube' },
  { client: 'make', platform: 'facebook' },
  { client: 'make', platform: 'pinterest' },
  { client: 'make', platform: 'bluesky' },
  { client: 'make', platform: 'discord' },
  { client: 'make', platform: 'mastodon' },
  { client: 'make', platform: 'telegram' },
  { client: 'make', platform: 'google_business' },
  { client: 'make', platform: 'slack' },
  { client: 'perplexity', platform: 'linkedin' },
  { client: 'perplexity', platform: 'x' },
  { client: 'perplexity', platform: 'instagram' },
  { client: 'perplexity', platform: 'threads' },
  { client: 'perplexity', platform: 'tiktok' },
  { client: 'perplexity', platform: 'youtube' },
  { client: 'perplexity', platform: 'facebook' },
  { client: 'perplexity', platform: 'pinterest' },
  { client: 'perplexity', platform: 'bluesky' },
  { client: 'perplexity', platform: 'discord' },
  { client: 'perplexity', platform: 'mastodon' },
  { client: 'perplexity', platform: 'telegram' },
  { client: 'perplexity', platform: 'google_business' },
  { client: 'perplexity', platform: 'slack' },
  { client: 'le-chat', platform: 'linkedin' },
  { client: 'le-chat', platform: 'x' },
  { client: 'le-chat', platform: 'instagram' },
  { client: 'le-chat', platform: 'threads' },
  { client: 'le-chat', platform: 'tiktok' },
  { client: 'le-chat', platform: 'youtube' },
  { client: 'le-chat', platform: 'facebook' },
  { client: 'le-chat', platform: 'pinterest' },
  { client: 'le-chat', platform: 'bluesky' },
  { client: 'le-chat', platform: 'discord' },
  { client: 'le-chat', platform: 'mastodon' },
  { client: 'le-chat', platform: 'telegram' },
  { client: 'le-chat', platform: 'google_business' },
  { client: 'le-chat', platform: 'slack' },
  { client: 'antigravity', platform: 'linkedin' },
  { client: 'antigravity', platform: 'x' },
  { client: 'antigravity', platform: 'instagram' },
  { client: 'antigravity', platform: 'threads' },
  { client: 'antigravity', platform: 'tiktok' },
  { client: 'antigravity', platform: 'youtube' },
  { client: 'antigravity', platform: 'facebook' },
  { client: 'antigravity', platform: 'pinterest' },
  { client: 'antigravity', platform: 'bluesky' },
  { client: 'antigravity', platform: 'discord' },
  { client: 'antigravity', platform: 'mastodon' },
  { client: 'antigravity', platform: 'telegram' },
  { client: 'antigravity', platform: 'google_business' },
  { client: 'antigravity', platform: 'slack' },
  { client: 'gemini-app', platform: 'linkedin' },
  { client: 'gemini-app', platform: 'x' },
  { client: 'gemini-app', platform: 'instagram' },
  { client: 'gemini-app', platform: 'threads' },
  { client: 'gemini-app', platform: 'tiktok' },
  { client: 'gemini-app', platform: 'youtube' },
  { client: 'gemini-app', platform: 'facebook' },
  { client: 'gemini-app', platform: 'pinterest' },
  { client: 'gemini-app', platform: 'bluesky' },
  { client: 'gemini-app', platform: 'discord' },
  { client: 'gemini-app', platform: 'mastodon' },
  { client: 'gemini-app', platform: 'telegram' },
  { client: 'gemini-app', platform: 'google_business' },
  { client: 'gemini-app', platform: 'slack' },
]

/**
 * Membership in the support matrix.
 *
 * No route calls this any more — `hasAutomationLeafPage` guards the one route
 * that still takes a pair. It is kept because `next-sitemap.config.js` does not
 * import this module: it reads the file as text and slices between the literals
 * `AUTOMATION_MATRIX` and `export function isAutomationPair` to find the pairs.
 *
 * Deleting this function would not throw. `indexOf` returns -1, `slice(start, -1)`
 * runs to the end of the file, the regex still matches all 64 pairs, and the
 * zero-pairs guard at `next-sitemap.config.js:353` never fires — it would only
 * break later, silently, once something else edited the file body. So the name
 * is load-bearing. `automation-linking.test.ts` runs that same parse and counts
 * what it recovers.
 */
export function isAutomationPair(client: string, platform: string): boolean {
  return AUTOMATION_MATRIX.some((p) => p.client === client && p.platform === platform)
}

/**
 * The pairs that get a URL of their own, at `/automate/<client>/<platform>`.
 *
 * Eleven, where the 8x8 matrix used to put 64. Each survives on measured demand
 * rather than symmetry (DataForSEO, US, measured 2026-09-28; the trend is the
 * last five months where it moved):
 *
 * - claude-desktop x linkedin — `claude linkedin` 260/mo (KD 16), `claude
 *   linkedin connector` 210/mo (390/mo since April, 10/mo last December),
 *   `connect linkedin to claude` 70/mo (170/mo now). The best commercial
 *   cluster this product has.
 * - claude-desktop x instagram — `claude instagram` 170/mo (210-260/mo since
 *   March), KD 0.
 * - chatgpt x linkedin — `chatgpt linkedin` 110/mo, KD 16.
 * - chatgpt x instagram — `chatgpt instagram` 170/mo (210/mo in August), KD 0.
 * - chatgpt x x — `chatgpt twitter` 170/mo (KD 19) and `twitter mcp`
 *   170-320/mo. The weakest of the five on intent: the `chatgpt twitter` SERP
 *   is mostly OpenAI's own X account, so this page targets "post to X from
 *   ChatGPT" and has to earn it.
 *
 * Added 2026-10-09, measured on ChatGPT rather than Google, because ChatGPT is
 * where this cluster's question gets asked:
 *
 * - claude-desktop x facebook — `claude facebook` 50/mo on Google, 17/mo AI
 *   search volume (doubling since August). Asked "how can I get Claude to post
 *   to my Facebook page", ChatGPT recommends two pair pages built exactly like
 *   this one (dopost, Postiz): the format wins the citation, we had no page.
 * - claude-desktop x tiktok — `claude tiktok` 40/mo, 1/mo AI. Thin on volume,
 *   but asked the same question for TikTok, ChatGPT names no product at all and
 *   warns that "unaudited integrations are restricted to private posting".
 *   Antwork posts publicly through TikTok's Direct Post API, which is the
 *   page's whole angle.
 *
 * Added 2026-10-10 (DataForSEO, US, pulled 2026-10-10; Google is Google Ads
 * monthly volume, AI is DataForSEO's AI search volume estimate). Each one's
 * angle is what ChatGPT itself answers when asked the pair's question, because
 * that answer is the competitor:
 *
 * - chatgpt x facebook — `chatgpt facebook` 170/mo on Google (KD low), 142/mo
 *   AI in September 2026 (77 in August, so roughly doubling); `facebook mcp`
 *   averages 260/mo but has run 590/mo every month since May 2026. Asked "How
 *   can I get ChatGPT to post to my Facebook page?" (2026-10-10, web search
 *   forced), ChatGPT names no posting product at all, only Meta Business
 *   Suite, Zapier and Make. The page's angle: there is a direct way.
 * - claude-desktop x youtube — `youtube mcp` 320/mo average, 480/mo since
 *   June; `claude youtube` 390/mo on Google (ambiguous intent, much of it is
 *   about summarising videos) and 60/mo AI in September (14 in June). Asked
 *   "Is there a YouTube MCP server that can upload videos from Claude?",
 *   ChatGPT cites only self-hosted GitHub projects and says you need your own
 *   Google Cloud project, YouTube Data API and OAuth client. Angle: Antwork is
 *   hosted and YouTube connects with Google's own sign-in. (An older angle
 *   also said unaudited projects' uploads are forced private; Google's
 *   videos.insert page now says "Videos uploaded from unverified API projects are not restricted
 *   to private viewing mode", so that claim was removed.)
 * - claude-desktop x x — `twitter mcp` 170/mo average (320 in July). `claude
 *   twitter` 590/mo and `claude x` 880/mo look bigger but are mostly people
 *   looking for Claude's (Anthropic's) own X account, so they are not counted
 *   as demand for this page; AI `claude twitter` is 15/mo. ChatGPT names no
 *   product for posting to X from Claude. Thin, and here because the
 *   `twitter mcp` query names the job and the sibling `chatgpt/x` leaf already
 *   carries the X facts.
 *
 * Added 2026-10-22 (DataForSEO AI search volume, US, September 2026; Google is
 * Google Ads monthly volume):
 *
 * - chatgpt x tiktok — `schedule tiktok posts` 229/mo and `chatgpt tiktok`
 *   30/mo in AI search; `tiktok scheduler` 1,000/mo on Google (KD 32). Asked
 *   "how to schedule TikTok posts from ChatGPT", ChatGPT cites only
 *   help.openai.com and socialrainbow.app's blog, and names no app that posts.
 *   The angle is the same one the Claude x TikTok leaf carries (Direct Post,
 *   `connect-intent.ts`), plus what is ChatGPT's own:
 *   the video attached in the chat goes onto the post, up to the link-fetch
 *   cap, and the scheduling question the AI-search volume asks.
 *
 * Everything else measured at 10/mo or returned no data. The other 54 pairs 301
 * to their client hub (`next.config.mjs`), which answers the same question one
 * hop away and carries that client's install steps.
 *
 * Adding to this list is a claim that a keyword naming the pair has volume.
 * Bring the number, and a `LEAF_ANGLE` entry: a leaf without its own answer is
 * the thin page the 128 were.
 */
export const AUTOMATION_LEAF_PAGES: ReadonlyArray<{ client: McpClientId; platform: Platform }> = [
  { client: 'claude-desktop', platform: 'linkedin' },
  { client: 'claude-desktop', platform: 'instagram' },
  { client: 'claude-desktop', platform: 'facebook' },
  { client: 'claude-desktop', platform: 'tiktok' },
  { client: 'claude-desktop', platform: 'youtube' },
  { client: 'claude-desktop', platform: 'x' },
  { client: 'chatgpt', platform: 'linkedin' },
  { client: 'chatgpt', platform: 'instagram' },
  { client: 'chatgpt', platform: 'x' },
  { client: 'chatgpt', platform: 'facebook' },
  { client: 'chatgpt', platform: 'tiktok' },
  // Claude Code: `claude code linkedin` 40/mo, `claude code instagram` 30/mo;
  // ChatGPT answers both with a cited Claude Code setup page (LEAF_ANGLE).
  { client: 'claude-code', platform: 'linkedin' },
  { client: 'claude-code', platform: 'instagram' },
  // `claude code x` 140/mo, `claude code twitter` 140/mo (2026-11-10), both
  // answered with posting how-tos: OpenTweet, MCP Market's X skills, ClaudeLog.
  { client: 'claude-code', platform: 'x' },
]

export function hasAutomationLeafPage(client: string, platform: string): boolean {
  return AUTOMATION_LEAF_PAGES.some((p) => p.client === client && p.platform === platform)
}

/* -------------------------------------------------------------------------- */
/* Derived platform facts                                                      */
/* -------------------------------------------------------------------------- */

export interface MediaRow {
  type: MediaType
  extensions: string
  maxSize: string
  /** The platform's own ceiling in bytes, to compare with Antwork's upload limit. */
  maxBytes: number
  maxItems: number
  /** Resolution / duration ceiling, already humanised. Empty when unspecified. */
  ceiling: string
}

export interface PlatformFacts {
  displayName: string
  textLimit: number
  /** Only YouTube: the first N characters of the body silently become the title. */
  derivedTitleLimit?: number
  /** X counts weighted, everything else counts code points. */
  weightedCounting: boolean
  media: MediaRow[]
  maxTotalItems: number
  canMixImageAndVideo: boolean
  canMixDocumentWithMedia: boolean
}

const CEILING_COPY = {
  en: {
    upTo: (res: string) => `up to ${res}`,
    duration: (d: string) => `${d} max`,
  },
  es: {
    upTo: (res: string) => `hasta ${res}`,
    duration: (d: string) => `${d} máx.`,
  },
} as const

/**
 * A duration ceiling, at the precision the rule actually has.
 *
 * This rounded to whole minutes, so X's 140-second cap published as "2 min max"
 * on `/socials/x` and on every automate page for X — twenty seconds
 * short of the real limit, in the understating direction, which is the one that
 * makes a writer trim a clip that would have been accepted.
 *
 * Every other platform is a whole number of minutes today, so X is the only
 * page that changes. The rounding was still the defect: the next platform to
 * pick a non-round cap would have inherited it silently.
 */
function humaniseDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  // No locale parameter: `min` and `s` are the abbreviations in both. The
  // surrounding "max"/"máx." wording is what varies, and `CEILING_COPY` owns it.
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest}s`
}

function humaniseCeiling(spec: MediaSpec, locale: AutomationLocale): string {
  const copy = CEILING_COPY[locale]
  const parts: string[] = []
  if (spec.maxResolution) {
    parts.push(copy.upTo(`${spec.maxResolution.width}x${spec.maxResolution.height}`))
  }
  if (spec.maxDurationSeconds) {
    parts.push(copy.duration(humaniseDuration(spec.maxDurationSeconds)))
  }
  if (spec.aspectRatios?.length) {
    parts.push(spec.aspectRatios.join(' / '))
  }
  return parts.join(' · ')
}

/**
 * Read the same rules the publishers enforce.
 *
 * `weightedCounting` is derived from the presence of a `textCounting` entry
 * rather than hardcoding "X is special", so if a second platform ever adopts
 * weighted counting the page tells the truth without an edit here.
 */
export function getPlatformFacts(
  platform: Platform,
  locale: AutomationLocale = 'en'
): PlatformFacts {
  const specs = getPlatformSpecs(platform)
  if (!specs) {
    throw new Error(`automation-pages: no platform rules for "${platform}"`)
  }

  const order: MediaType[] = ['image', 'gif', 'video', 'document']
  const media: MediaRow[] = order
    .map((type) => {
      const spec = specs.mediaTypes[type]
      if (!spec) return null
      return {
        type,
        extensions: spec.extensions.join(', '),
        maxSize: spec.maxSizeHuman,
        maxBytes: spec.maxSizeBytes,
        maxItems: spec.maxItemsPerPost,
        ceiling: humaniseCeiling(spec, locale),
      }
    })
    .filter((row): row is MediaRow => row !== null)

  return {
    displayName: specs.displayName,
    textLimit: PLATFORM_TEXT_LIMITS[platform],
    derivedTitleLimit: DERIVED_TITLE_LIMITS[platform],
    weightedCounting: platform === 'x',
    media,
    maxTotalItems: specs.maxTotalItems,
    canMixImageAndVideo: specs.canMixImageAndVideo,
    canMixDocumentWithMedia: specs.canMixDocumentWithMedia,
  }
}

/* -------------------------------------------------------------------------- */
/* Client facts                                                                */
/* -------------------------------------------------------------------------- */

export interface ClientFacts {
  name: string
  /**
   * The literal thing the reader runs or pastes — EMPTY for a deeplink client,
   * where there is no such thing.
   */
  install: string
  /**
   * Three shapes, not two.
   *
   * `deeplink` used to be folded into `paste`, which made the page render
   * `cursor://anysphere.cursor-deeplink/mcp/install?...<base64>` inside a `$`
   * prompt as though someone were meant to type it. Nobody pastes a deeplink;
   * they click it. The page renders a button for this kind instead of a
   * terminal block.
   */
  installKind: 'command' | 'paste' | 'deeplink'
  /** Set for `deeplink` clients: the URL the button points at. */
  deeplinkUrl?: string
}

export function getClientFacts(client: McpClientId): ClientFacts {
  const meta = MCP_CLIENTS.find((c) => c.id === client)
  if (!meta) {
    throw new Error(`automation-pages: unknown MCP client "${client}"`)
  }
  const install = meta.install
  if (install.kind === 'command') {
    return { name: meta.name, install: install.command, installKind: 'command' }
  }
  if (install.kind === 'paste-url') {
    return { name: meta.name, install: install.url, installKind: 'paste' }
  }
  if (install.kind === 'paste-config') {
    return { name: meta.name, install: install.config, installKind: 'paste' }
  }
  if (install.kind === 'deeplink-copy') {
    // The clipboard value IS the thing you paste, so this stays a paste.
    return { name: meta.name, install: install.clipboardValue, installKind: 'paste' }
  }
  return { name: meta.name, install: '', installKind: 'deeplink', deeplinkUrl: install.url }
}

/* -------------------------------------------------------------------------- */
/* Hand-written angles                                                         */
/* -------------------------------------------------------------------------- */

export interface PlatformAngle {
  /** One-line summary of what makes this platform different to post to. */
  lede: string
  /** Facts true of this platform and no other. The anti-thin-content guarantee. */
  only: { title: string; body: string }[]
  /** Prompts a reader can paste, shaped by this platform's real constraints. */
  prompts: string[]
  /**
   * The platform-side gate, where there is one, shown in the hero beside the
   * client's. Instagram's sat only in the FAQ, and the 2026-10-01 signup who
   * landed on the Claude page started Instagram three times without connecting.
   */
  prerequisite?: string
  /**
   * The roundup that compares this platform's MCP servers, linked under the
   * boundary. Someone asking whether Claude can post here is often choosing
   * between connectors, and the boundary just told them what this one won't do.
   */
  compareLink?: { label: string; href: string }
  /**
   * A free tool for the job right before scheduling on this platform, linked
   * beside the roundup (LinkedIn: the text formatter, since LinkedIn has no
   * bold button and "linkedin text formatter" is searched far more than the
   * MCP terms).
   */
  toolLink?: { label: string; href: string }
  /**
   * The two facts beside a leaf's short answer: who you can post as, and what
   * a post can carry. The objections a reader brings to "can <client> post to
   * <platform>", answered before they scroll. Present for every platform that
   * has a leaf page (`automation-linking.test.ts`).
   */
  keyFacts?: { title: string; body: string }[]
  /**
   * Prompts for a leaf page, grouped by the job: make a post, put it on the
   * calendar, learn from what went out. Three each. Every one is something the
   * tools actually do; `prompts` above stays the flat list the hubs show.
   */
  promptGroups?: { create: string[]; schedule: string[]; learn: string[] }
  /** What the connector does not do on this platform, as a list for the leaf. */
  cannot?: string[]
  /**
   * The two lines on a hub's platform card: who you post as, and what a post
   * can be. Short on purpose, and checked against platform-rules.json
   * (Pinterest takes one image or video per Pin; YouTube and TikTok are video).
   */
  card: { who: string; posts: string }
}

/**
 * Everything a leaf page says that depends on BOTH halves of the pair.
 *
 * `PLATFORM_ANGLE` holds what is true of a platform whoever drives it (the
 * facts, the prompts). What a leaf answers is narrower: "can ChatGPT post to
 * LinkedIn" is a different query from "can Claude", with a different SERP, a
 * different vendor story and different People-Also-Ask questions. When the
 * LinkedIn answer lived on the platform it named Claude, which was fine while
 * Claude was the only client with a leaf and wrong the moment ChatGPT got one.
 */
export interface LeafAngle {
  /** `<title>`, written as the query is typed. */
  title: string
  /** Meta description. Opens with the yes/no answer. */
  description: string
  /**
   * H1 in three parts. Always "Post to <platform> from <client>" (es: "Publica
   * en <platform> desde <client>"), so the leaf pages read as one set; the
   * query-shaped wording ("LinkedIn connector for Claude", "Connect ChatGPT to
   * Instagram") lives in `title` and the hero eyebrow instead.
   */
  h1: [string, string, string]
  /**
   * The line under the H1: what connecting this client to this platform gets
   * you, in one sentence. Pair-specific on purpose. This slot used to show the
   * platform's `lede` ("the only one that takes JPEG and nothing else"), which is the
   * same trivia on every client's page and says nothing about why to connect;
   * that line now opens the platform-facts section instead.
   */
  subhead: string
  /**
   * The extractable answer: one self-contained paragraph that answers the query
   * this page is for, stated so it survives being lifted out of the page.
   *
   * Written against a real artefact rather than a guess. The AI Overview for
   * `claude linkedin connector` opens by asserting that Claude has no native
   * LinkedIn integration and then enumerates three ways round it, and every
   * source it cites describes reading LinkedIn rather than posting to it. An
   * answer that only makes sense with the rest of the page around it cannot
   * compete with that, so this one names every entity it depends on (Antwork,
   * the client, the platform) and uses no pronoun that points off-paragraph.
   */
  answer: string
  /**
   * What the connector does NOT do, in the reader's own terms.
   *
   * Accuracy first and citability second. The sources cited on these SERPs are
   * outreach and analytics products; a page that lets a summariser infer
   * Antwork does profile scraping or lead enrichment earns a citation it then
   * fails, which is worse than no citation.
   */
  boundary: string
  /**
   * "Is there a native <client> connector for <platform>?" answered for this
   * pair. It is the objection every one of these SERPs raises, and the honest
   * answer differs by client: OpenAI ships a LinkedIn app for ChatGPT that
   * looks people up and does not post; Anthropic ships none.
   */
  native: string
  /**
   * Questions spliced into the shared FAQ after its opener. Taken from the
   * `people_also_ask` block on the SERP this page targets (DataForSEO,
   * 2026-09-28) where Google shows one; `chatgpt twitter` shows none, so that
   * leaf asks the questions its related searches imply.
   */
  faq: { question: string; answer: string }[]
  /** ISO date the copy was last checked against the product. */
  updated: string
}

export interface ClientAngle {
  lede: string
  /** Steps after the install line. `link` puts a button in the step's card. */
  steps: { title: string; body: string; link?: { href: string; label: string } }[]
  /** The page's `<title>`, where the hub targets its own searches (Perplexity). */
  metaTitle?: string
  /** Replaces "Antwork for" before the client's mark in the hero's H1. */
  heroPrefix?: string
  /**
   * A plugin file to download is the main path (Perplexity): the hero's
   * button downloads it, `caption` sits under it, and the setup band drops
   * the server URL line, which only the fallback in `otherPaths` needs.
   */
  pluginDownload?: { href: string; label: string; caption: string }
  /** Ways in besides `steps`, as cards under them. `copy` adds a value with Copy. */
  otherPaths?: {
    title: string
    items: { title: string; body: string; copy?: string }[]
  }
  /** The client-side gate, where one exists — a plan or an extension. */
  prerequisite?: string
  /**
   * When set, `steps` and `prerequisite` are NOT written here: they are read
   * from this messages namespace (`step1Title`/`step1` … `step3`, `prereqDetail`)
   * by `resolveClientAngle`, the same keys the in-app install modal renders.
   *
   * ChatGPT's steps used to be two copies, and they drifted: this hub kept
   * sending people to "Apps & Connectors → Advanced settings", calling custom
   * connectors a paid feature and asking for memory to be switched on, long
   * after the modal had moved to Plugins and a Free account had completed the
   * flow. Resolved on the server rather than imported here, because a client
   * component (the compose sidebar) imports this module and would otherwise
   * ship both message files.
   */
  setupMessages?: string
  /** A narrated walkthrough recorded in the client itself, shown on the hub. */
  video?: WalkthroughVideo
  /**
   * The full setup, one entry per `video.chapters` start, for a hub that shows
   * the steps beside the video. Resolved from `setupMessages`, never written
   * here. `copyUrl` marks the step that asks for the MCP server URL.
   */
  guideSteps?: { title: string; body: string; copyUrl?: boolean }[]
/** Client-specific questions, rendered on the hub with FAQPage markup. */
  faq?: { question: string; answer: string }[]
  /**
   * One sentence sending the reader to a sibling hub they may have meant,
   * rendered in the setup band as `before` + a link to `client`'s hub + `after`.
   * Gemini CLI and Antigravity CLI point at each other: which one a reader
   * needs depends on how they sign in to Google.
   */
  seeAlso?: { before: string; label: string; client: string; after: string }
}

const CLAUDE_VIDEO_BASE = {
  ...CLAUDE_WALKTHROUGH,
  uploadDate: '2026-09-26',
  // Each step starts where the narration says it, taken from the English cues
  // in claude-setup.en.vtt (test/unit/walkthrough-sync.test.ts checks them).
  // The plan requirement is not narrated, so it stays out of the guide.
  //   7.18   "In claude.ai, open Customize, then Connectors,"
  //   10.618 "and add a custom connector with Antwork's server URL."
  //   20.56  "Claude sends you to Antwork. Check the permissions and authorize."
  //   33.71  "Now just ask. Claude reads your recent LinkedIn posts first,"
  chapters: [
    { start: 7.18, step: 1 },
    { start: 10.618, step: 2, copyUrl: true },
    { start: 20.56, step: 3 },
    { start: 33.71, step: 4 },
  ] satisfies WalkthroughChapter[],
}

/**
 * Perplexity's page before the plugin (#3562): the custom connector only.
 * `resolveClientAngle` serves it while `perplexityPluginEnabled()` is false
 * (prd until polynode-co/antwork-skills#36 merges, because the plugin ZIP and
 * the GitHub import both come from that PR).
 */
export const PERPLEXITY_CONNECTOR_ANGLE: Record<AutomationLocale, ClientAngle> = {
  en: {
    lede: 'Perplexity connects to Antwork as a custom remote connector: add one URL on its Plugins page, then sign in on Antwork\'s consent page. There is no API key to generate, copy, or paste.',
    steps: [
      {
        title: 'Open Perplexity\'s Plugins page',
        body: 'Go to perplexity.ai/computer/plugins, or open Plugins in the sidebar (Customize, then Connectors, if you don\'t see Plugins yet). Click Add custom, then Connector, then Add MCP connector, and choose Remote.',
      },
      {
        title: 'Paste the server URL',
        body: `Name it Antwork and enter ${ANTWORK_MCP_URL} as the MCP Server URL. Choose OAuth for Authentication and Streamable HTTP for Transport, tick the acknowledgement and click Add.`,
      },
      {
        title: 'Sign in to Antwork',
        body: 'Click the Antwork card on the Plugins page to start the sign-in. Antwork asks you to sign in and approve the connection. Then ask Perplexity to connect your account, and it gives you a connect link per platform.',
      },
    ],
    prerequisite: 'Custom connectors are not on Perplexity\'s Free plan. In an Enterprise organization, an admin also has to allow members to add them first.',
    faq: [
      {
        question: 'Where do I add it?',
        answer: 'On the Plugins page: Add custom, then Connector, then Add MCP connector, and Remote. Where Plugins has not rolled out yet, the same form is under Customize, then Connectors.',
      },
      {
        question: 'Do I need an API key?',
        answer: 'No. Choose OAuth: Perplexity finds Antwork\'s sign-in on its own and you approve the connection on Antwork\'s consent page. You can revoke it any time from Settings, then Connected apps, in Antwork.',
      },
      {
        question: 'I\'m in a Perplexity Enterprise organization. What changes?',
        answer: 'Members can only add their own custom connectors once an admin turns on Allow members to add custom connectors, which is off by default. An admin can also add Antwork for the whole organization from Enterprise settings.',
      },
      {
        question: 'Will Perplexity post anything without asking me?',
        answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, and scheduling or publishing is a separate, explicit step you ask for.',
      },
    ],
  },
  es: {
    lede: 'Perplexity se conecta a Antwork como conector remoto personalizado: añades una URL en su página de Plugins y después inicias sesión en la página de consentimiento de Antwork. No hay ninguna clave de API que generar, copiar ni pegar.',
    steps: [
      {
        title: 'Abre la página de Plugins de Perplexity',
        body: 'Ve a perplexity.ai/computer/plugins o abre Plugins en la barra lateral (Customize y luego Connectors si aún no ves Plugins). Pulsa Add custom, luego Connector, luego Add MCP connector, y elige Remote.',
      },
      {
        title: 'Pega la URL del servidor',
        body: `Llámalo Antwork e introduce ${ANTWORK_MCP_URL} como MCP Server URL. Elige OAuth en Authentication y Streamable HTTP en Transport, marca la casilla de confirmación y pulsa Add.`,
      },
      {
        title: 'Inicia sesión en Antwork',
        body: 'Pulsa la tarjeta de Antwork en la página de Plugins para iniciar sesión. Antwork te pide que inicies sesión y apruebes la conexión. Después pide a Perplexity que conecte tu cuenta y te da un enlace de conexión por plataforma.',
      },
    ],
    prerequisite: 'Los conectores personalizados no están en el plan Free de Perplexity. En una organización Enterprise, además, un administrador tiene que permitir antes que los miembros los añadan.',
    faq: [
      {
        question: '¿Dónde lo añado?',
        answer: 'En la página de Plugins: Add custom, luego Connector, luego Add MCP connector, y Remote. Donde Plugins aún no ha llegado, el mismo formulario está en Customize, luego Connectors.',
      },
      {
        question: '¿Necesito una clave de API?',
        answer: 'No. Elige OAuth: Perplexity encuentra solo el inicio de sesión de Antwork y apruebas la conexión en la página de consentimiento de Antwork. Puedes revocarla cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
      },
      {
        question: 'Estoy en una organización Enterprise de Perplexity. ¿Qué cambia?',
        answer: 'Los miembros solo pueden añadir sus propios conectores personalizados cuando un administrador activa Allow members to add custom connectors, que viene desactivado. Un administrador también puede añadir Antwork para toda la organización desde Enterprise settings.',
      },
      {
        question: '¿Publicará Perplexity algo sin preguntarme?',
        answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, y programar o publicar es un paso aparte y explícito que tú pides.',
      },
    ],
  },
}

export const CLIENT_ANGLE: Record<string, Record<AutomationLocale, ClientAngle>> = {
  openclaw: {
    en: {
      lede: 'OpenClaw connects to Antwork over MCP with a browser OAuth prompt. There is no API key to generate, copy, or paste into a URL.',
      steps: [
        {
          title: 'Approve in the browser',
          body: 'The command opens an OAuth consent screen. Approve it and the connection is live — the token refreshes itself, so publishing does not silently break weeks later.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask OpenClaw to connect your account and it gives you a connect link per platform. Authorize once and Antwork holds and refreshes that token for you.',
        },
        {
          title: 'Add the skill (optional)',
          body: 'clawhub install iker-gonzalez/antwork teaches the agent the right tool order — pull context, draft, then schedule or publish as a second explicit step.',
        },
      ],
    },
    es: {
      lede: 'OpenClaw se conecta a Antwork por MCP con una autorización OAuth en el navegador. No hay ninguna clave de API que generar, copiar ni pegar en una URL.',
      steps: [
        {
          title: 'Autoriza en el navegador',
          body: 'El comando abre una pantalla de consentimiento OAuth. Al aceptarla la conexión queda activa, y el token se renueva solo, así que la publicación no se rompe en silencio semanas después.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a OpenClaw que conecte tu cuenta y te da un enlace de conexión por plataforma. Autorizas una vez y Antwork guarda y renueva ese token por ti.',
        },
        {
          title: 'Añade la skill (opcional)',
          body: 'clawhub install iker-gonzalez/antwork enseña al agente el orden correcto de herramientas: recuperar contexto, redactar y después programar o publicar como segundo paso explícito.',
        },
      ],
    },
  },
  'claude-desktop': {
    en: {
      lede: 'Claude connects to Antwork as a custom connector: one URL in the Add custom connector dialog, then a sign-in on Antwork\'s own consent page. Add it once in claude.ai and the same connector is there in the Claude desktop app and on your phone.',
      setupMessages: 'aiNative.mcpInstall.claudeDesktop',
      steps: [],
      video: {
        ...CLAUDE_VIDEO_BASE,
        title: 'Connect Antwork to Claude, then draft a post',
        description: 'Add Antwork as a custom connector in claude.ai, authorize in Antwork, then ask Claude for a LinkedIn post: it reads your recent posts, drafts in chat, and saves the draft to Antwork after you approve it.',
        note: 'Every screen is a real recording of claude.ai and Antwork, made on 26 September 2026. The chat list in the sidebar is blurred for privacy; only the cursor, zooms and captions are added.',
      },
      faq: [
        {
          question: 'Where are connectors in claude.ai now?',
          answer: 'Under Customize, then Connectors. Settings still has a Connectors entry, but it only points you to Customize. Add a custom connector from the Add button there.',
        },
        {
          question: 'What should I pick for Authentication and OAuth client?',
          answer: 'Keep what Claude detects: Sign in now, and Register automatically. Antwork signs you in with OAuth on its own consent page, so there are no credentials or headers to enter.',
        },
        {
          question: 'Will Claude post anything without asking me?',
          answer: 'No. Antwork\'s tools are set to ask for approval, and Claude shows you exactly what it will create before it does, with Allow once, Always allow or Decline. Drafts are saved as drafts; scheduling or publishing is a separate step you ask for.',
        },
        {
          question: 'Does it work in the Claude desktop and mobile apps?',
          answer: 'Yes. A connector you add in claude.ai is available in the Claude desktop app and in Claude on iOS and Android when you are signed in with the same account. You can add it from any of them, including the phone app under Settings, Connectors; after that, ask from whichever app you have open.',
        },
        {
          question: 'Is this the same setup as Claude Code?',
          answer: 'No. Claude Code adds Antwork with one terminal command instead of the connector dialog, and has its own guide under Claude Code. Everything on this page is for claude.ai and the Claude apps.',
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. You sign in to Antwork and approve the permissions Claude asks for. You can revoke the connection any time from Settings, then Connected apps, in Antwork.',
        },
      ],
    },
    es: {
      lede: 'Claude se conecta a Antwork como conector personalizado: una URL en el diálogo Add custom connector y un inicio de sesión en la página de consentimiento de Antwork. Lo añades una vez en claude.ai y el mismo conector está en la app de escritorio de Claude y en tu móvil.',
      setupMessages: 'aiNative.mcpInstall.claudeDesktop',
      steps: [],
      video: {
        ...CLAUDE_VIDEO_BASE,
        title: 'Conecta Antwork a Claude y redacta un post',
        description: 'Añade Antwork como conector personalizado en claude.ai, autoriza en Antwork y pide a Claude un post de LinkedIn: lee tus posts recientes, redacta en el chat y guarda el borrador en Antwork cuando lo apruebas.',
        note: 'Todas las pantallas son una grabación real de claude.ai y Antwork, hecha el 26 de septiembre de 2026. La lista de chats de la barra lateral está difuminada por privacidad; solo se añaden el cursor, los zooms y los rótulos. La narración es en inglés, con subtítulos en español.',
      },
      faq: [
        {
          question: '¿Dónde están ahora los conectores en claude.ai?',
          answer: 'En Customize, luego Connectors. Ajustes todavía tiene una entrada de Connectors, pero solo te envía a Customize. Añade un conector personalizado desde el botón Add.',
        },
        {
          question: '¿Qué elijo en Authentication y OAuth client?',
          answer: 'Deja lo que Claude detecta: Sign in now y Register automatically. Antwork te hace iniciar sesión con OAuth en su propia página de consentimiento, así que no hay credenciales ni cabeceras que introducir.',
        },
        {
          question: '¿Publicará Claude algo sin preguntarme?',
          answer: 'No. Las herramientas de Antwork están configuradas para pedir aprobación, y Claude te enseña exactamente lo que va a crear antes de hacerlo, con Allow once, Always allow o Decline. Los borradores se guardan como borradores; programar o publicar es un paso aparte que tú pides.',
        },
        {
          question: '¿Funciona en las apps de escritorio y móvil de Claude?',
          answer: 'Sí. Un conector que añades en claude.ai está disponible en la app de escritorio de Claude y en Claude para iOS y Android cuando inicias sesión con la misma cuenta. Puedes añadirlo desde cualquiera, también desde la app del móvil en Ajustes, Conectores; después, pide lo que quieras desde la app que tengas abierta.',
        },
        {
          question: '¿Es la misma configuración que Claude Code?',
          answer: 'No. Claude Code añade Antwork con un comando en la terminal en vez del diálogo de conectores, y tiene su propia guía en Claude Code. Todo lo de esta página es para claude.ai y las apps de Claude.',
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Inicias sesión en Antwork y apruebas los permisos que pide Claude. Puedes revocar la conexión cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
      ],
    },
  },
  chatgpt: {
    en: {
      lede: 'ChatGPT reaches Antwork through its official app in ChatGPT\'s app directory. It takes about a minute: open Antwork there, click Connect, and sign in. There is no API key at any point.',
      setupMessages: 'aiNative.mcpInstall.chatgpt',
      steps: [],
      faq: [
        {
          question: 'Where do I find Antwork in ChatGPT?',
          answer: 'In ChatGPT\'s app directory, where Antwork is listed as an official app. Open it, click Connect, and sign in to Antwork. There is no Developer mode to switch on, no server URL to paste and no app to create.',
        },
        {
          question: 'How do I use Antwork in a chat once it is connected?',
          answer: 'Pick Antwork from the tools or app list in ChatGPT\'s composer, or mention it, and ask for a post. If the network you want is not connected yet, ask ChatGPT to connect it and approve on that platform\'s own login screen.',
        },
        {
          question: 'Will ChatGPT post anything without asking me?',
          answer: 'No. Antwork\'s tools create drafts, and scheduling or publishing is a separate step you ask for. ChatGPT also asks for your permission before an app writes anything, with Allow once or Always allow.',
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. You sign in to Antwork on its own consent page and approve the permissions ChatGPT asks for. You can revoke the connection any time from Settings, then Connected apps, in Antwork.',
        },
      ],
    },
    es: {
      lede: 'ChatGPT llega a Antwork mediante su app oficial en el directorio de apps de ChatGPT. Se tarda un minuto: abres Antwork allí, haces clic en Connect e inicias sesión. En ningún momento hay una clave de API.',
      setupMessages: 'aiNative.mcpInstall.chatgpt',
      steps: [],
      faq: [
        {
          question: '¿Dónde encuentro Antwork en ChatGPT?',
          answer: 'En el directorio de apps de ChatGPT, donde Antwork aparece como app oficial. Ábrela, haz clic en Connect e inicia sesión en Antwork. No hay Modo Desarrollador que activar, ni URL del servidor que pegar, ni app que crear.',
        },
        {
          question: '¿Cómo uso Antwork en un chat una vez conectada?',
          answer: 'Elige Antwork en la lista de herramientas o apps del compositor de ChatGPT, o menciónala, y pide un post. Si la red que quieres aún no está conectada, pídele a ChatGPT que la conecte y apruébalo en la propia pantalla de inicio de sesión de esa plataforma.',
        },
        {
          question: '¿Publicará ChatGPT algo sin preguntarme?',
          answer: 'No. Las herramientas de Antwork crean borradores, y programar o publicar es un paso aparte que tú pides. Además, ChatGPT te pide permiso antes de que una app escriba nada, con Allow once o Always allow.',
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Inicias sesión en Antwork en su propia página de consentimiento y apruebas los permisos que pide ChatGPT. Puedes revocar la conexión cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
      ],
    },
  },
  'claude-code': {
    en: {
      lede: 'Claude Code adds Antwork with one command and authorizes with a slash command. Nothing leaves the terminal, and there is no API key at any point.',
      prerequisite: 'Needs Claude Pro, Max, Team, or an API key.',
      steps: [
        {
          title: 'Authorize with /mcp',
          body: 'Type /mcp inside Claude Code and pick antwork. It opens an OAuth consent screen in your browser; approving it makes the connection live and the token refreshes itself.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask Claude Code to connect your account and it returns a connect link per platform. Authorize once and Antwork holds and refreshes that token for you.',
        },
        {
          title: 'Add the skill (optional)',
          body: 'The open-source Antwork skill teaches the agent the right tool order — pull context, draft, then schedule or publish as a second explicit step.',
        },
      ],
    },
    es: {
      lede: 'Claude Code añade Antwork con un comando y autoriza con un comando de barra. Nada sale de la terminal, y en ningún momento hay una clave de API.',
      prerequisite: 'Requiere Claude Pro, Max, Team o una clave de API.',
      steps: [
        {
          title: 'Autoriza con /mcp',
          body: 'Escribe /mcp dentro de Claude Code y elige antwork. Abre una pantalla de consentimiento OAuth en el navegador; al aprobarla la conexión queda activa y el token se renueva solo.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a Claude Code que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Autorizas una vez y Antwork guarda y renueva ese token por ti.',
        },
        {
          title: 'Añade la skill (opcional)',
          body: 'La skill de Antwork de código abierto enseña al agente el orden correcto de herramientas: recuperar contexto, redactar y después programar o publicar como segundo paso explícito.',
        },
      ],
    },
  },
  cursor: {
    en: {
      lede: 'Cursor installs Antwork from a single click. It is the shortest setup of any client here — no command, no config file, no URL to copy.',
      steps: [
        {
          title: 'Click Add to Cursor',
          body: 'Cursor opens and asks you to confirm the install. There is nothing to paste: the server name and URL travel inside the link.',
        },
        {
          title: 'Authorize in the browser',
          body: 'The first Antwork tool call opens an OAuth consent screen. Approve it once and the token refreshes itself from then on.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask Cursor to connect your account and it returns a connect link per platform. Antwork holds and refreshes that token so publishing does not silently break weeks later.',
        },
      ],
    },
    es: {
      lede: 'Cursor instala Antwork con un solo clic. Es la configuración más corta de todos los clientes de aquí: sin comando, sin archivo de configuración y sin URL que copiar.',
      steps: [
        {
          title: 'Pulsa Añadir a Cursor',
          body: 'Cursor se abre y te pide confirmar la instalación. No hay nada que pegar: el nombre del servidor y la URL viajan dentro del enlace.',
        },
        {
          title: 'Autoriza en el navegador',
          body: 'La primera llamada a una herramienta de Antwork abre una pantalla de consentimiento OAuth. Apruébala una vez y a partir de ahí el token se renueva solo.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a Cursor que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Antwork guarda y renueva ese token para que la publicación no se rompa en silencio semanas después.',
        },
      ],
    },
  },
  vscode: {
    en: {
      lede: 'VS Code installs Antwork from a single click, or from its own MCP server gallery, straight into the Copilot chat MCP servers. The one thing that catches people is the extension it rides on.',
      prerequisite: 'MCP servers in VS Code run through GitHub Copilot, so the extension has to be installed and signed in.',
      steps: [
        {
          title: 'Click Add to VS Code, or install it from the gallery',
          body: 'VS Code opens and prompts you to confirm. The server name, URL and HTTP transport are all carried in the link, so nothing is typed. Antwork is also listed in VS Code\'s MCP server gallery: open the Extensions view, search @mcp antwork and click Install.',
        },
        {
          title: 'Authorize in the browser',
          body: 'The first tool call opens an OAuth consent screen. There is no API key to generate or store in your settings file.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask Copilot chat to connect your account and it returns a connect link per platform. Authorize once and Antwork keeps that token alive.',
        },
      ],
    },
    es: {
      lede: 'VS Code instala Antwork con un solo clic, o desde su propia galería de servidores MCP, directamente en los servidores MCP del chat de Copilot. Lo único que despista es la extensión sobre la que va.',
      prerequisite: 'Los servidores MCP en VS Code funcionan a través de GitHub Copilot, así que la extensión tiene que estar instalada y con sesión iniciada.',
      steps: [
        {
          title: 'Pulsa Añadir a VS Code, o instálalo desde la galería',
          body: 'VS Code se abre y te pide confirmar. El nombre del servidor, la URL y el transporte HTTP van dentro del enlace, así que no se escribe nada. Antwork también aparece en la galería de servidores MCP de VS Code: abre la vista de Extensiones, busca @mcp antwork y pulsa Instalar.',
        },
        {
          title: 'Autoriza en el navegador',
          body: 'La primera llamada a una herramienta abre una pantalla de consentimiento OAuth. No hay clave de API que generar ni que guardar en tu archivo de ajustes.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide al chat de Copilot que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Autorizas una vez y Antwork mantiene vivo ese token.',
        },
      ],
    },
  },
  codex: {
    en: {
      lede: 'Codex adds Antwork with one command, and the same line covers the Codex CLI, the IDE extension and the desktop app, because all three read one config file.',
      steps: [
        {
          title: 'Run the command',
          body: 'It adds Antwork over HTTP, then runs codex mcp login, which opens an OAuth consent screen in your browser. Approve it; there is no API key to paste into config.toml.',
        },
        {
          title: 'Connect the social account',
          body: 'Start codex and ask it to connect your account. It returns a connect link per platform; authorize once and Antwork keeps that token alive.',
        },
        {
          title: 'Draft, then publish as a second step',
          body: 'Drafting and publishing are separate tool calls. Codex writes first and only publishes when you say so.',
        },
      ],
    },
    es: {
      lede: 'Codex añade Antwork con un comando, y esa misma línea sirve para la CLI de Codex, la extensión del IDE y la app de escritorio, porque las tres leen un único archivo de configuración.',
      steps: [
        {
          title: 'Ejecuta el comando',
          body: 'Añade Antwork por HTTP y después ejecuta codex mcp login, que abre una pantalla de consentimiento OAuth en el navegador. Apruébala; no hay ninguna clave de API que pegar en config.toml.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Inicia codex y pídele que conecte tu cuenta. Te devuelve un enlace de conexión por plataforma; autorizas una vez y Antwork mantiene vivo ese token.',
        },
        {
          title: 'Redacta, y publica como segundo paso',
          body: 'Redactar y publicar son llamadas distintas. Codex escribe primero y solo publica cuando se lo dices.',
        },
      ],
    },
  },
  // Hermes Agent, from its docs only (hermes-agent.nousresearch.com, read
  // 2026-10-21: docs/reference/cli-commands, docs/user-guide/features/mcp). We
  // have not run the flow end to end, so nothing here describes its UI.
  hermes: {
    en: {
      lede: 'Hermes Agent connects to Antwork over MCP with a browser OAuth prompt. There is no API key to generate, copy, or paste into a config file.',
      steps: [
        {
          title: 'Approve in the browser',
          body: 'The first time Hermes connects, it opens your browser when it can and waits for the OAuth callback on a local port. Approve Antwork\'s consent screen and the connection is live.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask Hermes to connect your account and it gives you a connect link per platform. Authorize once and Antwork holds and refreshes that token for you.',
        },
        {
          title: 'If the browser did not open',
          body: `Or if the authorization expired, run hermes mcp login ${ANTWORK_MCP_NAME} from a fresh terminal. It runs the same OAuth flow again, outside any Hermes session.`,
        },
      ],
      faq: [
        {
          question: 'Do I need an API key?',
          answer: 'No. Hermes registers itself with Antwork and you sign in on Antwork\'s own consent page. Hermes keeps the token in ~/.hermes/mcp-tokens/, and you can revoke the connection any time from Settings, then Connected apps, in Antwork.',
        },
        {
          question: 'Can I add it in config.yaml instead?',
          answer: `Yes. Under mcp_servers, add an entry named ${ANTWORK_MCP_NAME} with url: "${ANTWORK_MCP_URL}" and auth: oauth, then run /reload-mcp or start a new session. If you edit the config from inside a running session, the reload has a 30-second timeout that can be too short for OAuth; run hermes mcp login ${ANTWORK_MCP_NAME} from a fresh terminal instead.`,
        },
        {
          question: 'How do I check it is connected?',
          answer: `Run hermes mcp test ${ANTWORK_MCP_NAME} to test the connection, or hermes mcp list to see every MCP server Hermes has configured.`,
        },
        {
          question: 'Will Hermes post anything without asking me?',
          answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, and scheduling or publishing is a separate, explicit step you ask for.',
        },
      ],
    },
    es: {
      lede: 'Hermes Agent se conecta a Antwork por MCP con una autorización OAuth en el navegador. No hay ninguna clave de API que generar, copiar ni pegar en un archivo de configuración.',
      steps: [
        {
          title: 'Autoriza en el navegador',
          body: 'La primera vez que Hermes se conecta, abre el navegador cuando puede y espera la respuesta de OAuth en un puerto local. Acepta la pantalla de consentimiento de Antwork y la conexión queda activa.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a Hermes que conecte tu cuenta y te da un enlace de conexión por plataforma. Autorizas una vez y Antwork guarda y renueva ese token por ti.',
        },
        {
          title: 'Si el navegador no se abrió',
          body: `O si la autorización ha caducado, ejecuta hermes mcp login ${ANTWORK_MCP_NAME} desde una terminal nueva. Repite el mismo proceso de OAuth, fuera de cualquier sesión de Hermes.`,
        },
      ],
      faq: [
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Hermes se registra en Antwork y tú inicias sesión en la propia página de consentimiento de Antwork. Hermes guarda el token en ~/.hermes/mcp-tokens/, y puedes revocar la conexión cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
        {
          question: '¿Puedo añadirlo en config.yaml?',
          answer: `Sí. En mcp_servers, añade una entrada llamada ${ANTWORK_MCP_NAME} con url: "${ANTWORK_MCP_URL}" y auth: oauth, y después ejecuta /reload-mcp o abre una sesión nueva. Si editas la configuración desde una sesión abierta, la recarga tiene un límite de 30 segundos que puede quedarse corto para OAuth; en ese caso ejecuta hermes mcp login ${ANTWORK_MCP_NAME} desde una terminal nueva.`,
        },
        {
          question: '¿Cómo compruebo que está conectado?',
          answer: `Ejecuta hermes mcp test ${ANTWORK_MCP_NAME} para probar la conexión, o hermes mcp list para ver todos los servidores MCP que Hermes tiene configurados.`,
        },
        {
          question: '¿Publicará Hermes algo sin preguntarme?',
          answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, y programar o publicar es un paso aparte y explícito que tú pides.',
        },
      ],
    },
  },
  // Grok, from xAI's docs only (https://docs.x.ai/grok/connectors, read
  // 2026-10-21). They do not say how a custom connector authenticates, which
  // transports it speaks, where else it works beyond grok.com, or whether a
  // tool call asks first, so nothing here claims any of that. Not yet run end
  // to end by us.
  grok: {
    en: {
      lede: 'Grok connects to Antwork as a custom connector at grok.com: one URL, then a sign-in on Antwork\'s consent page. There is no API key to generate, copy, or paste.',
      steps: [
        {
          title: 'Open Grok\'s connectors',
          body: 'Go to grok.com/connectors and click New Connector, then Custom.',
        },
        {
          title: 'Paste the server URL',
          body: `Enter ${ANTWORK_MCP_URL} as the MCP server URL. Antwork asks you to sign in and approve the connection, and Grok then makes Antwork's tools available in your conversations.`,
        },
        {
          title: 'Connect the social account',
          body: 'Ask Grok to connect your account and it gives you a connect link per platform. Authorize once and Antwork holds and refreshes that token for you.',
        },
      ],
      faq: [
        {
          question: 'Is this the same as Grok Bot?',
          answer: "No. This page is Grok on grok.com, where you add Antwork under Connectors. Grok Bot is xAI's separate agent with its own cloud computer, and it takes Antwork by URL in its chat: see /automate/grok-bot.",
        },
        {
          question: 'Where do I add it?',
          answer: 'At grok.com/connectors: click New Connector, then Custom, and enter the URL. Grok then makes Antwork\'s tools available in your conversations, the same way as its built-in and catalog connectors.',
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. You sign in on Antwork\'s own consent page, and you can revoke the connection any time from Settings, then Connected apps, in Antwork.',
        },
        {
          question: 'I\'m on Grok Business or Enterprise. What changes?',
          answer: 'A team admin has to provision the connector in the cloud console first. Once they have, members can use it.',
        },
        {
          question: 'Will Grok post anything without asking me?',
          answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, and scheduling or publishing is a separate, explicit step you ask for.',
        },
      ],
    },
    es: {
      lede: 'Grok se conecta a Antwork como conector personalizado en grok.com: una URL y después un inicio de sesión en la página de consentimiento de Antwork. No hay ninguna clave de API que generar, copiar ni pegar.',
      steps: [
        {
          title: 'Abre los conectores de Grok',
          body: 'Ve a grok.com/connectors y pulsa New Connector, luego Custom.',
        },
        {
          title: 'Pega la URL del servidor',
          body: `Introduce ${ANTWORK_MCP_URL} como URL del servidor MCP. Antwork te pide que inicies sesión y apruebes la conexión, y Grok pone las herramientas de Antwork a tu disposición en tus conversaciones.`,
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a Grok que conecte tu cuenta y te da un enlace de conexión por plataforma. Autorizas una vez y Antwork guarda y renueva ese token por ti.',
        },
      ],
      faq: [
        {
          question: '¿Es lo mismo que Grok Bot?',
          answer: 'No. Esta página es Grok en grok.com, donde añades Antwork en Conectores. Grok Bot es el agente aparte de xAI con su propio ordenador en la nube, y acepta Antwork por URL en su chat: mira /automate/grok-bot.',
        },
        {
          question: '¿Dónde lo añado?',
          answer: 'En grok.com/connectors: pulsa New Connector, luego Custom, e introduce la URL. Grok pone entonces las herramientas de Antwork a tu disposición en tus conversaciones, igual que sus conectores integrados y de catálogo.',
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Inicias sesión en la propia página de consentimiento de Antwork, y puedes revocar la conexión cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
        {
          question: 'Uso Grok Business o Enterprise. ¿Qué cambia?',
          answer: 'Un administrador del equipo tiene que dar de alta el conector en la consola de la nube primero. Una vez hecho, los miembros pueden usarlo.',
        },
        {
          question: '¿Publicará Grok algo sin preguntarme?',
          answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, y programar o publicar es un paso aparte y explícito que tú pides.',
        },
      ],
    },
  },
  // Meta Muse, launched 2026-09-08 (US), 2026-09-18 (Canada). Meta publishes
  // no connector docs; this follows third-party guides read 2026-10-21
  // (anythingmcp.com/guides/clients/muse, Postiz's Muse guide): a remote
  // custom connector added from a chat message or Settings > Connectors, then
  // an OAuth sign-in link. Nothing here claims more than that, and the flow
  // has not been run end to end by us.
  muse: {
    en: {
      lede: 'Meta Muse connects to Antwork as a custom connector: you give it one URL, Muse sends you a sign-in link, and you approve the connection on Antwork\'s own page. There is no API key to generate, copy, or paste.',
      steps: [
        {
          title: 'Give Muse the URL',
          body: `In Muse, on the app, the web or WhatsApp, send "Add my Antwork connector: ${ANTWORK_MCP_URL}". If your Muse has Settings, then Connectors, Add custom connector takes the same URL.`,
        },
        {
          title: 'Sign in to Antwork',
          body: 'Muse replies with a sign-in link. Open it, sign in to Antwork and approve the connection, and Muse can use Antwork in your chats.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask Muse to connect your account and it gives you a connect link per platform. Authorize once and Antwork holds and refreshes that token for you.',
        },
      ],
      faq: [
        {
          question: 'Where is Muse available?',
          answer: 'Meta offers Muse in the US and Canada so far, on the app, the web and WhatsApp. Antwork works wherever your Muse does.',
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. You sign in on Antwork\'s own consent page, and you can revoke the connection any time from Settings, then Connected apps, in Antwork.',
        },
        {
          question: 'Why a custom connector?',
          answer: 'Muse reaches outside services through connectors, and Antwork is a remote MCP server on a public HTTPS address, which is what a custom connector needs. Muse runs in Meta\'s cloud, so it connects to Antwork from there, not from your phone.',
        },
        {
          question: 'Will Muse post anything without asking me?',
          answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, and scheduling or publishing is a separate, explicit step you ask for.',
        },
      ],
    },
    es: {
      lede: 'Meta Muse se conecta a Antwork como conector personalizado: le das una URL, Muse te envía un enlace de inicio de sesión y apruebas la conexión en la propia página de Antwork. No hay ninguna clave de API que generar, copiar ni pegar.',
      steps: [
        {
          title: 'Dale la URL a Muse',
          body: `En Muse, en la app, la web o WhatsApp, envía "Add my Antwork connector: ${ANTWORK_MCP_URL}". Si tu Muse tiene Ajustes, luego Conectores, Add custom connector acepta la misma URL.`,
        },
        {
          title: 'Inicia sesión en Antwork',
          body: 'Muse te responde con un enlace de inicio de sesión. Ábrelo, inicia sesión en Antwork y aprueba la conexión, y Muse podrá usar Antwork en tus chats.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a Muse que conecte tu cuenta y te da un enlace de conexión por plataforma. Autorizas una vez y Antwork guarda y renueva ese token por ti.',
        },
      ],
      faq: [
        {
          question: '¿Dónde está disponible Muse?',
          answer: 'Por ahora Meta ofrece Muse en Estados Unidos y Canadá, en la app, la web y WhatsApp. Antwork funciona allí donde funcione tu Muse.',
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Inicias sesión en la propia página de consentimiento de Antwork, y puedes revocar la conexión cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
        {
          question: '¿Por qué un conector personalizado?',
          answer: 'Muse llega a servicios externos mediante conectores, y Antwork es un servidor MCP remoto en una dirección HTTPS pública, que es lo que necesita un conector personalizado. Muse se ejecuta en la nube de Meta, así que se conecta a Antwork desde allí, no desde tu móvil.',
        },
        {
          question: '¿Publicará Muse algo sin preguntarme?',
          answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, y programar o publicar es un paso aparte y explícito que tú pides.',
        },
      ],
    },
  },
  // Claude Duet, Anthropic's proactive agent (research preview 2026-10-21:
  // waitlist, US Pro and Max, web and iOS, Claude Opus 5.5). It carries over
  // the memory, skills and connected apps of the Claude account and runs in
  // Anthropic's cloud (MacRumors, Computerworld, Pulse2, 2026-10-21). So the
  // setup is claude.ai's custom connector, and nothing here claims Duet does
  // more with it than use it: Anthropic has published no Duet connector notes
  // and we have not run it end to end in Duet.
  'claude-duet': {
    en: {
      lede: 'Claude Duet uses the connectors on your Claude account, so you add Antwork once at claude.ai as a custom connector, approve it on Antwork\'s own page, and Duet can draft, schedule and publish your posts. There is no API key to generate, copy, or paste.',
      prerequisite: 'Duet is a research preview for Claude Pro and Max in the US, with access from a waitlist.',
      steps: [
        {
          title: 'Add Antwork to Claude',
          body: `At claude.ai, open Customize, then Connectors, then Add, then Add custom connector. Name it Antwork and paste ${ANTWORK_MCP_URL}.`,
        },
        {
          title: 'Sign in to Antwork',
          body: 'Claude opens Antwork\'s consent page. Sign in and approve. Duet takes the connectors of the Claude account it runs on, so there is no second setup inside Duet.',
        },
        {
          title: 'Give Duet the routine',
          body: 'Ask Duet to check how yesterday\'s posts did and draft today\'s for your accounts. Drafts wait in Antwork until you approve publishing or scheduling them.',
        },
      ],
      faq: [
        {
          question: 'What is Claude Duet?',
          answer: 'Anthropic\'s proactive agent, launched on October 21, 2026. It briefs you each morning, keeps watching your connected apps during the day, and prepares next steps for you to approve. It runs on Claude Opus 5.5 in Anthropic\'s cloud.',
        },
        {
          question: 'Do I set Antwork up inside Duet?',
          answer: 'No. Duet carries over the connected apps of your Claude account, so the custom connector you add at claude.ai is the one it uses. The same connection also works in a normal Claude chat.',
        },
        {
          question: 'Who can use Duet?',
          answer: 'For now, Claude Pro and Max subscribers in the US who have come off the waitlist. Team and Enterprise plans are not part of the preview. Antwork itself works on every Claude plan, Free included.',
        },
        {
          question: 'Will Duet post anything without asking me?',
          answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, scheduling or publishing is a separate step you ask for, and Duet asks for approval before acting for you.',
        },
      ],
      seeAlso: { before: 'Just chatting with Claude, not running Duet? ', label: 'Claude', client: 'claude-desktop', after: ' uses the same connector.' },
    },
    es: {
      lede: 'Claude Duet usa los conectores de tu cuenta de Claude, así que añades Antwork una vez en claude.ai como conector personalizado, lo apruebas en la propia página de Antwork y Duet puede redactar, programar y publicar tus publicaciones. No hay ninguna clave de API que generar, copiar ni pegar.',
      prerequisite: 'Duet es una versión preliminar para Claude Pro y Max en Estados Unidos, con acceso por lista de espera.',
      steps: [
        {
          title: 'Añade Antwork a Claude',
          body: `En claude.ai, abre Customize, luego Connectors, luego Add y Add custom connector. Llámalo Antwork y pega ${ANTWORK_MCP_URL}.`,
        },
        {
          title: 'Inicia sesión en Antwork',
          body: 'Claude abre la página de consentimiento de Antwork. Inicia sesión y aprueba. Duet toma los conectores de la cuenta de Claude en la que funciona, así que no hay una segunda configuración dentro de Duet.',
        },
        {
          title: 'Dale la rutina a Duet',
          body: 'Pídele a Duet que revise cómo fueron las publicaciones de ayer y redacte las de hoy para tus cuentas. Los borradores esperan en Antwork hasta que apruebas publicarlos o programarlos.',
        },
      ],
      faq: [
        {
          question: '¿Qué es Claude Duet?',
          answer: 'El agente proactivo de Anthropic, lanzado el 21 de octubre de 2026. Te prepara un resumen cada mañana, vigila tus apps conectadas durante el día y prepara los siguientes pasos para que los apruebes. Funciona con Claude Opus 5.5 en la nube de Anthropic.',
        },
        {
          question: '¿Configuro Antwork dentro de Duet?',
          answer: 'No. Duet hereda las apps conectadas de tu cuenta de Claude, así que el conector personalizado que añades en claude.ai es el que usa. La misma conexión funciona también en un chat normal de Claude.',
        },
        {
          question: '¿Quién puede usar Duet?',
          answer: 'Por ahora, los suscriptores de Claude Pro y Max en Estados Unidos que han salido de la lista de espera. Los planes Team y Enterprise no forman parte de la versión preliminar. Antwork funciona en todos los planes de Claude, incluido el gratuito.',
        },
        {
          question: '¿Publicará Duet algo sin preguntarme?',
          answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, programar o publicar es un paso aparte que tú pides, y Duet pide tu aprobación antes de actuar por ti.',
        },
      ],
      seeAlso: { before: '¿Solo chateas con Claude, sin Duet? ', label: 'Claude', client: 'claude-desktop', after: ' usa el mismo conector.' },
    },
  },
  // Grok Bot, xAI's cloud agent (beta 2026-08-11, with Cursor). Run end to end
  // by us on 2026-10-24: sent the server URL in chat, it checked its plugin
  // catalog ("Antwork isn't in the catalog"), offered "Add Antwork as a
  // connector?", and its sign-in card opened Antwork's consent page. It then
  // listed the workspace's accounts and pulled 30 days of performance. xAI's
  // Grok Bot docs (docs.x.ai/grok-bot) do not mention custom connectors, and
  // @bot tagging on X is unavailable in the EU, UK, Australia and EEA.
  'grok-bot': {
    en: {
      lede: 'Antwork is in Grok Bot\'s connector catalog: ask it to connect Antwork, click Connect on the card it shows, and approve the connection on Antwork\'s own page. There is no URL to paste and no API key to generate.',
      steps: [
        {
          title: 'Ask Grok Bot to connect Antwork',
          body: `In your Grok Bot chat, say "Connect Antwork". It finds Antwork in its catalog; if it offers several schedulers, pick Antwork. If it doesn't find it, send "Connect Antwork: ${ANTWORK_MCP_URL}" instead.`,
        },
        {
          title: 'Sign in to Antwork',
          body: 'Grok Bot shows a card named antwork-skills. Click Connect, sign in to Antwork and approve the connection. The consent screen says Grok Bot or Cursor, because Grok Bot connects through Cursor.',
        },
        {
          title: 'Ask for a post',
          body: 'It reads the accounts connected to your workspace and drafts in each one\'s voice. Ask it to connect a new account and it gives you a connect link per platform.',
        },
      ],
      faq: [
        {
          question: 'Does Grok Bot have connectors or plugins?',
          answer: 'Both. Its Connect apps catalog lists plugins, Antwork among them, and it also adds a custom connector when you give it a server URL.',
        },
        {
          question: 'Is Grok Bot the same as Grok?',
          answer: 'No. Grok is the chat on grok.com, where you add Antwork under Connectors. Grok Bot is xAI\'s agent that works on its own cloud computer and keeps going while you are away. Both work with Antwork.',
        },
        {
          question: 'Why does the consent screen mention Cursor?',
          answer: 'Grok Bot is built with Cursor and signs in through Cursor\'s cloud agents, so it introduces itself to Antwork as Cursor. The screen names both so you know it is the right request.',
        },
        {
          question: 'Will Grok Bot post anything without asking me?',
          answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, scheduling or publishing is a separate step you ask for, and Grok Bot asks before making changes.',
        },
      ],
    },
    es: {
      lede: 'Antwork está en el catálogo de conectores de Grok Bot: pídele que conecte Antwork, pulsa Connect en la tarjeta que te muestra y aprueba la conexión en la propia página de Antwork. No hay URL que pegar ni clave de API que generar.',
      steps: [
        {
          title: 'Pídele a Grok Bot que conecte Antwork',
          body: `En tu chat de Grok Bot, di "Connect Antwork". Encuentra Antwork en su catálogo; si te ofrece varios programadores, elige Antwork. Si no lo encuentra, envía "Connect Antwork: ${ANTWORK_MCP_URL}".`,
        },
        {
          title: 'Inicia sesión en Antwork',
          body: 'Grok Bot te muestra una tarjeta llamada antwork-skills. Pulsa Connect, inicia sesión en Antwork y aprueba la conexión. La pantalla de consentimiento dice Grok Bot o Cursor, porque Grok Bot se conecta a través de Cursor.',
        },
        {
          title: 'Pídele una publicación',
          body: 'Lee las cuentas conectadas a tu espacio de trabajo y redacta con el tono de cada una. Si le pides conectar una cuenta nueva, te da un enlace de conexión por plataforma.',
        },
      ],
      faq: [
        {
          question: '¿Grok Bot tiene conectores o plugins?',
          answer: 'Las dos cosas. Su catálogo Connect apps lista plugins, entre ellos Antwork, y además añade un conector personalizado cuando le das la URL de un servidor.',
        },
        {
          question: '¿Grok Bot es lo mismo que Grok?',
          answer: 'No. Grok es el chat de grok.com, donde añades Antwork en Conectores. Grok Bot es el agente de xAI que trabaja en su propio ordenador en la nube y sigue mientras no estás. Los dos funcionan con Antwork.',
        },
        {
          question: '¿Por qué la pantalla de consentimiento menciona Cursor?',
          answer: 'Grok Bot está hecho con Cursor e inicia sesión a través de los agentes en la nube de Cursor, así que se presenta ante Antwork como Cursor. La pantalla nombra a los dos para que sepas que es la solicitud correcta.',
        },
        {
          question: '¿Publicará Grok Bot algo sin preguntarme?',
          answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, programar o publicar es un paso aparte que tú pides, y Grok Bot pregunta antes de hacer cambios.',
        },
      ],
    },
  },
  // OpenAI dots, ChatGPT's always-on agents (openai.com/index/introducing-dots/,
  // 2026-09-29). Not run in a live dot yet (no Pro or Business Premium account,
  // 2026-10-31), so nothing here goes past OpenAI's documentation as quoted in
  // its dots help pages: a dot uses "supported plugins installed and enabled
  // for your account"; scheduled work lives in its Scheduled tab; Custom Rules
  // set act / act when told / ask first / hand off; asking for drafts "doesn't
  // give it permission to send them". Nothing documents a developer-mode
  // connector reaching a dot, so the official plugin is the only route named.
  'openai-dots': {
    en: {
      lede: 'Dots are ChatGPT\'s always-on agents, and a dot uses the plugins installed in your ChatGPT account. Install Antwork\'s official ChatGPT plugin once and your dot can draft posts in each account\'s voice, queue them in your posting slots and tell you how they did, on a schedule you set.',
      setupMessages: 'aiNative.mcpInstall.openaiDots',
      steps: [],
      faq: [
        {
          question: 'What is an OpenAI dot?',
          answer: 'Dots are proactive assistants inside ChatGPT that OpenAI launched on 29 September 2026. A dot keeps working on a job between conversations and can run on a schedule, using the plugins installed in your ChatGPT account.',
        },
        {
          question: 'Do I need to set up Antwork again for my dot?',
          answer: 'No. A dot uses the plugins already installed and enabled for your ChatGPT account. If Antwork works in your ChatGPT chats, check it is enabled under Plugins and your dot can use it.',
        },
        {
          question: 'Can I connect Antwork to a dot with a server URL instead?',
          answer: 'Use the plugin. OpenAI documents that dots use installed plugins and does not say a connector added by URL in developer mode reaches a dot. Antwork is an official ChatGPT plugin, so there is nothing to paste.',
        },
        {
          question: 'What can my dot do with Antwork on a schedule?',
          answer: 'Recurring jobs like a Monday batch of drafts that goes into your next free posting slots once you approve it, a morning check for posts that failed, or a Friday recap comparing the week with the last one.',
        },
        {
          question: 'Will my dot publish without asking me?',
          answer: 'Drafting never publishes in Antwork: scheduling or publishing is a separate step. How much your dot asks first is set by its Custom Rules in ChatGPT; start with ask first. TikTok\'s audience settings are always confirmed by you, with one "post with your usual settings?" question.',
        },
      ],
      seeAlso: { before: 'Just chatting in ChatGPT, without a dot? ', label: 'ChatGPT', client: 'chatgpt', after: ' uses the same plugin.' },
    },
    es: {
      lede: 'Los dots son los agentes siempre activos de ChatGPT, y un dot usa los plugins instalados en tu cuenta de ChatGPT. Instala una vez el plugin oficial de Antwork en ChatGPT y tu dot podrá redactar publicaciones con la voz de cada cuenta, colocarlas en tus franjas de publicación y contarte cómo han ido, con la frecuencia que tú elijas.',
      setupMessages: 'aiNative.mcpInstall.openaiDots',
      steps: [],
      faq: [
        {
          question: '¿Qué es un dot de OpenAI?',
          answer: 'Los dots son asistentes proactivos dentro de ChatGPT que OpenAI lanzó el 29 de septiembre de 2026. Un dot sigue trabajando en una tarea entre conversaciones y puede ejecutarse con horario, usando los plugins instalados en tu cuenta de ChatGPT.',
        },
        {
          question: '¿Tengo que configurar Antwork otra vez para mi dot?',
          answer: 'No. Un dot usa los plugins ya instalados y activados en tu cuenta de ChatGPT. Si Antwork funciona en tus chats de ChatGPT, comprueba que está activado en Plugins y tu dot podrá usarlo.',
        },
        {
          question: '¿Puedo conectar Antwork a un dot con una URL de servidor?',
          answer: 'Usa el plugin. OpenAI documenta que los dots usan los plugins instalados y no dice que un conector añadido por URL en modo desarrollador llegue a un dot. Antwork es un plugin oficial de ChatGPT, así que no hay nada que pegar.',
        },
        {
          question: '¿Qué puede hacer mi dot con Antwork de forma programada?',
          answer: 'Trabajos recurrentes como un lote de borradores cada lunes que va a tus próximas franjas libres cuando lo apruebas, una revisión cada mañana de las publicaciones que fallaron o un resumen cada viernes que compara la semana con la anterior.',
        },
        {
          question: '¿Publicará mi dot sin preguntarme?',
          answer: 'Redactar nunca publica en Antwork: programar o publicar es un paso aparte. Cuánto pregunta tu dot antes depende de sus reglas personalizadas en ChatGPT; empieza con preguntar antes. Los ajustes de audiencia de TikTok siempre los confirmas tú, con una sola pregunta: "¿publico con tus ajustes de siempre?".',
        },
      ],
      seeAlso: { before: '¿Solo chateas en ChatGPT, sin un dot? ', label: 'ChatGPT', client: 'chatgpt', after: ' usa el mismo plugin.' },
    },
  },
  // n8n: the OAuth path was run end to end by us on 2026-10-26 (self-hosted
  // n8n, MCP Client node, DCR on): Server URL https://api.antwork.io, then
  // Connect, consent, list_social_accounts, create_post (draft), delete_post.
  // Save before Connect fails with "OAuth url is not a valid URL". The rest
  // is from its docs and the node source. Field labels are the MCP Client Tool node's own
  // (McpClientTool.node.ts in github.com/n8n-io/n8n, defaultVersion 1.4):
  // Endpoint, Server Transport "HTTP Streamable", Authentication "MCP OAuth2"
  // or "Bearer Auth", Tools to Include "Selected". The MCP OAuth2 credential's
  // "Use Dynamic Client Registration" is on by default
  // (docs.n8n.io/integrations/builtin/credentials/mcp/). The docs page for the
  // node still shows the v1 "SSE Endpoint" field
  // (docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolmcp/).
  n8n: {
    en: {
      lede: 'n8n reaches Antwork through its MCP Client Tool, attached to an AI Agent node. The agent reads each account\'s recent posts and saves drafts in that voice. Workflows create drafts only; publishing stays your step in Antwork, or one click in Slack with the importable template.',
      steps: [
        {
          title: 'Add the MCP Client Tool',
          body: `On your AI Agent node, add an MCP Client Tool. Paste ${ANTWORK_MCP_URL} into Endpoint and set Server Transport to HTTP Streamable.`,
        },
        {
          title: 'Sign in with MCP OAuth2',
          body: 'Set Authentication to MCP OAuth2 and create a credential: keep Use Dynamic Client Registration on, enter https://api.antwork.io as Server URL, then click Connect (not Save; n8n fills the rest during Connect). Sign in to Antwork and approve n8n. n8n registers itself, so there is no client ID to create.',
        },
        {
          title: 'Give the agent drafting tools only',
          body: 'Set Tools to Include to Selected and pick get_post_context and create_post. The agent can then read and draft, and cannot schedule or publish. You review and publish the drafts in Antwork.',
        },
      ],
      faq: [
        {
          question: 'Is there a workflow I can import?',
          answer: 'Yes: antwork.io/templates/n8n/rss-to-antwork-drafts.json. Import it into n8n and every new article in your RSS feed becomes one draft per social account, each in that account\'s voice, with the article image attached. The drafts go to Slack for approval, and only an approved set is scheduled. Set the feed URL, your accounts and posting hour, a chat model, Slack, and one Bearer credential with an Antwork API key.',
        },
        {
          question: 'Can it run unattended without the OAuth sign-in?',
          answer: `Yes. Create an API key in Antwork under Settings, then Developer, and set the node's Authentication to Bearer Auth with that key as the Bearer Token. Antwork's server at ${ANTWORK_MCP_URL} accepts the key as a Bearer token. A key reaches everything your account reaches, so keep Tools to Include limited to the drafting tools.`,
        },
        {
          question: 'Will the workflow publish anything?',
          answer: 'Not unless you build it to. create_post saves a draft, and only schedule_post or publish_post sends one. Leave those two out of Tools to Include and the workflow can only draft; you publish from Antwork. If you do want a workflow to publish, add publish_post on purpose, knowing every run then posts. The importable template keeps the agent to drafting and schedules only the set you approve in Slack.',
        },
        {
          question: 'Which chat model does the agent need?',
          answer: 'Any model n8n can attach to an AI Agent node. Antwork does not write the posts; the model does, from the recent posts get_post_context returns for that account.',
        },
      ],
    },
    es: {
      lede: 'n8n llega a Antwork con su MCP Client Tool, conectado a un nodo AI Agent. El agente lee las publicaciones recientes de cada cuenta y guarda borradores con ese tono. Los flujos solo crean borradores; publicar sigue siendo un paso tuyo en Antwork, o un clic en Slack con la plantilla importable.',
      steps: [
        {
          title: 'Añade el MCP Client Tool',
          body: `En tu nodo AI Agent, añade un MCP Client Tool. Pega ${ANTWORK_MCP_URL} en Endpoint y elige HTTP Streamable en Server Transport.`,
        },
        {
          title: 'Inicia sesión con MCP OAuth2',
          body: 'En Authentication elige MCP OAuth2 y crea una credencial: deja activado Use Dynamic Client Registration, pon https://api.antwork.io en Server URL y pulsa Connect (no Save; n8n completa el resto al conectar). Inicia sesión en Antwork y aprueba n8n. n8n se registra solo, así que no hay ningún client ID que crear.',
        },
        {
          title: 'Dale al agente solo herramientas de borrador',
          body: 'En Tools to Include elige Selected y marca get_post_context y create_post. El agente puede leer y redactar, pero no programar ni publicar. Tú revisas y publicas los borradores en Antwork.',
        },
      ],
      faq: [
        {
          question: '¿Hay un flujo que pueda importar?',
          answer: 'Sí: antwork.io/templates/n8n/rss-to-antwork-drafts.json. Impórtalo en n8n y cada artículo nuevo de tu feed RSS se convierte en un borrador por cuenta social, cada uno con la voz de esa cuenta y la imagen del artículo. Los borradores llegan a Slack para que los apruebes, y solo se programa lo que apruebas. Configura la URL del feed, tus cuentas y la hora de publicación, un modelo de chat, Slack y una credencial Bearer con una clave de API de Antwork.',
        },
        {
          question: '¿Puede funcionar sin supervisión y sin el inicio de sesión OAuth?',
          answer: `Sí. Crea una clave de API en Antwork en Ajustes, luego Desarrollador, y en Authentication del nodo elige Bearer Auth con esa clave como Bearer Token. El servidor de Antwork en ${ANTWORK_MCP_URL} acepta la clave como token Bearer. Una clave llega a todo lo que llega tu cuenta, así que deja Tools to Include limitado a las herramientas de borrador.`,
        },
        {
          question: '¿Publicará algo el flujo?',
          answer: 'No, salvo que lo construyas para eso. create_post guarda un borrador, y solo schedule_post o publish_post lo envían. Deja esas dos fuera de Tools to Include y el flujo solo podrá redactar; tú publicas desde Antwork. Si quieres que un flujo publique, añade publish_post a propósito, sabiendo que cada ejecución publicará. La plantilla importable deja al agente solo redactar y programa únicamente lo que apruebas en Slack.',
        },
        {
          question: '¿Qué modelo de chat necesita el agente?',
          answer: 'Cualquier modelo que n8n pueda conectar a un nodo AI Agent. Antwork no escribe las publicaciones; las escribe el modelo, a partir de las publicaciones recientes que get_post_context devuelve para esa cuenta.',
        },
      ],
    },
  },
  // Make, from its MCP Client app docs only (apps.make.com/mcp-client, read
  // 2026-10-24; open beta): a connection with MCP Server "+ New MCP Server",
  // URL, and "API Key / Access token"; modules "Call a tool" (Tool Name,
  // Arguments) and "Execute an action with AI" (Tools, Task). Run end to end
  // on prd 2026-10-26: with an Antwork API key in API Key / Access token, Call
  // a tool listed the tools and ran list_social_accounts. With the field blank
  // Make signs in over OAuth instead: it registers, the user allows it, our
  // token endpoint answers 200, and Make still reports "OAuth flow incomplete:
  // Access token is missing" and never calls /mcp. So the key is required.
  make: {
    en: {
      lede: 'Make reaches Antwork through its MCP Client app, authenticated with an Antwork API key. A scenario can read an account\'s recent posts and save drafts. Scenarios create drafts only; publishing stays your step in Antwork.',
      steps: [
        {
          title: 'Create an Antwork API key',
          body: 'In Antwork, open Settings, then Developer, and create a key named after the scenario. Copy it now: it is shown once.',
        },
        {
          title: 'Create the MCP Client connection',
          body: `In your scenario, add an MCP Client module and click Create a connection. In MCP Server pick + New MCP Server, paste ${ANTWORK_MCP_URL} into URL and your key into API Key / Access token, then Save. Leave the key out and Make starts a sign-in it does not finish.`,
        },
        {
          title: 'Save drafts with Call a tool',
          body: 'Use the Call a tool module with create_post, mapping the text from earlier modules. Each run saves a draft; you review and publish it in Antwork.',
        },
      ],
      faq: [
        {
          question: 'Which module should I use?',
          answer: 'Call a tool runs one Antwork tool with the arguments you map, so the scenario does exactly what you built: create_post for a draft, get_post_context to read an account first. Execute an action with AI lets a model choose the tools; if you use it, select only get_post_context and create_post under Tools.',
        },
        {
          question: 'Where do I get the account_id for create_post?',
          answer: 'Run Call a tool once with list_social_accounts or get_post_context. Each account in the result has its id, which you then map into create_post.',
        },
        {
          question: 'Will the scenario publish anything?',
          answer: 'Not unless you build it to. create_post saves a draft, and only schedule_post or publish_post sends one. Leave those out and the scenario can only draft; you publish from Antwork. A key reaches everything your account reaches, so name it after the scenario and revoke it in Antwork if you stop using it.',
        },
        {
          question: 'Is the MCP Client app available on my Make plan?',
          answer: 'Make lists the MCP Client app as an open beta, and says its functionality and pricing may change. Check your plan in Make before building on it.',
        },
      ],
    },
    es: {
      lede: 'Make llega a Antwork con su app MCP Client, autenticada con una clave de API de Antwork. Un escenario puede leer las publicaciones recientes de una cuenta y guardar borradores. Los escenarios solo crean borradores; publicar sigue siendo un paso tuyo en Antwork.',
      steps: [
        {
          title: 'Crea una clave de API de Antwork',
          body: 'En Antwork, abre Ajustes, luego Desarrollador, y crea una clave con el nombre del escenario. Cópiala ya: solo se muestra una vez.',
        },
        {
          title: 'Crea la conexión de MCP Client',
          body: `En tu escenario, añade un módulo MCP Client y pulsa Create a connection. En MCP Server elige + New MCP Server, pega ${ANTWORK_MCP_URL} en URL y tu clave en API Key / Access token, y pulsa Save. Sin la clave, Make abre un inicio de sesión que no llega a completar.`,
        },
        {
          title: 'Guarda borradores con Call a tool',
          body: 'Usa el módulo Call a tool con create_post y mapea el texto desde módulos anteriores. Cada ejecución guarda un borrador; tú lo revisas y lo publicas en Antwork.',
        },
      ],
      faq: [
        {
          question: '¿Qué módulo uso?',
          answer: 'Call a tool ejecuta una herramienta de Antwork con los argumentos que mapeas, así que el escenario hace exactamente lo que construiste: create_post para un borrador, get_post_context para leer antes una cuenta. Execute an action with AI deja que un modelo elija las herramientas; si lo usas, marca solo get_post_context y create_post en Tools.',
        },
        {
          question: '¿De dónde saco el account_id para create_post?',
          answer: 'Ejecuta una vez Call a tool con list_social_accounts o get_post_context. Cada cuenta del resultado trae su id, que después mapeas en create_post.',
        },
        {
          question: '¿Publicará algo el escenario?',
          answer: 'No, salvo que lo construyas para eso. create_post guarda un borrador, y solo schedule_post o publish_post lo envían. Déjalas fuera y el escenario solo podrá redactar; tú publicas desde Antwork. Una clave llega a todo lo que llega tu cuenta, así que ponle el nombre del escenario y revócala en Antwork si dejas de usarlo.',
        },
        {
          question: '¿Está la app MCP Client en mi plan de Make?',
          answer: 'Make presenta la app MCP Client como beta abierta y avisa de que su funcionamiento y su precio pueden cambiar. Comprueba tu plan en Make antes de construir sobre ella.',
        },
      ],
    },
  },
  // Perplexity, from its help center (connectors read 2026-10-24, plugins
  // 2026-11-28) and the Plugins page's Add custom menu as seen on 2026-11-28,
  // not yet run end to end by us. Sources and the connector flow are beside
  // its entry in mcp-install.ts. The main path is the plugin (#3562): the
  // connector plus the workflow skills, from polynode-co/antwork-skills
  // (src/lib/perplexity-plugin.ts); the plain connector is the fallback.
  perplexity: {
    en: {
      metaTitle: 'Perplexity MCP Server and Plugin for Social Media | Antwork',
      heroPrefix: 'Antwork MCP plugin for',
      pluginDownload: {
        href: PERPLEXITY_PLUGIN_DOWNLOAD_PATH,
        label: 'Download the Perplexity plugin',
        caption: 'Then upload it in Perplexity: Plugins, Add custom, Upload plugin or skill.',
      },
      lede: 'The Antwork plugin for Perplexity brings Antwork\'s MCP server and its workflow skills: content calendars, repurposing, campaigns, post ideas, analytics and audits. Upload one file on Perplexity\'s Plugins page, then sign in on Antwork\'s consent page. There is no API key to generate, copy, or paste.',
      steps: [
        {
          title: 'Download the plugin',
          body: 'Download antwork-perplexity-plugin.zip and keep it zipped. It holds the Antwork connector and one skill per workflow.',
          link: { href: PERPLEXITY_PLUGIN_DOWNLOAD_PATH, label: 'Download the ZIP' },
        },
        {
          title: 'Upload it to Perplexity',
          body: 'Open Plugins in Perplexity (perplexity.ai/computer/plugins), click Add custom, then Upload plugin or skill. Drop the ZIP in and click Submit.',
        },
        {
          title: 'Connect and sign in',
          body: 'Open the Antwork plugin and click Connect. Antwork asks you to sign in and approve the connection. Then ask Perplexity to connect your accounts, and it gives you a connect link per platform.',
        },
      ],
      prerequisite: 'Plugins with skills need a Perplexity plan that includes Computer. Without one, add Antwork as a custom connector, below.',
      otherPaths: {
        title: 'Other ways to add it',
        items: [
          {
            title: 'Import plugin from GitHub',
            body: 'On the Plugins page, click Add custom, then Import plugin from GitHub, and paste the plugin folder\'s URL. It is the same plugin as the ZIP, built from the same files.',
            copy: PERPLEXITY_PLUGIN_GITHUB_URL,
          },
          {
            title: 'Add a custom connector',
            body: 'Antwork\'s tools without the workflow skills, for a plan without Computer. On the Plugins page, add an MCP connector and choose Remote (where Plugins has not rolled out, it is under Customize, then Connectors). Name it Antwork, paste the server URL, choose OAuth and Streamable HTTP, tick the acknowledgement and click Add. Then click the Antwork card to sign in.',
            copy: ANTWORK_MCP_URL,
          },
        ],
      },
      faq: [
        {
          question: 'Is there a Perplexity MCP server for social media?',
          answer: `Yes. Antwork is an MCP server at ${ANTWORK_MCP_URL} that drafts, schedules and publishes to ${PUBLIC_PLATFORMS.length} networks. The Antwork plugin connects Perplexity to it for you, and a custom connector points Perplexity at the same URL.`,
        },
        {
          question: 'Perplexity plugins or connectors: which should I add?',
          answer: 'A plugin is a connector plus skills. The Antwork plugin adds the connector and Antwork\'s workflow skills, so Perplexity knows how to plan a content calendar, turn one piece into a post per platform or run a launch week. A custom connector adds only Antwork\'s tools. Both sign in the same way.',
        },
        {
          question: 'Which Perplexity plan do I need?',
          answer: `Plugins with skills need a plan that includes Perplexity Computer. Custom connectors are not on Perplexity's Free plan. Antwork itself is free for ${PLANS.free.accounts} social accounts.`,
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. Click Connect on the plugin (or choose OAuth for a connector): Perplexity finds Antwork\'s sign-in on its own and you approve the connection on Antwork\'s consent page. You can revoke it any time from Settings, then Connected apps, in Antwork.',
        },
        {
          question: 'I\'m in a Perplexity Enterprise organization. What changes?',
          answer: 'Members can only add their own custom connectors once an admin turns on Allow members to add custom connectors, which is off by default. An admin can also add Antwork for the whole organization from Enterprise settings.',
        },
        {
          question: 'Will Perplexity post anything without asking me?',
          answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, and scheduling or publishing is a separate, explicit step you ask for.',
        },
      ],
    },
    es: {
      metaTitle: 'Servidor MCP y plugin de Perplexity para redes sociales | Antwork',
      heroPrefix: 'Plugin MCP de Antwork para',
      pluginDownload: {
        href: PERPLEXITY_PLUGIN_DOWNLOAD_PATH,
        label: 'Descarga el plugin para Perplexity',
        caption: 'Después súbelo en Perplexity: Plugins, Add custom, Upload plugin or skill.',
      },
      lede: 'El plugin de Antwork para Perplexity trae el servidor MCP de Antwork y sus skills de flujo de trabajo: calendarios de contenido, reutilización, campañas, ideas de publicaciones, analítica y auditorías. Subes un archivo en la página de Plugins de Perplexity y después inicias sesión en la página de consentimiento de Antwork. No hay ninguna clave de API que generar, copiar ni pegar.',
      steps: [
        {
          title: 'Descarga el plugin',
          body: 'Descarga antwork-perplexity-plugin.zip y no lo descomprimas. Lleva el conector de Antwork y una skill por flujo de trabajo.',
          link: { href: PERPLEXITY_PLUGIN_DOWNLOAD_PATH, label: 'Descargar el ZIP' },
        },
        {
          title: 'Súbelo a Perplexity',
          body: 'Abre Plugins en Perplexity (perplexity.ai/computer/plugins), pulsa Add custom y luego Upload plugin or skill. Suelta el ZIP y pulsa Submit.',
        },
        {
          title: 'Conecta e inicia sesión',
          body: 'Abre el plugin de Antwork y pulsa Connect. Antwork te pide que inicies sesión y apruebes la conexión. Después pide a Perplexity que conecte tus cuentas y te da un enlace de conexión por plataforma.',
        },
      ],
      prerequisite: 'Los plugins con skills necesitan un plan de Perplexity que incluya Computer. Sin él, añade Antwork como conector personalizado, más abajo.',
      otherPaths: {
        title: 'Otras formas de añadirlo',
        items: [
          {
            title: 'Import plugin from GitHub',
            body: 'En la página de Plugins, pulsa Add custom, luego Import plugin from GitHub, y pega la URL de la carpeta del plugin. Es el mismo plugin que el ZIP, hecho con los mismos archivos.',
            copy: PERPLEXITY_PLUGIN_GITHUB_URL,
          },
          {
            title: 'Añade un conector personalizado',
            body: 'Las herramientas de Antwork sin las skills de flujo de trabajo, para un plan sin Computer. En la página de Plugins, añade un conector MCP y elige Remote (donde Plugins aún no ha llegado, está en Customize, luego Connectors). Llámalo Antwork, pega la URL del servidor, elige OAuth y Streamable HTTP, marca la casilla de confirmación y pulsa Add. Después pulsa la tarjeta de Antwork para iniciar sesión.',
            copy: ANTWORK_MCP_URL,
          },
        ],
      },
      faq: [
        {
          question: '¿Hay un servidor MCP de Perplexity para redes sociales?',
          answer: `Sí. Antwork es un servidor MCP en ${ANTWORK_MCP_URL} que redacta, programa y publica en ${PUBLIC_PLATFORMS.length} redes. El plugin de Antwork conecta Perplexity con él por ti, y un conector personalizado apunta Perplexity a la misma URL.`,
        },
        {
          question: 'Plugins o conectores de Perplexity: ¿cuál añado?',
          answer: 'Un plugin es un conector más skills. El plugin de Antwork añade el conector y las skills de flujo de trabajo de Antwork, así Perplexity sabe planificar un calendario de contenido, convertir una pieza en una publicación por plataforma o lanzar una semana de campaña. Un conector personalizado añade solo las herramientas de Antwork. Los dos inician sesión igual.',
        },
        {
          question: '¿Qué plan de Perplexity necesito?',
          answer: `Los plugins con skills necesitan un plan que incluya Perplexity Computer. Los conectores personalizados no están en el plan Free de Perplexity. Antwork es gratis para ${PLANS.free.accounts} cuentas sociales.`,
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Pulsa Connect en el plugin (o elige OAuth en un conector): Perplexity encuentra solo el inicio de sesión de Antwork y apruebas la conexión en la página de consentimiento de Antwork. Puedes revocarla cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
        {
          question: 'Estoy en una organización Enterprise de Perplexity. ¿Qué cambia?',
          answer: 'Los miembros solo pueden añadir sus propios conectores personalizados cuando un administrador activa Allow members to add custom connectors, que viene desactivado. Un administrador también puede añadir Antwork para toda la organización desde Enterprise settings.',
        },
        {
          question: '¿Publicará Perplexity algo sin preguntarme?',
          answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, y programar o publicar es un paso aparte y explícito que tú pides.',
        },
      ],
    },
  },
  // Mistral Vibe, which was Le Chat until 2026-08-12. Steps follow the app as
  // it was on 2026-11-28 (Context > Connectors > New connector > Add custom
  // connector); sources and the earlier flows are beside its entry in
  // mcp-install.ts.
  'le-chat': {
    en: {
      lede: 'Le Chat is now Mistral Vibe, at the same chat.mistral.ai address, and it connects to Antwork as a custom MCP connector: one URL, then a sign-in on Antwork\'s consent page. There is no API key to generate, copy, or paste.',
      steps: [
        {
          title: 'Open Connectors',
          body: 'In Mistral Vibe at chat.mistral.ai, open Context in the left sidebar, then Connectors. Click New connector at the top right and pick Add custom connector. It works on the Free plan.',
        },
        {
          title: 'Paste the URL and sign in',
          body: `Under Details, paste ${ANTWORK_MCP_URL} as the Server and enter Antwork as the Title. The Description is optional, for example "Draft, schedule and publish social posts". Under Authentication, leave Auto-detect, click Add connector and approve the connection on Antwork's page. If Antwork then shows under Needs attention, click it and sign in.`,
        },
        {
          title: 'Connect the social account',
          body: 'Ask Vibe to connect your account and it gives you a connect link per platform. Authorize once and Antwork holds and refreshes that token for you.',
        },
      ],
      prerequisite: 'Adding a connector is admin-only; on Free, Pro and Student plans the account owner is the admin.',
      faq: [
        {
          question: 'Is this Le Chat?',
          answer: 'Yes. Mistral renamed Le Chat to Vibe in August 2026. The address, the login and your conversations stayed the same, and custom MCP connectors are under Context, then Connectors.',
        },
        {
          question: 'Why does Antwork show under Needs attention?',
          answer: 'Vibe needs you to sign in to Antwork again. That happens when the sign-in was never finished, or when the connector went unused for 30 days. Click Antwork in the list and approve the connection; your drafts and connected accounts are still there.',
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. Vibe detects Antwork\'s OAuth sign-in when you add the connector, and you approve the connection on Antwork\'s consent page. You can revoke it any time from Settings, then Connected apps, in Antwork.',
        },
        {
          question: 'Why can\'t I add a connector?',
          answer: 'Only an administrator can add one. On Free, Pro and Student plans that is the account owner; in a team, ask your admin to add Antwork.',
        },
        {
          question: 'Will Vibe post anything without asking me?',
          answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, and scheduling or publishing is a separate, explicit step you ask for. Vibe also asks before each connector call unless you allow that tool in the Antwork connector\'s Tools list. Keep publishing and scheduling on ask.',
        },
      ],
    },
    es: {
      lede: 'Le Chat ahora es Mistral Vibe, en la misma dirección chat.mistral.ai, y se conecta a Antwork como conector MCP personalizado: una URL y después un inicio de sesión en la página de consentimiento de Antwork. No hay ninguna clave de API que generar, copiar ni pegar.',
      steps: [
        {
          title: 'Abre Connectors',
          body: 'En Mistral Vibe, en chat.mistral.ai, abre Context en la barra lateral izquierda y luego Connectors. Pulsa New connector, arriba a la derecha, y elige Add custom connector. Funciona en el plan Free.',
        },
        {
          title: 'Pega la URL e inicia sesión',
          body: `En Details, pega ${ANTWORK_MCP_URL} como Server e introduce Antwork como Title. La Description es opcional, por ejemplo "Redacta, programa y publica posts en redes sociales". En Authentication, deja Auto-detect, pulsa Add connector y aprueba la conexión en la página de Antwork. Si después Antwork aparece en Needs attention, pulsa sobre él e inicia sesión.`,
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a Vibe que conecte tu cuenta y te da un enlace de conexión por plataforma. Autorizas una vez y Antwork guarda y renueva ese token por ti.',
        },
      ],
      prerequisite: 'Añadir un conector es solo para administradores; en los planes Free, Pro y Student el titular de la cuenta es el administrador.',
      faq: [
        {
          question: '¿Esto es Le Chat?',
          answer: 'Sí. Mistral cambió el nombre de Le Chat a Vibe en agosto de 2026. La dirección, el inicio de sesión y tus conversaciones siguen igual, y los conectores MCP personalizados están en Context, luego Connectors.',
        },
        {
          question: '¿Por qué Antwork aparece en Needs attention?',
          answer: 'Vibe necesita que vuelvas a iniciar sesión en Antwork. Pasa cuando el inicio de sesión no se terminó o cuando el conector lleva 30 días sin usarse. Pulsa Antwork en la lista y aprueba la conexión; tus borradores y cuentas conectadas siguen ahí.',
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Vibe detecta el inicio de sesión OAuth de Antwork al añadir el conector, y apruebas la conexión en la página de consentimiento de Antwork. Puedes revocarla cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
        {
          question: '¿Por qué no puedo añadir un conector?',
          answer: 'Solo un administrador puede añadirlo. En los planes Free, Pro y Student es el titular de la cuenta; en un equipo, pide a tu administrador que añada Antwork.',
        },
        {
          question: '¿Publicará Vibe algo sin preguntarme?',
          answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, y programar o publicar es un paso aparte y explícito que tú pides. Además, Vibe pregunta antes de cada llamada al conector salvo que permitas esa herramienta en la lista Tools del conector de Antwork. Deja publicar y programar en preguntar.',
        },
      ],
    },
  },
  // Gemini CLI, narrowed on 2026-10-26 to the users Google still serves it to.
  // Google stopped serving it for personal Google accounts (free, AI Pro,
  // Ultra) on 2026-06-18 and moved them to Antigravity CLI (`agy`), which has
  // its own hub below; the `gemini mcp add` command in mcp-install.ts now
  // serves API-key, Vertex and Code Assist Standard/Enterprise users. The flags
  // and the trust step were verified against 0.61.0 on 2026-09-26.
  'gemini-cli': {
    en: {
      lede: 'Gemini CLI takes Antwork with one command, if you run it with a Gemini API key, Vertex AI or a Code Assist Standard or Enterprise licence. Google moved personal Google accounts from Gemini CLI to Antigravity CLI on 18 June 2026.',
      steps: [
        {
          title: 'Trust the folder',
          body: 'Start gemini in the folder you work in and trust it when it asks: Gemini disables MCP servers in untrusted folders, so Antwork would load as Disabled.',
        },
        {
          title: 'Sign in with /mcp auth',
          body: 'Inside Gemini, run /mcp auth antwork and approve the sign-in in your browser. There is no key to create.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask it to connect your account and it returns a connect link per platform. Authorize once and Antwork refreshes that token for you.',
        },
        {
          title: 'Draft, then publish as a second step',
          body: 'Drafting and publishing are separate tool calls. The agent writes first and only publishes when you say so.',
        },
      ],
      prerequisite: 'Gemini CLI signed in with a Gemini API key, Vertex AI or a Code Assist Standard or Enterprise licence.',
      seeAlso: {
        before: 'Signed in with a personal Google account? Gemini CLI is now Antigravity CLI for you, so ',
        label: 'set up Antwork in Antigravity CLI',
        client: 'antigravity',
        after: ' instead.',
      },
      faq: [
        {
          question: 'Does Gemini CLI still work with Antwork?',
          answer: 'Yes, if you use it with a Gemini API key, Vertex AI or a Code Assist Standard or Enterprise licence. On 18 June 2026 Google stopped serving Gemini CLI for personal Google accounts, free, AI Pro and Ultra alike, and moved them to Antigravity CLI. If gemini now tells you to switch, install Antigravity CLI and add Antwork there with agy mcp add; your Antwork account and connected socials stay the same.',
        },
        {
          question: 'Why does the command need --scope user and --skip-trust?',
          answer: 'Without --scope user, gemini mcp add run from your home folder reports success and saves nothing, so Antwork never loads. --skip-trust lets that one command run in a folder you have not trusted yet, and it has to come last. The folder you start gemini in still has to be trusted.',
        },
      ],
    },
    es: {
      lede: 'Gemini CLI admite Antwork con un solo comando si lo usas con una clave de API de Gemini, Vertex AI o una licencia de Code Assist Standard o Enterprise. Google pasó las cuentas personales de Google de Gemini CLI a Antigravity CLI el 18 de junio de 2026.',
      steps: [
        {
          title: 'Confía en la carpeta',
          body: 'Inicia gemini en la carpeta en la que trabajas y confía en ella cuando te lo pregunte: Gemini desactiva los servidores MCP en carpetas no confiables, así que Antwork se cargaría como Disabled.',
        },
        {
          title: 'Inicia sesión con /mcp auth',
          body: 'Dentro de Gemini, ejecuta /mcp auth antwork y aprueba el acceso en el navegador. No hay ninguna clave que crear.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pídele que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Autorizas una vez y Antwork renueva ese token por ti.',
        },
        {
          title: 'Redacta, y publica como segundo paso',
          body: 'Redactar y publicar son llamadas distintas. El agente escribe primero y solo publica cuando se lo dices.',
        },
      ],
      prerequisite: 'Gemini CLI con una clave de API de Gemini, Vertex AI o una licencia de Code Assist Standard o Enterprise.',
      seeAlso: {
        before: '¿Usas una cuenta personal de Google? Para ti Gemini CLI ahora es Antigravity CLI, así que ',
        label: 'configura Antwork en Antigravity CLI',
        client: 'antigravity',
        after: '.',
      },
      faq: [
        {
          question: '¿Gemini CLI sigue funcionando con Antwork?',
          answer: 'Sí, si lo usas con una clave de API de Gemini, Vertex AI o una licencia de Code Assist Standard o Enterprise. El 18 de junio de 2026 Google dejó de servir Gemini CLI a las cuentas personales de Google, gratuitas, AI Pro y Ultra, y las pasó a Antigravity CLI. Si gemini te pide cambiar, instala Antigravity CLI y añade Antwork allí con agy mcp add; tu cuenta de Antwork y tus redes conectadas siguen igual.',
        },
        {
          question: '¿Por qué el comando necesita --scope user y --skip-trust?',
          answer: 'Sin --scope user, gemini mcp add ejecutado desde tu carpeta personal dice que ha funcionado y no guarda nada, así que Antwork nunca se carga. --skip-trust deja que ese comando se ejecute en una carpeta en la que aún no confías, y tiene que ir al final. La carpeta en la que inicias gemini sigue necesitando tu confianza.',
        },
      ],
    },
  },
  // Antigravity CLI (`agy`), its own hub since 2026-10-26 (a section of the
  // Gemini CLI page before). Run end to end on 2026-10-24 with agy 1.4.7,
  // signed in with a Workspace account: `agy mcp add` writes `serverUrl` to
  // ~/.gemini/config/mcp_config.json, /mcp shows "Unauthorized [Auth Needed]"
  // until Authenticate, and DCR registers "Google Antigravity". Personal
  // Google accounts (free, AI Pro, Ultra) were moved here from Gemini CLI on
  // 2026-06-18.
  antigravity: {
    en: {
      lede: 'Antigravity CLI (agy) is where personal Google accounts run Google\'s terminal agent since 18 June 2026, when Google moved free, AI Pro and Ultra users over from Gemini CLI. It takes Workspace accounts too. Antwork goes in with one command and a browser sign-in, with no API key.',
      steps: [
        {
          title: 'Open /mcp in agy',
          body: 'Start agy and type /mcp. Antwork shows Unauthorized [Auth Needed] until you sign in, which is expected. Select it, press Enter and choose Authenticate.',
        },
        {
          title: 'Approve Antwork in your browser',
          body: 'The browser opens Antwork\'s consent page for Google Antigravity: approve it. If Antigravity asks for a code, paste the one the browser shows. Antigravity registers itself, so there is no key to create.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask it to connect your account and it returns a connect link per platform. Authorize once and Antwork refreshes that token for you.',
        },
        {
          title: 'Draft, then publish as a second step',
          body: 'Drafting and publishing are separate tool calls. The agent writes first and only publishes when you say so.',
        },
      ],
      seeAlso: {
        before: 'Using Gemini CLI with a Gemini API key, Vertex AI or Code Assist? ',
        label: 'Follow the Gemini CLI setup',
        client: 'gemini-cli',
        after: ' instead.',
      },
      faq: [
        {
          question: 'Which Google accounts work?',
          answer: 'Personal Google accounts, free, AI Pro and Ultra, which Google moved from Gemini CLI to Antigravity CLI on 18 June 2026, and Workspace accounts: we ran this setup end to end signed in with one. Your Antwork account and connected socials are the same whichever you use.',
        },
        {
          question: 'Antigravity CLI shows antwork as Unauthorized. What now?',
          answer: `"Unauthorized [Auth Needed]" next to antwork in /mcp is expected before the first sign-in: select antwork, press Enter and choose Authenticate. If Antigravity then asks for a code, paste the one the browser shows. If you would rather skip OAuth, create an API key in Antwork's settings and add the server with agy mcp add --header "Authorization: Bearer <your key>" ${ANTWORK_MCP_NAME} ${ANTWORK_MCP_URL}.`,
        },
        {
          question: 'I used Antwork in Gemini CLI. What changes?',
          answer: 'Only where you add it: run agy mcp add once and authenticate in /mcp. Your Antwork account, workspace and connected socials stay as they were.',
        },
      ],
    },
    es: {
      lede: 'Antigravity CLI (agy) es donde las cuentas personales de Google usan el agente de terminal de Google desde el 18 de junio de 2026, cuando Google pasó a los usuarios gratuitos, AI Pro y Ultra desde Gemini CLI. Admite también cuentas de Workspace. Antwork se añade con un comando y un inicio de sesión en el navegador, sin clave de API.',
      steps: [
        {
          title: 'Abre /mcp en agy',
          body: 'Inicia agy y escribe /mcp. Antwork aparece como Unauthorized [Auth Needed] hasta que inicias sesión, y es lo normal. Selecciónalo, pulsa Enter y elige Authenticate.',
        },
        {
          title: 'Aprueba Antwork en el navegador',
          body: 'El navegador abre la página de consentimiento de Antwork para Google Antigravity: apruébala. Si Antigravity te pide un código, pega el que muestra el navegador. Antigravity se registra solo, así que no hay ninguna clave que crear.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pídele que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Autorizas una vez y Antwork renueva ese token por ti.',
        },
        {
          title: 'Redacta, y publica como segundo paso',
          body: 'Redactar y publicar son llamadas distintas. El agente escribe primero y solo publica cuando se lo dices.',
        },
      ],
      seeAlso: {
        before: '¿Usas Gemini CLI con una clave de API de Gemini, Vertex AI o Code Assist? ',
        label: 'Sigue la configuración de Gemini CLI',
        client: 'gemini-cli',
        after: '.',
      },
      faq: [
        {
          question: '¿Qué cuentas de Google funcionan?',
          answer: 'Las cuentas personales de Google, gratuitas, AI Pro y Ultra, que Google pasó de Gemini CLI a Antigravity CLI el 18 de junio de 2026, y las cuentas de Workspace: hicimos esta configuración de principio a fin con una. Tu cuenta de Antwork y tus redes conectadas son las mismas uses la que uses.',
        },
        {
          question: 'Antigravity CLI muestra antwork como Unauthorized. ¿Qué hago?',
          answer: `"Unauthorized [Auth Needed]" junto a antwork en /mcp es lo normal antes del primer inicio de sesión: selecciona antwork, pulsa Enter y elige Authenticate. Si Antigravity te pide un código, pega el que muestra el navegador. Si prefieres no usar OAuth, crea una clave de API en los ajustes de Antwork y añade el servidor con agy mcp add --header "Authorization: Bearer <tu clave>" ${ANTWORK_MCP_NAME} ${ANTWORK_MCP_URL}.`,
        },
        {
          question: 'Usaba Antwork en Gemini CLI. ¿Qué cambia?',
          answer: 'Solo dónde lo añades: ejecuta agy mcp add una vez y autentícalo en /mcp. Tu cuenta de Antwork, tu espacio de trabajo y tus redes conectadas siguen como estaban.',
        },
      ],
    },
  },
  // The Gemini app (gemini.google.com), from Google's help center only (read
  // 2026-10-26), not run end to end by us. Sources and the full flow are beside
  // its entry in mcp-install.ts. Google documents the US, 18+, personal
  // accounts, English and Keep Activity; it names no plan, so nothing here
  // claims one.
  'gemini-app': {
    en: {
      lede: 'The Gemini app connects to Antwork as a custom app: add one URL in Connected Apps at gemini.google.com, then sign in on Antwork\'s consent page. There is no API key to generate, copy, or paste.',
      steps: [
        {
          title: 'Open Connected Apps on the web',
          body: 'Go to gemini.google.com, click Settings at the bottom, then Connected Apps. Custom apps are added only in the web app; once added, Antwork works in the Gemini mobile apps too.',
        },
        {
          title: 'Add Antwork as a custom app',
          body: `Under Custom apps, click Add a custom app, enter ${ANTWORK_MCP_URL} as the MCP server URL and click Next. Leave Advanced features alone: those credentials are only for servers without dynamic client registration, and Antwork has it.`,
        },
        {
          title: 'Sign in to Antwork',
          body: 'Follow the on-screen instructions to sign in to Antwork and approve the connection. Then type @ in a chat, pick Antwork, and ask it to connect your account: it gives you a connect link per platform.',
        },
      ],
      prerequisite: 'Google documents custom apps for personal Google accounts only (not work or school), for people 18 or over in the US, in English, with Keep Activity on. Google may limit availability by country and plan.',
      seeAlso: {
        before: 'This page is the Gemini chat app. Working in the terminal on a personal Google account? ',
        label: 'Set up Antwork in Antigravity CLI',
        client: 'antigravity',
        after: '.',
      },
      faq: [
        {
          question: 'Why don\'t I see Custom apps?',
          answer: 'Check Google\'s requirements first: a personal Google account rather than a work or school one, 18 or over, in the US, Gemini in English, and Keep Activity on, since custom apps are unavailable while it is off. Adding one only works in the web app at gemini.google.com. Google may limit availability by country and plan.',
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. Gemini registers itself with Antwork\'s sign-in, so leave Advanced features empty, and you approve the connection on Antwork\'s consent page. You can revoke it any time from Settings, then Connected apps, in Antwork, or turn the app off under Custom apps in Gemini.',
        },
        {
          question: 'How do I make Gemini use Antwork?',
          answer: 'Type @ in a prompt and pick Antwork, then ask in plain words, for example to draft this week\'s LinkedIn post.',
        },
        {
          question: 'Will Gemini post anything without asking me?',
          answer: 'Drafting never publishes. Antwork\'s tools save drafts as drafts, and scheduling or publishing is a separate, explicit step you ask for. Google also says Gemini asks you to confirm a custom app\'s write actions.',
        },
      ],
    },
    es: {
      lede: 'La app de Gemini se conecta a Antwork como app personalizada: añades una URL en Connected Apps en gemini.google.com y después inicias sesión en la página de consentimiento de Antwork. No hay ninguna clave de API que generar, copiar ni pegar.',
      steps: [
        {
          title: 'Abre Connected Apps en la web',
          body: 'Ve a gemini.google.com, pulsa Settings abajo y luego Connected Apps. Las apps personalizadas solo se añaden en la app web; una vez añadida, Antwork funciona también en las apps móviles de Gemini.',
        },
        {
          title: 'Añade Antwork como app personalizada',
          body: `En Custom apps, pulsa Add a custom app, introduce ${ANTWORK_MCP_URL} como MCP server URL y pulsa Next. No toques Advanced features: esas credenciales son solo para servidores sin registro dinámico de clientes, y Antwork lo tiene.`,
        },
        {
          title: 'Inicia sesión en Antwork',
          body: 'Sigue las instrucciones en pantalla para iniciar sesión en Antwork y aprobar la conexión. Después escribe @ en un chat, elige Antwork y pídele que conecte tu cuenta: te da un enlace de conexión por plataforma.',
        },
      ],
      prerequisite: 'Google documenta las apps personalizadas solo para cuentas personales de Google (no de trabajo ni de centro educativo), para mayores de 18 años en EE. UU., en inglés y con Keep Activity activado. Google puede limitar la disponibilidad por país y plan.',
      seeAlso: {
        before: 'Esta página es la app de chat de Gemini. ¿Trabajas en la terminal con una cuenta personal de Google? ',
        label: 'Configura Antwork en Antigravity CLI',
        client: 'antigravity',
        after: '.',
      },
      faq: [
        {
          question: '¿Por qué no veo Custom apps?',
          answer: 'Revisa primero los requisitos de Google: una cuenta personal de Google y no una de trabajo o de centro educativo, ser mayor de 18 años, estar en EE. UU., Gemini en inglés y Keep Activity activado, porque las apps personalizadas no están disponibles mientras está desactivado. Solo se añaden en la app web, en gemini.google.com. Google puede limitar la disponibilidad por país y plan.',
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Gemini se registra solo con el inicio de sesión de Antwork, así que deja Advanced features vacío, y apruebas la conexión en la página de consentimiento de Antwork. Puedes revocarla cuando quieras desde Ajustes, luego Apps conectadas, en Antwork, o desactivar la app en Custom apps en Gemini.',
        },
        {
          question: '¿Cómo hago que Gemini use Antwork?',
          answer: 'Escribe @ en una petición y elige Antwork, y después pídelo con tus palabras, por ejemplo que redacte el post de LinkedIn de esta semana.',
        },
        {
          question: '¿Publicará Gemini algo sin preguntarme?',
          answer: 'Redactar nunca publica. Las herramientas de Antwork guardan los borradores como borradores, y programar o publicar es un paso aparte y explícito que tú pides. Además, Google indica que Gemini te pide confirmar las acciones de escritura de una app personalizada.',
        },
      ],
    },
  },
}

/* Numbers the LinkedIn and TikTok copy quotes, read from the rules the server enforces. */
/** Antwork's own upload ceiling for a video or PDF, humanised ("1 GB"). */
export const UPLOAD_CAP =
  MAX_VIDEO_PDF_UPLOAD_BYTES >= 1024 ** 3
    ? `${Math.round(MAX_VIDEO_PDF_UPLOAD_BYTES / 1024 ** 3)} GB`
    : `${Math.round(MAX_VIDEO_PDF_UPLOAD_BYTES / 1024 ** 2)} MB`
const LINKEDIN_MEDIA = getPlatformSpecs('linkedin')?.mediaTypes
const LINKEDIN_PDF_SIZE = LINKEDIN_MEDIA?.document?.maxSizeHuman ?? ''
const LINKEDIN_MAX_IMAGES = LINKEDIN_MEDIA?.image?.maxItemsPerPost ?? 1
const TIKTOK_VIDEO = getPlatformSpecs('tiktok')?.mediaTypes.video
const TIKTOK_MAX_MINUTES = Math.floor((TIKTOK_VIDEO?.maxDurationSeconds ?? 0) / 60)
const TIKTOK_FORMATS = (TIKTOK_VIDEO?.extensions ?? []).map((e) => e.replace('.', '').toUpperCase())
const TIKTOK_RATIOS = (TIKTOK_VIDEO?.aspectRatios ?? []).join(', ')

/* The Discord, Mastodon and Telegram copy quotes these; same source as the publishers. */
const n = (value: number, locale: AutomationLocale) => value.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US')
const DISCORD_MEDIA = getPlatformSpecs('discord')?.mediaTypes
const DISCORD_FILE_SIZE = DISCORD_MEDIA?.image?.maxSizeHuman ?? ''
const DISCORD_MAX_ITEMS = getPlatformSpecs('discord')?.maxTotalItems ?? 1
const MASTODON_MEDIA = getPlatformSpecs('mastodon')?.mediaTypes
const MASTODON_MAX_IMAGES = MASTODON_MEDIA?.image?.maxItemsPerPost ?? 1
const MASTODON_VIDEO_SIZE = MASTODON_MEDIA?.video?.maxSizeHuman ?? ''
const MASTODON_URL_LENGTH = (rules.graphemeUrlLength as Record<string, number>).mastodon
const TELEGRAM_MEDIA = getPlatformSpecs('telegram')?.mediaTypes
const TELEGRAM_MAX_ITEMS = getPlatformSpecs('telegram')?.maxTotalItems ?? 1
const TELEGRAM_PHOTO_SIZE = TELEGRAM_MEDIA?.image?.maxSizeHuman ?? ''
const TELEGRAM_VIDEO_SIZE = TELEGRAM_MEDIA?.video?.maxSizeHuman ?? ''
const TELEGRAM_CAPTION = CAPTION_LIMITS.telegram ?? PLATFORM_TEXT_LIMITS.telegram
/* The Bluesky copy quotes these, from the same `bluesky` rules its publisher reads. */
const BLUESKY_MEDIA = getPlatformSpecs('bluesky')?.mediaTypes
const BLUESKY_MAX_IMAGES = BLUESKY_MEDIA?.image?.maxItemsPerPost ?? 1
const BLUESKY_MAX_VIDEOS = BLUESKY_MEDIA?.video?.maxItemsPerPost ?? 1
const BLUESKY_VIDEO_SIZE = BLUESKY_MEDIA?.video?.maxSizeHuman ?? ''
const BLUESKY_VIDEO_LENGTH = humaniseDuration(BLUESKY_MEDIA?.video?.maxDurationSeconds ?? 0)
/* The Google Business Profile copy quotes these, from the `google_business` rules its publisher reads. */
const GBP_PHOTO = getPlatformSpecs('google_business')?.mediaTypes.image
const GBP_PHOTO_SIZE = GBP_PHOTO?.maxSizeHuman ?? ''
const GBP_MAX_PHOTOS = GBP_PHOTO?.maxItemsPerPost ?? 1
/* The Slack copy quotes these, from the `slack` rules its publisher reads. */
const SLACK_SPECS = getPlatformSpecs('slack')
const SLACK_MAX_FILES = SLACK_SPECS?.maxTotalItems ?? 10
const SLACK_FILE_SIZE = SLACK_SPECS?.mediaTypes.image?.maxSizeHuman ?? ''

export const PLATFORM_ANGLE: Record<string, Record<AutomationLocale, PlatformAngle>> = {
  linkedin: {
    en: {
      lede: 'LinkedIn is the only platform that takes a PDF as a post, and the one place where a long post is not a mistake.',
      compareLink: {
        label: 'LinkedIn MCP servers compared: which post through the official API, and which drive your browser',
        href: '/compare/linkedin-mcp-servers',
      },
      toolLink: {
        label: 'LinkedIn text formatter: bold, italic and lists for the post, before you schedule it',
        href: '/tools/linkedin-text-formatter',
      },
      only: [
        {
          title: 'A PDF is a carousel',
          body: 'LinkedIn accepts a document post — a PDF up to 100 MB that readers swipe through in the feed. Attach one and the agent posts it as a carousel. No other platform Antwork supports takes a document at all.',
        },
        {
          title: 'A document post is the PDF alone',
          body: `A document post carries one PDF and the text, nothing else: images attached to it are not sent. A regular post takes up to ${LINKEDIN_MAX_IMAGES} images or one video, never both, so a PDF, a photo set and a clip are three separate posts.`,
        },
        {
          title: 'Long actually works here',
          body: 'Three thousand characters is roughly 500 words, and LinkedIn is the one place where using them is not a mistake. The agent drafts to the length the format rewards instead of trimming everything to a hook.',
        },
      ],
      keyFacts: [
        { title: 'Your profile or a Company Page', body: 'Post as yourself, or as a Page you administer.' },
        { title: 'LinkedIn\'s official API', body: 'On scopes you approve on LinkedIn\'s own consent screen. No browser automation.' },
      ],
      promptGroups: {
        create: [
          'Draft a LinkedIn post about what we shipped this week.',
          'Turn these notes into a post for our Company Page.',
          'Write three versions of this post with different opening lines.',
        ],
        schedule: [
          'Schedule this post for Tuesday at 9am.',
          'Plan two posts for next week and put them on the calendar.',
          'Move Thursday\'s post to Friday morning.',
        ],
        learn: [
          'Which of my recent LinkedIn posts got the most engagement?',
          'How did last week\'s post do compared with my average?',
          'What topics have worked best for me lately?',
        ],
      },
      cannot: [
        'Search or scrape profiles, or enrich leads',
        'Send connection requests or direct messages',
        'Comment on other people\'s posts, or read comments on a personal profile (LinkedIn shares comments only for Company Pages)',
        'Read your feed or other people\'s posts',
        'Post anything you have not approved',
      ],
      card: { who: 'Your profile or a Company Page', posts: 'Text, images, video and PDFs' },
      prompts: [
        'Draft a LinkedIn post about what we shipped this week, in my voice, and show me before it goes out.',
        'Turn this PDF into a LinkedIn carousel post and schedule it for Tuesday morning.',
        'What did my last five LinkedIn posts do? Show me impressions and engagement.',
      ],
    },
    es: {
      lede: 'LinkedIn es la única plataforma que acepta un PDF como publicación, y el único sitio donde una publicación larga no es un error.',
      compareLink: {
        label: 'Servidores MCP de LinkedIn comparados: cuáles publican con la API oficial y cuáles controlan tu navegador',
        href: '/compare/linkedin-mcp-servers',
      },
      toolLink: {
        label: 'Formateador de texto para LinkedIn: negrita, cursiva y listas para el post, antes de programarlo',
        href: '/tools/linkedin-text-formatter',
      },
      only: [
        {
          title: 'Un PDF es un carrusel',
          body: 'LinkedIn acepta publicaciones de documento: un PDF de hasta 100 MB que se desliza en el feed. Adjunta uno y el agente lo publica como carrusel. Ninguna otra plataforma compatible con Antwork acepta documentos.',
        },
        {
          title: 'Una publicación de documento es solo el PDF',
          body: `Una publicación de documento lleva un PDF y el texto, nada más: las imágenes que le adjuntes no se envían. Una publicación normal admite hasta ${LINKEDIN_MAX_IMAGES} imágenes o un vídeo, nunca las dos cosas, así que un PDF, unas fotos y un vídeo son tres publicaciones distintas.`,
        },
        {
          title: 'Aquí lo largo sí funciona',
          body: 'Tres mil caracteres son unas 500 palabras, y LinkedIn es el único sitio donde usarlas no es un error. El agente redacta a la longitud que el formato premia en vez de recortarlo todo a un gancho.',
        },
      ],
      keyFacts: [
        { title: 'Tu perfil o una Página de empresa', body: 'Publica como tú o como una Página que administras.' },
        { title: 'La API oficial de LinkedIn', body: 'Con los permisos que apruebas en la propia pantalla de LinkedIn. Sin automatizar el navegador.' },
      ],
      promptGroups: {
        create: [
          'Redacta una publicación de LinkedIn sobre lo que lanzamos esta semana.',
          'Convierte estas notas en una publicación para nuestra Página de empresa.',
          'Escribe tres versiones de esta publicación con aperturas distintas.',
        ],
        schedule: [
          'Programa esta publicación para el martes a las 9.',
          'Planifica dos publicaciones para la semana que viene y ponlas en el calendario.',
          'Pasa la publicación del jueves al viernes por la mañana.',
        ],
        learn: [
          '¿Cuál de mis publicaciones recientes de LinkedIn tuvo más interacción?',
          '¿Cómo fue la publicación de la semana pasada frente a mi media?',
          '¿Qué temas me han funcionado mejor últimamente?',
        ],
      },
      cannot: [
        'Buscar o extraer perfiles, o enriquecer leads',
        'Enviar invitaciones o mensajes directos',
        'Comentar en publicaciones de otras personas, o leer comentarios de un perfil personal (LinkedIn solo los comparte en Páginas de empresa)',
        'Leer tu feed o las publicaciones de otras personas',
        'Publicar nada que no hayas aprobado',
      ],
      card: { who: 'Tu perfil o una Página de empresa', posts: 'Texto, imágenes, vídeo y PDF' },
      prompts: [
        'Redacta un post de LinkedIn sobre lo que lanzamos esta semana, con mi voz, y enséñamelo antes de publicarlo.',
        'Convierte este PDF en un carrusel de LinkedIn y prográmalo para el martes por la mañana.',
        '¿Qué tal han ido mis últimos cinco posts de LinkedIn? Enséñame impresiones y engagement.',
      ],
    },
  },
  x: {
    en: {
      lede: 'X is the only platform that does not count characters the way you do, and the only one where a GIF is its own kind of attachment.',
      compareLink: {
        label: 'X MCP servers compared: which post with their own approved app, and which need your developer keys',
        href: '/compare/x-mcp-servers',
      },
      only: [
        {
          title: 'The counter does not match yours',
          body: 'X weighs characters rather than counting them. Every URL counts as 23 however long it is, and anything outside the Latin range counts double. Antwork counts the same way the server does, so a draft that fits here is a draft that posts.',
        },
        {
          title: 'A GIF is not an image',
          body: 'X is the only platform where Antwork treats GIF as its own media type with its own ceiling: one per post, up to 15 MB, and never beside a photo or a video.',
        },
        {
          title: 'Four slots, and they do not mix',
          body: 'Up to four images in a post, but images and video can never share one. Ask for both and the agent splits them before it drafts rather than failing at publish.',
        },
        {
          title: 'It takes a PDF, but on its own',
          body: 'X accepts a document post up to 100 MB. Unlike LinkedIn it cannot ride alongside images, so a document here is the whole post or none of it.',
        },
      ],
      keyFacts: [
        { title: 'Your own X account', body: 'Posts go out as you, through X\'s official API.' },
        { title: 'Text, images or video', body: 'Each post is fitted to X\'s character limit before it goes.' },
      ],
      promptGroups: {
        create: [
          'Write a post about this announcement that fits in one post.',
          'Give me three versions of this post with different hooks.',
          'Turn this LinkedIn post into something that works on X.',
        ],
        schedule: [
          'Schedule this post for tomorrow at 8am.',
          'Plan four posts for this week and put them on the calendar.',
          'Move this afternoon\'s post to tomorrow morning.',
        ],
        learn: [
          'Which of my recent posts on X got the most replies?',
          'How did this week\'s posts do compared with last week?',
          'What have my best-performing posts had in common?',
        ],
      },
      cannot: [
        'Read or send direct messages',
        'Follow, like or repost on your behalf',
        'Search or scrape other accounts',
        'Post anything you have not approved',
      ],
      card: { who: 'Your own X account', posts: 'Text, images, GIFs or video' },
      prompts: [
        'Draft an X (Twitter) post about what we shipped this week and keep it inside the limit once the link is counted.',
        'Turn the opening of this blog post into something for X, in my voice, no hashtags.',
        'Attach this GIF to the X draft and schedule it for tomorrow morning.',
        'How did my last five posts on X do? Show me impressions and engagement.',
      ],
    },
    es: {
      lede: 'X es la única plataforma que no cuenta los caracteres como los cuentas tú, y la única donde un GIF es un tipo de adjunto propio.',
      compareLink: {
        label: 'Servidores MCP de X comparados: cuáles publican con su propia app aprobada y cuáles piden tus claves de desarrollador',
        href: '/compare/x-mcp-servers',
      },
      only: [
        {
          title: 'El contador no coincide con el tuyo',
          body: 'X pondera los caracteres en vez de contarlos. Cada URL cuenta como 23 sin importar su longitud, y todo lo que queda fuera del rango latino cuenta doble. Antwork cuenta igual que el servidor, así que un borrador que cabe aquí es un borrador que se publica.',
        },
        {
          title: 'Un GIF no es una imagen',
          body: 'X es la única plataforma donde Antwork trata el GIF como un tipo de medio propio con su propio tope: uno por publicación, hasta 15 MB, y nunca junto a una foto o un vídeo.',
        },
        {
          title: 'Cuatro huecos, y no se mezclan',
          body: 'Hasta cuatro imágenes por publicación, pero imágenes y vídeo nunca comparten una. Si pides ambos, el agente los separa antes de redactar en lugar de fallar al publicar.',
        },
        {
          title: 'Acepta un PDF, pero solo',
          body: 'X admite publicaciones de documento de hasta 100 MB. A diferencia de LinkedIn, no puede ir junto a imágenes, así que aquí un documento es toda la publicación o nada.',
        },
      ],
      keyFacts: [
        { title: 'Tu propia cuenta de X', body: 'Las publicaciones salen como tú, por la API oficial de X.' },
        { title: 'Texto, imágenes o vídeo', body: 'Cada publicación se ajusta al límite de caracteres de X antes de salir.' },
      ],
      promptGroups: {
        create: [
          'Escribe una publicación sobre este anuncio que quepa en un solo post.',
          'Dame tres versiones de esta publicación con ganchos distintos.',
          'Convierte esta publicación de LinkedIn en algo que funcione en X.',
        ],
        schedule: [
          'Programa esta publicación para mañana a las 8.',
          'Planifica cuatro publicaciones para esta semana y ponlas en el calendario.',
          'Pasa la publicación de esta tarde a mañana por la mañana.',
        ],
        learn: [
          '¿Cuál de mis publicaciones recientes en X tuvo más respuestas?',
          '¿Cómo fueron las publicaciones de esta semana frente a la anterior?',
          '¿Qué tienen en común mis publicaciones que mejor funcionaron?',
        ],
      },
      cannot: [
        'Leer o enviar mensajes directos',
        'Seguir, dar me gusta o repostear en tu nombre',
        'Buscar o extraer datos de otras cuentas',
        'Publicar nada que no hayas aprobado',
      ],
      card: { who: 'Tu propia cuenta de X', posts: 'Texto, imágenes, GIF o vídeo' },
      prompts: [
        'Redacta un post de X (Twitter) sobre lo que lanzamos esta semana y que quepa en el límite una vez contado el enlace.',
        'Convierte la entradilla de este artículo en algo para X, con mi voz y sin hashtags.',
        'Adjunta este GIF al borrador de X y prográmalo para mañana por la mañana.',
        '¿Qué tal fueron mis últimos cinco posts en X? Enséñame impresiones y engagement.',
      ],
    },
  },
  facebook: {
    en: {
      lede: 'Facebook gives you more room than every other platform here combined, and the smallest image ceiling of any of them.',
      compareLink: {
        label: 'Facebook MCP servers compared: which publish to Pages, and which only manage ads',
        href: '/compare/facebook-mcp-servers',
      },
      only: [
        {
          title: 'Room you will never fill',
          body: 'Facebook takes sixty three thousand characters, more than twenty times what LinkedIn allows. The agent writes to what the post needs rather than to a ceiling, because here the ceiling is not a real constraint.',
        },
        {
          title: 'The image ceiling is link-preview sized',
          body: "Facebook's image ceiling is 1200 by 630, the smallest of any platform Antwork posts to. Anything larger leans on their resize, so the agent says so before it attaches rather than after it looks soft in the feed.",
        },
        {
          title: 'It takes formats nothing else will',
          body: 'Facebook is the only platform here that accepts .bmp, it takes .webp, and it will read nine different video containers. If you have an awkward file left over from somewhere else, this is where it goes through.',
        },
        {
          title: 'Ten images, or one video',
          body: 'A post can carry ten images. It cannot carry images and a video at once, so a mixed batch becomes two posts and the agent tells you which is which.',
        },
      ],
      keyFacts: [
        { title: 'Facebook Pages only', body: 'Meta lets apps post to Pages you manage, not to personal profiles.' },
        { title: 'Text, images or a video', body: 'A post carries images or a video, not both at once. A Story is one photo or one video of up to 60 seconds.' },
      ],
      promptGroups: {
        create: [
          'Write a post for our Page announcing the new opening hours.',
          'Put these six product photos in one Facebook post with a short caption.',
          'Rewrite my last Instagram caption as a longer Facebook post.',
        ],
        schedule: [
          'Schedule this post on our Page for Thursday at noon.',
          'Plan this week\'s Page posts and put them on the calendar.',
          'Move Saturday\'s post to Sunday evening.',
        ],
        learn: [
          'Which of our recent Page posts reached the most people?',
          'How did last week\'s post do compared with our average?',
          'What kind of post gets the most comments on our Page?',
        ],
      },
      cannot: [
        'Post to personal profiles or Groups (Meta does not allow it)',
        'Use Messenger or Marketplace',
        'Browse or scrape other Pages or people',
        'Read or reply to comments',
        'Make or edit the photo or video for you',
        'Post anything you have not approved',
      ],
      card: { who: 'Facebook Pages only', posts: 'Text, images or a video' },
      prompts: [
        'Write a Facebook post about this announcement, long form, in my voice.',
        'Take these six product photos and put them in one Facebook post scheduled for Thursday.',
        'Rewrite my last Facebook post as something shorter and show me both.',
        'What has performed best on Facebook over the last month?',
      ],
    },
    es: {
      lede: 'Facebook te da más espacio que todas las demás plataformas de aquí juntas, y el tope de imagen más pequeño de todas ellas.',
      compareLink: {
        label: 'Servidores MCP de Facebook comparados: cuáles publican en Páginas y cuáles solo gestionan anuncios',
        href: '/compare/facebook-mcp-servers',
      },
      only: [
        {
          title: 'Espacio que nunca vas a llenar',
          body: 'Facebook admite sesenta y tres mil caracteres, más de veinte veces lo que permite LinkedIn. El agente escribe lo que la publicación necesita en vez de escribir hasta el tope, porque aquí el tope no es una restricción real.',
        },
        {
          title: 'El tope de imagen es de vista previa',
          body: 'El tope de imagen de Facebook es 1200 por 630, el más pequeño de todas las plataformas donde publica Antwork. Cualquier cosa mayor depende de su redimensionado, así que el agente te avisa antes de adjuntar y no después de que se vea blanda en el feed.',
        },
        {
          title: 'Acepta formatos que no acepta nadie más',
          body: 'Facebook es la única plataforma de aquí que admite .bmp, acepta .webp y lee nueve contenedores de vídeo distintos. Si te ha quedado un archivo raro de otro sitio, este es el lugar donde entra.',
        },
        {
          title: 'Diez imágenes, o un vídeo',
          body: 'Una publicación puede llevar diez imágenes. No puede llevar imágenes y un vídeo a la vez, así que un lote mixto se convierte en dos publicaciones y el agente te dice cuál es cuál.',
        },
      ],
      keyFacts: [
        { title: 'Solo Páginas de Facebook', body: 'Meta deja que las apps publiquen en Páginas que gestionas, no en perfiles personales.' },
        { title: 'Texto, imágenes o un vídeo', body: 'Una publicación lleva imágenes o un vídeo, no las dos cosas a la vez. Una Story es una foto o un vídeo de hasta 60 segundos.' },
      ],
      promptGroups: {
        create: [
          'Escribe una publicación para nuestra Página anunciando el nuevo horario.',
          'Pon estas seis fotos de producto en una sola publicación de Facebook con un texto corto.',
          'Convierte mi último pie de foto de Instagram en una publicación de Facebook más larga.',
        ],
        schedule: [
          'Programa esta publicación en nuestra Página para el jueves a mediodía.',
          'Planifica las publicaciones de la Página de esta semana y ponlas en el calendario.',
          'Pasa la publicación del sábado al domingo por la tarde.',
        ],
        learn: [
          '¿Cuál de nuestras publicaciones recientes de la Página llegó a más gente?',
          '¿Cómo fue la publicación de la semana pasada frente a nuestra media?',
          '¿Qué tipo de publicación recibe más comentarios en nuestra Página?',
        ],
      },
      cannot: [
        'Publicar en perfiles personales o en Grupos (Meta no lo permite)',
        'Usar Messenger o Marketplace',
        'Navegar o extraer datos de otras Páginas o personas',
        'Leer o responder comentarios',
        'Crear o editar la foto o el vídeo por ti',
        'Publicar nada que no hayas aprobado',
      ],
      card: { who: 'Solo Páginas de Facebook', posts: 'Texto, imágenes o un vídeo' },
      prompts: [
        'Escribe un post de Facebook sobre este anuncio, en formato largo y con mi voz.',
        'Coge estas seis fotos de producto y ponlas en una sola publicación de Facebook programada para el jueves.',
        'Reescribe mi último post de Facebook en algo más corto y enséñame los dos.',
        '¿Qué ha funcionado mejor en Facebook el último mes?',
      ],
    },
  },
  instagram: {
    en: {
      lede: 'Instagram mixes images and video in one carousel, and is the only platform here that takes JPEG images and nothing else.',
      compareLink: {
        label: 'Instagram MCP servers compared: which publish through Instagram\'s official API, and which scrape or automate DMs',
        href: '/compare/instagram-mcp-servers',
      },
      only: [
        {
          title: 'JPEG only, and Antwork converts',
          body: 'Instagram accepts .jpg and .jpeg and nothing else. A PNG, WebP or AVIF, which is what most design tools export by default, is converted to JPEG by Antwork at publish, so there is nothing to re-export.',
        },
        {
          title: 'A carousel does not have to be all one thing',
          body: 'Up to ten items in a post, and they can be images and video together. Most platforms here force you to pick one kind; this is not one of them.',
        },
        {
          title: 'There is no landscape',
          body: 'Image ratios are 4:5, 1:1 and 1.91:1, and video is 9:16, 1:1 or 4:5. Nothing 16:9 fits, so a cut made for YouTube needs recutting before it comes here.',
        },
        {
          title: 'Fifteen minutes, ten times over',
          body: 'Each video can run fifteen minutes at 300 MB, and ten of them can sit in one post. The limit you will hit first is almost never the length.',
        },
      ],
      prerequisite:
        'Instagram needs a professional account (Business or Creator). Personal accounts cannot connect, but switching is free: in the Instagram app, Settings, then Account type and tools, then Switch to professional account, then Creator.',
      keyFacts: [
        { title: 'Business or Creator account', body: 'Instagram lets apps publish only to professional accounts. Switching is free.' },
        { title: 'Posts, carousels, Reels and Stories', body: 'Photos and video, mixed in one carousel if you like.' },
      ],
      promptGroups: {
        create: [
          'Write an Instagram caption for this photo in my usual voice.',
          'Turn these five photos into a carousel and write the caption.',
          'Rewrite this LinkedIn post for Instagram, shorter, with a hook.',
        ],
        schedule: [
          'Schedule this Reel for Friday at 6pm.',
          'Plan three posts for next week and put them on the calendar.',
          'Move tomorrow\'s post to Sunday morning.',
        ],
        learn: [
          'Which of my last ten posts did best, and why?',
          'How did last week\'s carousel do compared with my average?',
          'What should I post more of, based on what has worked?',
        ],
      },
      cannot: [
        'Post to personal Instagram accounts (Instagram does not allow any app to)',
        'Read or send direct messages',
        'Browse, follow, like or comment on other accounts',
        'Read or reply to comments',
        'Delete a post once it is live (Instagram does not let apps delete)',
        'Make or edit the photo or video for you',
        'Post anything you have not approved',
      ],
      card: { who: 'Business or Creator account', posts: 'Posts, carousels, Reels and Stories' },
      prompts: [
        'Draft an Instagram caption for this photo in my voice, with three hashtags at the end.',
        'Turn this carousel of five images into an Instagram post and schedule it for Saturday.',
        'Rewrite my last Instagram caption with a stronger first line.',
        'Which of my Instagram posts got the most engagement this month?',
      ],
    },
    es: {
      lede: 'Instagram mezcla imágenes y vídeo en un mismo carrusel, y es la única plataforma de aquí que solo acepta imágenes JPEG.',
      compareLink: {
        label: 'Servidores MCP de Instagram comparados: cuáles publican con la API oficial de Instagram y cuáles extraen datos o automatizan mensajes',
        href: '/compare/instagram-mcp-servers',
      },
      only: [
        {
          title: 'Solo JPEG, y Antwork convierte',
          body: 'Instagram admite .jpg y .jpeg y nada más. Un PNG, WebP o AVIF, que es lo que exporta por defecto la mayoría de herramientas de diseño, Antwork lo convierte a JPEG al publicar, así que no hay que volver a exportarlo.',
        },
        {
          title: 'Un carrusel no tiene que ser todo de lo mismo',
          body: 'Hasta diez elementos por publicación, y pueden ser imágenes y vídeo juntos. Casi todas las plataformas de aquí te obligan a elegir un tipo; esta no.',
        },
        {
          title: 'Aquí no hay apaisado',
          body: 'Las proporciones de imagen son 4:5, 1:1 y 1.91:1, y las de vídeo 9:16, 1:1 o 4:5. Nada en 16:9 encaja, así que un montaje hecho para YouTube hay que recortarlo antes de traerlo.',
        },
        {
          title: 'Quince minutos, diez veces',
          body: 'Cada vídeo puede durar quince minutos con 300 MB, y caben diez en una publicación. El límite con el que chocarás primero casi nunca es la duración.',
        },
      ],
      prerequisite:
        'Instagram necesita una cuenta profesional (empresa o creador). Las cuentas personales no pueden conectarse, pero cambiar es gratis: en la app de Instagram, Configuración, luego Tipo de cuenta y herramientas, luego Cambiar a cuenta profesional, luego Creador.',
      keyFacts: [
        { title: 'Cuenta de Empresa o Creador', body: 'Instagram solo deja publicar a apps en cuentas profesionales. Cambiar es gratis.' },
        { title: 'Posts, carruseles, Reels e historias', body: 'Fotos y vídeo, mezclados en un mismo carrusel si quieres.' },
      ],
      promptGroups: {
        create: [
          'Escribe un pie de foto de Instagram para esta foto con mi voz de siempre.',
          'Convierte estas cinco fotos en un carrusel y escribe el texto.',
          'Adapta esta publicación de LinkedIn a Instagram, más corta y con gancho.',
        ],
        schedule: [
          'Programa este Reel para el viernes a las 18:00.',
          'Planifica tres publicaciones para la semana que viene y ponlas en el calendario.',
          'Pasa la publicación de mañana al domingo por la mañana.',
        ],
        learn: [
          '¿Cuál de mis últimas diez publicaciones funcionó mejor, y por qué?',
          '¿Cómo fue el carrusel de la semana pasada frente a mi media?',
          '¿De qué debería publicar más, según lo que ha funcionado?',
        ],
      },
      cannot: [
        'Publicar en cuentas personales de Instagram (Instagram no lo permite a ninguna app)',
        'Leer o enviar mensajes directos',
        'Navegar, seguir, dar me gusta o comentar en otras cuentas',
        'Leer o responder comentarios',
        'Borrar una publicación ya publicada (Instagram no deja borrar a las apps)',
        'Crear o editar la foto o el vídeo por ti',
        'Publicar nada que no hayas aprobado',
      ],
      card: { who: 'Cuenta de Empresa o Creador', posts: 'Posts, carruseles, Reels e historias' },
      prompts: [
        'Redacta un pie de foto de Instagram para esta imagen con mi voz y tres hashtags al final.',
        'Convierte este carrusel de cinco imágenes en una publicación de Instagram y prográmala para el sábado.',
        'Reescribe mi último pie de Instagram con una primera línea más fuerte.',
        '¿Cuál de mis publicaciones de Instagram tuvo más engagement este mes?',
      ],
    },
  },
  threads: {
    en: {
      lede: 'Threads carries twice as much media in a single post as anything else here, on one of the tightest text limits.',
      compareLink: {
        label: "Meta and Threads MCP servers compared: what Meta's official MCP does, and which servers post to Threads",
        href: '/compare/meta-mcp-servers',
      },
      only: [
        {
          title: 'Twenty items in one post',
          body: 'Twenty images or videos, mixed however you like. Nothing else Antwork posts to comes close; the next highest stops at ten, and most stop at one.',
        },
        {
          title: 'The text is the caption, not the post',
          body: 'Five hundred characters is one of the tightest limits here. The agent drafts to it instead of writing long and trimming, because on Threads the media carries the post and the text introduces it.',
        },
        {
          title: 'The largest payload Antwork will build',
          body: 'Each video can run five minutes at 1 GB, and there can be twenty of them. No other post this platform builds can be that big.',
        },
        {
          title: 'The same shapes Instagram takes',
          body: 'Video ratios are 9:16, 1:1 and 4:5, matching Instagram exactly. A cut made for one reposts to the other without recutting, which is the usual reason to run them as a pair.',
        },
      ],
      card: { who: 'Your Threads profile', posts: 'Text, photos and video' },
      prompts: [
        'Draft a Threads post introducing this set of screenshots, short, in my voice.',
        'Take the Instagram caption I just approved and rework it for Threads.',
        'Post this to Threads and schedule the same media for Instagram an hour later.',
        'What did my last few Threads posts do?',
      ],
    },
    es: {
      lede: 'Threads lleva el doble de medios en una sola publicación que cualquier otra de aquí, con uno de los límites de texto más estrechos.',
      compareLink: {
        label: 'Servidores MCP de Meta y Threads comparados: qué hace el MCP oficial de Meta y cuáles publican en Threads',
        href: '/compare/meta-mcp-servers',
      },
      only: [
        {
          title: 'Veinte elementos en una publicación',
          body: 'Veinte imágenes o vídeos, mezclados como quieras. Nada de donde publica Antwork se acerca: la siguiente se queda en diez, y la mayoría en uno.',
        },
        {
          title: 'El texto es el pie, no la publicación',
          body: 'Quinientos caracteres es uno de los límites más estrechos de aquí. El agente redacta a esa medida en vez de escribir largo y recortar, porque en Threads los medios sostienen la publicación y el texto la presenta.',
        },
        {
          title: 'La carga más grande que construye Antwork',
          body: 'Cada vídeo puede durar cinco minutos con 1 GB, y puede haber veinte. Ninguna otra publicación que arme esta plataforma llega a ese tamaño.',
        },
        {
          title: 'Las mismas proporciones que Instagram',
          body: 'Las proporciones de vídeo son 9:16, 1:1 y 4:5, exactamente las de Instagram. Un montaje hecho para una se republica en la otra sin recortar, que es la razón habitual para llevarlas en pareja.',
        },
      ],
      card: { who: 'Tu perfil de Threads', posts: 'Texto, fotos y vídeo' },
      prompts: [
        'Redacta un post de Threads que presente estas capturas, corto y con mi voz.',
        'Coge el pie de Instagram que acabo de aprobar y adáptalo para Threads.',
        'Publica esto en Threads y programa los mismos medios para Instagram una hora después.',
        '¿Qué tal fueron mis últimos posts en Threads?',
      ],
    },
  },
  tiktok: {
    en: {
      lede: 'TikTok is the only video platform here that will take a landscape or a square cut, not just a vertical one.',
      compareLink: {
        label: 'TikTok MCP servers compared: which can post publicly, and which only read or scrape',
        href: '/compare/tiktok-mcp-servers',
      },
      only: [
        {
          title: 'It is not vertical-only',
          body: 'TikTok accepts 9:16, 16:9 and 1:1. YouTube Shorts takes 9:16 and nothing else, so a cut that posts here will not always go straight to Shorts, and the agent checks before it tries.',
        },
        {
          title: 'One video, and that is the whole post',
          body: 'No images, no carousel, no text-only post. If you ask for a set, the agent tells you at the drafting step rather than building something the publisher will reject.',
        },
        {
          title: 'The largest frame of any platform here',
          body: `Up to 4096 by 4096, the highest resolution ceiling Antwork will accept anywhere, with up to ${TIKTOK_MAX_MINUTES} minutes of runtime. TikTok takes files up to 4 GB; Antwork's own upload limit is ${UPLOAD_CAP}, which still holds a ${TIKTOK_MAX_MINUTES}-minute 1080p export.`,
        },
        {
          title: 'More caption than the format suggests',
          body: 'The caption runs to 2,200 characters, the same as Instagram. Most captions stay short, which is most of the reason a written hook does well here.',
        },
      ],
      keyFacts: [
        { title: 'Video posts', body: `One video per post, up to ${UPLOAD_CAP}. Claude or ChatGPT writes the caption and hook.` },
        { title: 'Public, through Direct Post', body: 'You choose who can see each post, as TikTok requires.' },
      ],
      promptGroups: {
        create: [
          'Write a TikTok caption for this video with a hook in the first line.',
          'Give me three opening hooks for this video and pick the strongest.',
          'Write a short caption and five hashtags for this video.',
        ],
        schedule: [
          'Schedule this TikTok for Friday evening.',
          'Plan three TikToks for next week from these videos.',
          'Move tomorrow\'s TikTok to Sunday.',
        ],
        learn: [
          'Did my last TikTok go out? If not, tell me why.',
          'Which of my recent TikToks got the most views?',
          'Here are two captions I like. Write the next three in that style.',
        ],
      },
      cannot: [
        'Make or edit the video for you',
        'Browse the For You feed',
        'Follow, like or comment on other accounts',
        'Send direct messages',
        'Delete a video once it is live',
        'Post anything you have not approved',
      ],
      card: { who: 'Public, through Direct Post', posts: 'Video posts' },
      prompts: [
        'Write a TikTok caption for this video, with a hook in the first line.',
        'Schedule this TikTok for Friday at 6pm.',
        'Give me three opening hooks for this TikTok and pick the strongest.',
        'Did my last TikTok go out? If not, tell me why.',
      ],
    },
    es: {
      lede: 'TikTok es la única plataforma de vídeo de aquí que acepta un montaje apaisado o cuadrado, no solo vertical.',
      compareLink: {
        label: 'Servidores MCP de TikTok comparados: cuáles publican en público y cuáles solo leen o extraen datos',
        href: '/compare/tiktok-mcp-servers',
      },
      only: [
        {
          title: 'No es solo vertical',
          body: 'TikTok admite 9:16, 16:9 y 1:1. YouTube Shorts solo admite 9:16, así que un montaje que entra aquí no siempre sirve tal cual para Shorts, y el agente lo comprueba antes de intentarlo.',
        },
        {
          title: 'Un vídeo, y esa es toda la publicación',
          body: 'Ni imágenes, ni carrusel, ni publicación solo de texto. Si pides un conjunto, el agente te lo dice al redactar en vez de armar algo que el publicador va a rechazar.',
        },
        {
          title: 'El fotograma más grande de todas las de aquí',
          body: `Hasta 4096 por 4096, el tope de resolución más alto que Antwork acepta en ningún sitio, con hasta ${TIKTOK_MAX_MINUTES} minutos de duración. TikTok acepta archivos de hasta 4 GB; el límite de subida de Antwork es ${UPLOAD_CAP}, que da de sobra para ${TIKTOK_MAX_MINUTES} minutos en 1080p.`,
        },
        {
          title: 'Más pie del que parece',
          body: 'El pie llega a 2.200 caracteres, igual que Instagram. Casi nadie lo usa, que es buena parte de por qué aquí funciona un gancho escrito.',
        },
      ],
      keyFacts: [
        { title: 'Publicaciones de vídeo', body: `Un vídeo por publicación, de hasta ${UPLOAD_CAP}. El asistente escribe el texto y el gancho.` },
        { title: 'En público, con Direct Post', body: 'Tú eliges quién ve cada publicación, como exige TikTok.' },
      ],
      promptGroups: {
        create: [
          'Escribe el texto de este vídeo de TikTok con un gancho en la primera línea.',
          'Dame tres ganchos de apertura para este vídeo y elige el mejor.',
          'Escribe un texto corto y cinco hashtags para este vídeo.',
        ],
        schedule: [
          'Programa este TikTok para el viernes por la tarde.',
          'Planifica tres TikToks para la semana que viene con estos vídeos.',
          'Pasa el TikTok de mañana al domingo.',
        ],
        learn: [
          '¿Salió mi último TikTok? Si no, dime por qué.',
          '¿Cuál de mis TikToks recientes tuvo más visualizaciones?',
          'Estos son dos textos que me gustan. Escribe los tres siguientes en ese estilo.',
        ],
      },
      cannot: [
        'Crear o editar el vídeo por ti',
        'Navegar por el feed Para ti',
        'Seguir, dar me gusta o comentar en otras cuentas',
        'Enviar mensajes directos',
        'Borrar un vídeo ya publicado',
        'Publicar nada que no hayas aprobado',
      ],
      card: { who: 'En público, con Direct Post', posts: 'Publicaciones de vídeo' },
      prompts: [
        'Escribe un pie de TikTok para este vídeo con un gancho en la primera línea.',
        'Programa este TikTok para el viernes a las 18:00.',
        'Dame tres ganchos de apertura para este TikTok y elige el mejor.',
        '¿Salió mi último TikTok? Si no, dime por qué.',
      ],
    },
  },
  youtube: {
    en: {
      lede: 'YouTube is the only platform where the first line of what you write silently becomes the title of the video.',
      only: [
        {
          title: 'The first hundred characters are the title',
          body: 'Unless you give the video a title of its own, YouTube takes the opening 100 characters of the description as the title. It is the only platform Antwork posts to that derives a second field out of your text, so the agent writes that first line to stand on its own, or sets the title separately when you ask.',
        },
        {
          title: 'A Short and a long video are the same upload',
          body: 'YouTube has no Shorts switch in its API. It files a vertical video of three minutes or less as a Short and anything else as a regular video, so Antwork uploads both the same way, landscape 16:9 or vertical 9:16, up to 4K.',
        },
        {
          title: 'The upload cap is ours, not YouTube\'s',
          body: 'YouTube takes files far larger than Antwork does. Antwork caps a video at 1 GB because the upload has to finish inside one request on our servers; that covers a half-hour 1080p export with room to spare.',
        },
        {
          title: 'You pick who sees it',
          body: 'Each video goes up as public, unlisted or private, whichever you choose, and a scheduled video stays private until its time comes. Antwork checks the visibility YouTube actually stored and logs it if it differs from what you asked for.',
        },
      ],
      keyFacts: [
        {
          title: 'Your channel, your yes',
          body: 'Connected with Google\'s own sign-in. You approve every upload before it goes to YouTube, in the chat or with one tap in Antwork; nothing is published automatically.',
        },
        { title: 'One video per post', body: 'Public, unlisted or private, up to 1 GB, Short or long.' },
      ],
      promptGroups: {
        create: [
          'Write a title and description for this video, with the title under 100 characters.',
          'Give me three title options for this video and pick the strongest.',
          'Write the description for this Short and add three hashtags.',
        ],
        schedule: [
          'Schedule this video for Sunday at 10am as public.',
          'Upload this one as unlisted so I can check it first.',
          'Plan two YouTube uploads for next week from these videos.',
        ],
        learn: [
          'How many views did my last five YouTube videos get?',
          'Which of my recent videos got the most likes?',
          'Take the title from my best video and write three more like it.',
        ],
      },
      cannot: [
        'Make or edit the video for you',
        'Manage playlists',
        'Reply to or moderate comments',
        'Browse or scrape other channels',
        'Post anything you have not approved',
      ],
      card: { who: 'Your channel', posts: 'Videos and Shorts' },
      prompts: [
        'Write the description for this YouTube Shorts video, and make the first line work as the title.',
        'Schedule this Short for Sunday morning and use my usual voice.',
        'Rewrite the first line of my last YouTube Shorts post so it reads better as a title.',
        'How many views did my last five Shorts get?',
      ],
    },
    es: {
      lede: 'YouTube es la única plataforma donde la primera línea de lo que escribes se convierte en silencio en el título del vídeo.',
      only: [
        {
          title: 'Los primeros cien caracteres son el título',
          body: 'Si no le pones un título propio al vídeo, YouTube toma los primeros 100 caracteres de la descripción como título. Es la única plataforma donde publica Antwork que deriva un segundo campo de tu texto, así que el agente escribe esa primera línea para que se sostenga sola, o pone el título aparte cuando se lo pides.',
        },
        {
          title: 'Un Short y un vídeo largo se suben igual',
          body: 'La API de YouTube no tiene un interruptor de Shorts. YouTube clasifica como Short un vídeo vertical de tres minutos o menos y todo lo demás como vídeo normal, así que Antwork sube los dos de la misma forma, en horizontal 16:9 o vertical 9:16, hasta 4K.',
        },
        {
          title: 'El límite de subida es nuestro, no de YouTube',
          body: 'YouTube acepta archivos mucho más grandes que Antwork. Antwork limita cada vídeo a 1 GB porque la subida tiene que terminar dentro de una sola petición en nuestros servidores; eso da para media hora en 1080p con margen.',
        },
        {
          title: 'Tú eliges quién lo ve',
          body: 'Cada vídeo se sube como público, oculto o privado, el que elijas, y un vídeo programado queda privado hasta su hora. Antwork comprueba la visibilidad que YouTube guardó de verdad y lo registra si no coincide con la que pediste.',
        },
      ],
      keyFacts: [
        {
          title: 'Tu canal, tu sí',
          body: 'Se conecta con el propio inicio de sesión de Google. Apruebas cada subida antes de que vaya a YouTube, en el chat o con un toque en Antwork; nada se publica automáticamente.',
        },
        { title: 'Un vídeo por publicación', body: 'Público, oculto o privado, hasta 1 GB, Short o largo.' },
      ],
      promptGroups: {
        create: [
          'Escribe un título y una descripción para este vídeo, con el título por debajo de 100 caracteres.',
          'Dame tres opciones de título para este vídeo y elige la mejor.',
          'Escribe la descripción de este Short y añade tres hashtags.',
        ],
        schedule: [
          'Programa este vídeo para el domingo a las 10:00 como público.',
          'Súbelo como oculto para que pueda revisarlo antes.',
          'Planifica dos subidas a YouTube para la semana que viene con estos vídeos.',
        ],
        learn: [
          '¿Cuántas visualizaciones tuvieron mis últimos cinco vídeos de YouTube?',
          '¿Cuál de mis vídeos recientes tuvo más me gusta?',
          'Coge el título de mi mejor vídeo y escribe tres más parecidos.',
        ],
      },
      cannot: [
        'Crear o editar el vídeo por ti',
        'Gestionar listas de reproducción',
        'Responder o moderar comentarios',
        'Navegar ni extraer datos de otros canales',
        'Publicar nada que no hayas aprobado',
      ],
      card: { who: 'Tu canal', posts: 'Vídeos y Shorts' },
      prompts: [
        'Escribe la descripción de este vídeo de YouTube Shorts y haz que la primera línea funcione como título.',
        'Programa este Short para el domingo por la mañana con mi voz de siempre.',
        'Reescribe la primera línea de mi último Short para que se lea mejor como título.',
        '¿Cuántas visualizaciones tuvieron mis últimos cinco Shorts?',
      ],
    },
  },
  pinterest: {
    en: {
      lede: 'Pinterest is the only platform here shaped for a tall 2:3 image, and the only one that will take a 32 MB one.',
      only: [
        {
          title: 'Two by three',
          body: 'The pin ratio is 2:3 — taller than Instagram’s 4:5 and unlike anything else Antwork posts to. A square crop will publish, but it will not look like a pin next to the ones around it.',
        },
        {
          title: 'Thirty two megabytes for one image',
          body: 'The largest single image any platform here accepts, four times what Instagram allows. A detailed chart or infographic survives the upload without being flattened.',
        },
        {
          title: 'One pin is one thing',
          body: 'A pin holds one image or one video, never a set. Hand the agent a batch and it makes separate pins rather than building a carousel Pinterest will not take.',
        },
        {
          title: 'The description is read by search, not by scrollers',
          body: 'Eight hundred characters, and Pinterest indexes them. The agent writes the description to be found later rather than to be read in the moment, which is the opposite of how it writes everywhere else.',
        },
      ],
      card: { who: 'Your boards', posts: 'One image or video per Pin' },
      prompts: [
        'Write the description for this Pinterest pin so it gets found in search.',
        'Turn this infographic into a Pinterest pin and schedule it for next Tuesday.',
        'Take these four images and make them four separate Pinterest pins.',
        'Which of my Pinterest pins is getting the most saves?',
      ],
    },
    es: {
      lede: 'Pinterest es la única plataforma de aquí pensada para una imagen vertical 2:3, y la única que acepta una de 32 MB.',
      only: [
        {
          title: 'Dos por tres',
          body: 'La proporción del pin es 2:3, más alta que el 4:5 de Instagram y distinta de todo lo demás donde publica Antwork. Un recorte cuadrado se publica, pero no parecerá un pin al lado de los que lo rodean.',
        },
        {
          title: 'Treinta y dos megabytes para una imagen',
          body: 'La imagen suelta más grande que acepta cualquier plataforma de aquí, cuatro veces lo que permite Instagram. Un gráfico detallado o una infografía sobreviven a la subida sin aplanarse.',
        },
        {
          title: 'Un pin es una sola cosa',
          body: 'Un pin lleva una imagen o un vídeo, nunca un conjunto. Dale un lote al agente y hará pines separados en vez de armar un carrusel que Pinterest no admite.',
        },
        {
          title: 'La descripción la lee el buscador, no quien pasa el dedo',
          body: 'Ochocientos caracteres, y Pinterest los indexa. El agente escribe la descripción para que se encuentre después y no para que se lea en el momento, que es justo lo contrario de como escribe en el resto.',
        },
      ],
      card: { who: 'Tus tableros', posts: 'Una imagen o vídeo por Pin' },
      prompts: [
        'Escribe la descripción de este pin de Pinterest para que se encuentre en búsquedas.',
        'Convierte esta infografía en un pin de Pinterest y prográmalo para el martes que viene.',
        'Coge estas cuatro imágenes y haz cuatro pines de Pinterest por separado.',
        '¿Cuál de mis pines de Pinterest está teniendo más guardados?',
      ],
    },
  },
  bluesky: {
    en: {
      lede: 'Bluesky is the only platform here that counts characters the way people see them, and the only one Antwork connects with an app password.',
      only: [
        {
          title: `${n(PLATFORM_TEXT_LIMITS.bluesky, 'en')} characters, counted as you see them`,
          body: `Bluesky counts graphemes, so an emoji or an accented letter is one character, not two or four. The agent writes to ${n(PLATFORM_TEXT_LIMITS.bluesky, 'en')} of those, a little more room than X and far less than anywhere else here.`,
        },
        {
          title: 'An app password, not a sign-in screen',
          body: 'You make an app password in Bluesky (Settings, Privacy and security, App passwords) and paste it into Antwork once. Antwork keeps only the session Bluesky issues, never the password, and revoking it in Bluesky disconnects Antwork.',
        },
        {
          title: 'Video needs a confirmed email',
          body: `${BLUESKY_MAX_VIDEOS === 1 ? 'One video' : `Up to ${BLUESKY_MAX_VIDEOS} videos`} per post, up to ${BLUESKY_VIDEO_SIZE} and ${BLUESKY_VIDEO_LENGTH}. Bluesky refuses video from an account whose email is not confirmed, so confirm it before the first one.`,
        },
        {
          title: 'No view counts',
          body: 'Bluesky does not report views or impressions to anyone. Antwork reads likes, reposts, replies and quotes, so the agent judges a post by how people answered it rather than how many saw it.',
        },
      ],
      card: { who: 'Your account, via an app password', posts: `Up to ${BLUESKY_MAX_IMAGES} images or ${BLUESKY_MAX_VIDEOS} video` },
      prompts: [
        `Turn this LinkedIn post into a Bluesky post under ${n(PLATFORM_TEXT_LIMITS.bluesky, 'en')} characters.`,
        'Post this screenshot to Bluesky with a one-line caption.',
        'Schedule a Bluesky post about our launch for tomorrow at 9.',
        'Which of my Bluesky posts got the most replies?',
      ],
    },
    es: {
      lede: 'Bluesky es la única plataforma de aquí que cuenta los caracteres tal como se ven, y la única que Antwork conecta con una contraseña de aplicación.',
      only: [
        {
          title: `${n(PLATFORM_TEXT_LIMITS.bluesky, 'es')} caracteres, contados como se ven`,
          body: `Bluesky cuenta grafemas, así que un emoji o una letra con tilde es un carácter, no dos ni cuatro. El agente escribe hasta ${n(PLATFORM_TEXT_LIMITS.bluesky, 'es')} de esos, algo más de margen que X y mucho menos que en el resto.`,
        },
        {
          title: 'Una contraseña de aplicación, no una pantalla de acceso',
          body: 'Creas una contraseña de aplicación en Bluesky (Ajustes, Privacidad y seguridad, Contraseñas de aplicación) y la pegas una vez en Antwork. Antwork solo guarda la sesión que emite Bluesky, nunca la contraseña, y si la revocas en Bluesky, Antwork se desconecta.',
        },
        {
          title: 'El vídeo pide un email confirmado',
          body: `${BLUESKY_MAX_VIDEOS === 1 ? 'Un vídeo' : `Hasta ${BLUESKY_MAX_VIDEOS} vídeos`} por publicación, de hasta ${BLUESKY_VIDEO_SIZE} y ${BLUESKY_VIDEO_LENGTH}. Bluesky rechaza vídeos de una cuenta sin el email confirmado, así que confírmalo antes del primero.`,
        },
        {
          title: 'Sin recuento de vistas',
          body: 'Bluesky no da vistas ni impresiones a nadie. Antwork lee me gusta, reposts, respuestas y citas, así que el agente valora una publicación por cómo respondió la gente y no por cuántos la vieron.',
        },
      ],
      card: { who: 'Tu cuenta, con contraseña de aplicación', posts: `Hasta ${BLUESKY_MAX_IMAGES} imágenes o ${BLUESKY_MAX_VIDEOS} vídeo` },
      prompts: [
        `Convierte esta publicación de LinkedIn en una de Bluesky de menos de ${n(PLATFORM_TEXT_LIMITS.bluesky, 'es')} caracteres.`,
        'Publica esta captura en Bluesky con una línea de texto.',
        'Programa una publicación de Bluesky sobre el lanzamiento para mañana a las 9.',
        '¿Cuál de mis publicaciones de Bluesky tuvo más respuestas?',
      ],
    },
  },

  // Read against src/lib/platforms/discord (webhook publisher, no fetcher,
  // no metrics) and the `discord` rules, 2026-10-26.
  discord: {
    en: {
      lede: 'Discord is the only platform here that posts to a channel through a webhook, with nobody signed in.',
      only: [
        {
          title: 'A webhook, not an account',
          body: 'In Discord you open Server Settings, then Integrations, then Webhooks, make a webhook for the channel and copy its URL (you need the Manage Webhooks permission). Paste it into Antwork once. Posts appear under the name and avatar you gave the webhook, and deleting the webhook in Discord stops Antwork posting there.',
        },
        {
          title: 'Mentions never ping',
          body: 'Antwork sends every message with mentions switched off, so @everyone, @here and role mentions in a post show as text and notify nobody. A draft cannot page a whole server by accident.',
        },
        {
          title: `${DISCORD_FILE_SIZE} per file, whatever the server`,
          body: `Up to ${DISCORD_MAX_ITEMS} images and videos in one message, mixed, each at most ${DISCORD_FILE_SIZE}: Discord's limit for a server without boosts. A boosted server takes bigger files, but a webhook cannot tell which kind it posts to, so Antwork holds every file to the floor.`,
        },
        {
          title: 'It posts, and that is all',
          body: 'A webhook can send and delete its own messages and nothing else. Antwork cannot read the channel, so there are no reaction counts and no past posts for the agent to match: give it an announcement you liked as the example.',
        },
      ],
      card: { who: 'One channel, via its webhook', posts: `Text and up to ${DISCORD_MAX_ITEMS} images or videos` },
      prompts: [
        'Announce this release in our Discord channel, short, with the changelog link.',
        'Post these three screenshots to Discord with one line each.',
        'Schedule a Discord post reminding everyone about Friday\'s community call, for Friday at 9.',
        'Turn my LinkedIn post about the launch into a Discord announcement.',
      ],
    },
    es: {
      lede: 'Discord es la única plataforma de aquí que publica en un canal mediante un webhook, sin nadie que inicie sesión.',
      only: [
        {
          title: 'Un webhook, no una cuenta',
          body: 'En Discord abres Ajustes del servidor, luego Integraciones y luego Webhooks, creas un webhook para el canal y copias su URL (necesitas el permiso Gestionar webhooks). La pegas una vez en Antwork. Los mensajes salen con el nombre y el avatar que le diste al webhook, y si lo borras en Discord, Antwork deja de publicar allí.',
        },
        {
          title: 'Las menciones nunca avisan',
          body: 'Antwork envía cada mensaje con las menciones desactivadas, así que @everyone, @here y las menciones a roles se ven como texto y no notifican a nadie. Un borrador no puede avisar a todo un servidor por error.',
        },
        {
          title: `${DISCORD_FILE_SIZE} por archivo, sea cual sea el servidor`,
          body: `Hasta ${DISCORD_MAX_ITEMS} imágenes y vídeos en un mensaje, mezclados, de ${DISCORD_FILE_SIZE} como mucho cada uno: el límite de Discord para un servidor sin mejoras. Un servidor mejorado admite archivos más grandes, pero un webhook no sabe en cuál publica, así que Antwork aplica el mínimo a todos.`,
        },
        {
          title: 'Publica, y nada más',
          body: 'Un webhook puede enviar y borrar sus propios mensajes y nada más. Antwork no puede leer el canal, así que no hay recuento de reacciones ni mensajes anteriores que imitar: dale al agente como ejemplo un anuncio que te gustara.',
        },
      ],
      card: { who: 'Un canal, mediante su webhook', posts: `Texto y hasta ${DISCORD_MAX_ITEMS} imágenes o vídeos` },
      prompts: [
        'Anuncia esta versión en nuestro canal de Discord, corto, con el enlace al changelog.',
        'Publica estas tres capturas en Discord con una línea cada una.',
        'Programa un mensaje en Discord para recordar la llamada de la comunidad del viernes, el viernes a las 9.',
        'Convierte mi post de LinkedIn sobre el lanzamiento en un anuncio para Discord.',
      ],
    },
  },

  // Read against src/lib/platforms/mastodon (OAuth per server, fetcher,
  // metrics), weighted-count.ts and the `mastodon` rules, 2026-10-26.
  mastodon: {
    en: {
      lede: 'Mastodon is the only platform here where you pick the server, and the server sets the character limit.',
      only: [
        {
          title: 'Any server, signed in on its own page',
          body: 'You name your server, mastodon.social or any other, and sign in on that server\'s own login and consent screen. Antwork registers itself with each server the first time someone from it connects, so a small or self-run server works the same as the big ones.',
        },
        {
          title: 'Your server sets the limit',
          body: `${n(PLATFORM_TEXT_LIMITS.mastodon, 'en')} characters is Mastodon's default, and a server can choose its own. Antwork reads your server's limit when you connect and publishes up to it.`,
        },
        {
          title: 'A link costs the same however long it is',
          body: `Every link counts as ${MASTODON_URL_LENGTH} characters, and a mention of someone on another server, @name@server.social, counts only as @name. Antwork measures a draft the way your server will.`,
        },
        {
          title: 'Counted where you live',
          body: 'Posts go out public. Favourites, boosts and replies are counted as your home server sees them, so a reply from another server counts once it reaches yours. Mastodon counts no views for anyone.',
        },
      ],
      card: { who: 'Your account, on any server', posts: `Up to ${MASTODON_MAX_IMAGES} images or 1 video` },
      prompts: [
        'Rewrite this X post for Mastodon, with a couple of hashtags people there would follow.',
        'Post this screenshot to Mastodon with one line on what it shows.',
        'Schedule a Mastodon post about the new release for Tuesday at 10.',
        'Which of my Mastodon posts got the most boosts?',
      ],
    },
    es: {
      lede: 'Mastodon es la única plataforma de aquí donde eliges el servidor, y es el servidor quien fija el límite de caracteres.',
      only: [
        {
          title: 'Cualquier servidor, con su propio acceso',
          body: 'Indicas tu servidor, mastodon.social o cualquier otro, e inicias sesión en la pantalla de acceso y permisos de ese servidor. Antwork se registra en cada servidor la primera vez que alguien de allí se conecta, así que un servidor pequeño o propio funciona igual que los grandes.',
        },
        {
          title: 'Tu servidor fija el límite',
          body: `${n(PLATFORM_TEXT_LIMITS.mastodon, 'es')} caracteres es el valor por defecto de Mastodon, y cada servidor puede elegir el suyo. Antwork lee el límite de tu servidor al conectarte y publica hasta ese límite.`,
        },
        {
          title: 'Un enlace cuesta lo mismo sea cual sea su longitud',
          body: `Cada enlace cuenta como ${MASTODON_URL_LENGTH} caracteres, y una mención a alguien de otro servidor, @nombre@servidor.social, cuenta solo como @nombre. Antwork mide el borrador como lo hará tu servidor.`,
        },
        {
          title: 'Contado desde tu servidor',
          body: 'Las publicaciones salen públicas. Los favoritos, impulsos y respuestas se cuentan como los ve tu servidor, así que una respuesta desde otro servidor cuenta cuando llega al tuyo. Mastodon no cuenta visualizaciones para nadie.',
        },
      ],
      card: { who: 'Tu cuenta, en cualquier servidor', posts: `Hasta ${MASTODON_MAX_IMAGES} imágenes o 1 vídeo` },
      prompts: [
        'Reescribe este post de X para Mastodon, con un par de hashtags que allí se sigan.',
        'Publica esta captura en Mastodon con una línea sobre lo que muestra.',
        'Programa una publicación de Mastodon sobre la nueva versión para el martes a las 10.',
        '¿Cuál de mis publicaciones de Mastodon tuvo más impulsos?',
      ],
    },
  },

  // Read against src/lib/platforms/telegram (Antwork's bot, channels only,
  // subscriber count, no per-post metrics) and the `telegram` rules, 2026-10-26.
  telegram: {
    en: {
      lede: 'Telegram is the only platform here where Antwork posts through its own bot, and the only one with a shorter limit once you attach media.',
      only: [
        {
          title: 'Antwork\'s bot, made an admin',
          body: 'Add Antwork\'s bot to your channel as an administrator with Post messages (and Delete messages, so a post deleted in Antwork leaves the channel too), then name the channel: its @username, or its numeric id for a private one. No password or token of yours is involved. Groups and personal chats cannot be connected.',
        },
        {
          title: 'Two limits, never split',
          body: `A text post takes ${n(PLATFORM_TEXT_LIMITS.telegram, 'en')} characters; a caption on a photo, video or album takes ${n(TELEGRAM_CAPTION, 'en')}. Antwork never splits a long text into a caption and a second message, so a post with media is held to the caption limit from the draft on.`,
        },
        {
          title: `Albums of up to ${TELEGRAM_MAX_ITEMS}`,
          body: `Two to ${TELEGRAM_MAX_ITEMS} photos and MP4 videos go out together as one album, with the text on the first item. Photos up to ${TELEGRAM_PHOTO_SIZE}, videos up to ${TELEGRAM_VIDEO_SIZE}.`,
        },
        {
          title: 'Plain text, and a subscriber count',
          body: 'Text goes out exactly as written, with no Markdown or HTML formatting applied. Antwork reads the channel\'s subscriber count and nothing per post: no views, no reactions, and no past posts for the agent to match.',
        },
      ],
      card: { who: 'A channel you administer', posts: `Text, or up to ${TELEGRAM_MAX_ITEMS} photos and videos` },
      prompts: [
        'Post this week\'s update to my Telegram channel, in short paragraphs.',
        'Send these four photos to Telegram as one album with a short caption.',
        'Schedule a Telegram post with the event details for Thursday at 18:00.',
        'Turn my newsletter intro into a Telegram post that fits the caption limit with this image.',
      ],
    },
    es: {
      lede: 'Telegram es la única plataforma de aquí donde Antwork publica con su propio bot, y la única con un límite más corto cuando adjuntas archivos.',
      only: [
        {
          title: 'El bot de Antwork, como administrador',
          body: 'Añade el bot de Antwork a tu canal como administrador con Publicar mensajes (y Eliminar mensajes, para que un post borrado en Antwork desaparezca también del canal) y luego indica el canal: su @usuario, o su id numérico si es privado. No interviene ninguna contraseña ni token tuyo. No se pueden conectar grupos ni chats personales.',
        },
        {
          title: 'Dos límites, sin dividir',
          body: `Un post de texto admite ${n(PLATFORM_TEXT_LIMITS.telegram, 'es')} caracteres; el pie de una foto, un vídeo o un álbum, ${n(TELEGRAM_CAPTION, 'es')}. Antwork nunca parte un texto largo en un pie y un segundo mensaje, así que un post con archivos se ajusta al límite del pie desde el borrador.`,
        },
        {
          title: `Álbumes de hasta ${TELEGRAM_MAX_ITEMS}`,
          body: `De dos a ${TELEGRAM_MAX_ITEMS} fotos y vídeos MP4 salen juntos como un álbum, con el texto en el primero. Fotos de hasta ${TELEGRAM_PHOTO_SIZE}, vídeos de hasta ${TELEGRAM_VIDEO_SIZE}.`,
        },
        {
          title: 'Texto plano y el número de suscriptores',
          body: 'El texto sale tal cual lo escribes, sin aplicar formato Markdown ni HTML. Antwork lee el número de suscriptores del canal y nada por post: ni visualizaciones, ni reacciones, ni mensajes anteriores que el agente pueda imitar.',
        },
      ],
      card: { who: 'Un canal que administras', posts: `Texto, o hasta ${TELEGRAM_MAX_ITEMS} fotos y vídeos` },
      prompts: [
        'Publica la novedad de esta semana en mi canal de Telegram, en párrafos cortos.',
        'Envía estas cuatro fotos a Telegram como un álbum con un pie corto.',
        'Programa un post de Telegram con los detalles del evento para el jueves a las 18:00.',
        'Convierte la intro de mi newsletter en un post de Telegram que quepa en el pie con esta imagen.',
      ],
    },
  },

  // Read against src/lib/platforms/google-business (publisher, deleter, the
  // location picker in its callback) and the `google_business` rules,
  // 2026-10-31. No post fetcher and no metrics.
  google_business: {
    en: {
      lede: 'Google Business Profile is the only platform here that posts to a business listing rather than a feed: one account per location, and an update of text and at most one photo.',
      only: [
        {
          title: 'One account per location',
          body: 'Sign in with the Google account that owns or manages the profile, and Antwork lists every location it can reach. You tick the ones this workspace posts to, and each becomes its own account, so a chain of shops gets one update per shop.',
        },
        {
          title: 'Standard updates only, for now',
          body: `Antwork publishes the "update" post type: text up to ${n(PLATFORM_TEXT_LIMITS.google_business, 'en')} characters and up to ${GBP_MAX_PHOTOS} JPEG or PNG photo of up to ${GBP_PHOTO_SIZE}. Video, events, offers and call-to-action buttons are not supported yet.`,
        },
        {
          title: 'Verified locations publish',
          body: 'Google lets only a verified location publish. An unverified one is refused at publish with advice to verify it in your Business Profile first.',
        },
        {
          title: 'Delete reaches Google',
          body: 'Delete an update in Antwork and choose to remove it from Google Business Profile too, and it leaves your profile. Antwork reads no views, clicks or reviews, and no past updates for the agent to match.',
        },
      ],
      card: { who: 'The locations you manage', posts: `Text, and up to ${GBP_MAX_PHOTOS} photo` },
      prompts: [
        'Post our new weekend hours to every Google Business Profile location on Friday at 9:00.',
        'Write a short Google Business Profile update about the winter menu, with this photo.',
        'Schedule a Google Business Profile update for each shop saying we are closed on Monday for the holiday.',
        'Turn this week\'s newsletter intro into a Google Business Profile update under the character limit.',
      ],
    },
    es: {
      lede: 'Google Business Profile es la única plataforma de aquí que publica en la ficha de un negocio y no en un feed: una cuenta por ubicación y una novedad de texto y como mucho una foto.',
      only: [
        {
          title: 'Una cuenta por ubicación',
          body: 'Inicia sesión con la cuenta de Google que es propietaria o gestiona el perfil y Antwork muestra todas las ubicaciones a las que llega. Marcas las que publica este espacio y cada una pasa a ser su propia cuenta, así que una cadena de tiendas tiene una novedad por tienda.',
        },
        {
          title: 'Solo novedades estándar, de momento',
          body: `Antwork publica el tipo de post "novedad": texto de hasta ${n(PLATFORM_TEXT_LIMITS.google_business, 'es')} caracteres y hasta ${GBP_MAX_PHOTOS} foto JPEG o PNG de hasta ${GBP_PHOTO_SIZE}. Todavía no admite vídeo, eventos, ofertas ni botones de llamada a la acción.`,
        },
        {
          title: 'Publican las ubicaciones verificadas',
          body: 'Google solo deja publicar a una ubicación verificada. Una sin verificar se rechaza al publicar, con el aviso de verificarla antes en tu Perfil de Empresa.',
        },
        {
          title: 'Borrar llega a Google',
          body: 'Borra una novedad en Antwork, elige quitarla también de Google Business Profile y desaparece de tu perfil. Antwork no lee visualizaciones, clics ni reseñas, ni novedades anteriores que el agente pueda imitar.',
        },
      ],
      card: { who: 'Las ubicaciones que gestionas', posts: `Texto y hasta ${GBP_MAX_PHOTOS} foto` },
      prompts: [
        'Publica el nuevo horario de fin de semana en todas las ubicaciones de Google Business Profile el viernes a las 9:00.',
        'Escribe una novedad corta de Google Business Profile sobre la carta de invierno, con esta foto.',
        'Programa una novedad de Google Business Profile para cada tienda diciendo que cerramos el lunes por festivo.',
        'Convierte la intro de la newsletter de esta semana en una novedad de Google Business Profile dentro del límite de caracteres.',
      ],
    },
  },
  // Read against src/lib/platforms/slack (publisher, deleter, channels) and
  // the `slack` rules, 2026-11-04. One account per Slack workspace, the
  // channel chosen per post, posted as the person who connected it. No post
  // fetcher and no metrics.
  slack: {
    en: {
      lede: 'Slack is the only platform here where a post goes out under your own name in your team\'s workspace, to the channel you pick on each post.',
      only: [
        {
          title: 'Posted as you, not a bot',
          body: 'You sign in on Slack\'s own screen and allow Antwork to post as you. Each message appears under your name, in channels you are a member of, and is deleted the way you could delete it in Slack.',
        },
        {
          title: 'A channel per post',
          body: 'One account is one Slack workspace. Each post names its channel, public or private, from the channels you are in; a post without one goes to the last channel you used, and with neither it is refused before it is scheduled.',
        },
        {
          title: 'Text and files as one message',
          body: `Text up to ${n(PLATFORM_TEXT_LIMITS.slack, 'en')} characters and up to ${SLACK_MAX_FILES} images or videos of up to ${SLACK_FILE_SIZE} each arrive together as one message.`,
        },
        {
          title: 'Nothing read back',
          body: 'Antwork lists your channels and reads back only the files it uploaded, to link to the message. It reads no channel history, reactions or replies, so there are no metrics for Slack and no past messages for the agent to match.',
        },
      ],
      card: { who: 'You, in your Slack workspace', posts: `Text, and up to ${SLACK_MAX_FILES} files` },
      prompts: [
        'Post the release notes to #announcements in Slack on Friday at 10:00, with this screenshot.',
        'Write a short Slack message for #general reminding everyone about Thursday\'s demo.',
        'Schedule the launch post to LinkedIn and X, and a shorter version to #launch in Slack at the same time.',
        'Turn this week\'s changelog into a Slack message under the character limit.',
      ],
    },
    es: {
      lede: 'Slack es la única plataforma de aquí donde una publicación sale con tu propio nombre en el espacio de trabajo de tu equipo, en el canal que eliges en cada publicación.',
      only: [
        {
          title: 'Publicado como tú, no como un bot',
          body: 'Inicias sesión en la pantalla de Slack y permites que Antwork publique como tú. Cada mensaje aparece con tu nombre, en canales de los que eres miembro, y se borra como podrías borrarlo tú en Slack.',
        },
        {
          title: 'Un canal por publicación',
          body: 'Una cuenta es un espacio de trabajo de Slack. Cada publicación indica su canal, público o privado, entre los canales en los que estás; una sin canal va al último que usaste y, sin ninguno de los dos, se rechaza antes de programarla.',
        },
        {
          title: 'Texto y archivos en un mensaje',
          body: `Texto de hasta ${n(PLATFORM_TEXT_LIMITS.slack, 'es')} caracteres y hasta ${SLACK_MAX_FILES} imágenes o vídeos de hasta ${SLACK_FILE_SIZE} cada uno llegan juntos en un solo mensaje.`,
        },
        {
          title: 'No se lee nada de vuelta',
          body: 'Antwork lista tus canales y solo vuelve a leer los archivos que subió, para enlazar al mensaje. No lee el historial de los canales, ni reacciones ni respuestas, así que no hay métricas de Slack ni mensajes anteriores que el agente pueda imitar.',
        },
      ],
      card: { who: 'Tú, en tu espacio de trabajo de Slack', posts: `Texto y hasta ${SLACK_MAX_FILES} archivos` },
      prompts: [
        'Publica las notas de la versión en #announcements de Slack el viernes a las 10:00, con esta captura.',
        'Escribe un mensaje corto de Slack para #general recordando la demo del jueves.',
        'Programa el post del lanzamiento en LinkedIn y X, y una versión más corta en #launch de Slack a la misma hora.',
        'Convierte el changelog de esta semana en un mensaje de Slack dentro del límite de caracteres.',
      ],
    },
  },
}

/* -------------------------------------------------------------------------- */
/* Leaf copy — what depends on both halves of a pair                          */
/* -------------------------------------------------------------------------- */

/*
 * Earlier passes, before every leaf was re-checked on 2026-11-04:
 * - 2026-10-09: the first leaves, and Facebook and TikTok.
 * - 2026-10-10: ChatGPT x Facebook, Claude x YouTube and Claude x X.
 * - 2026-10-12: ChatGPT x Instagram and Claude x LinkedIn, against their SERPs.
 *   Google's AI Overview for `connect chatgpt to instagram` answers with
 *   analytics and inbox connectors (Windsor.ai, Supermetrics, Composio); none
 *   of its sources publishes. `claude linkedin` asks "How to connect Claude to
 *   LinkedIn for free?".
 * - 2026-10-21: Claude x LinkedIn and Claude x TikTok deepened to the standard
 *   of the Claude x YouTube leaf: price-first snippet, the self-hosted alternative named in the answer, and
 *   FAQ on the mechanics people ask about.
 * - 2026-10-22: ChatGPT x TikTok added; ChatGPT x Instagram / X / Facebook and
 *   Claude x YouTube rewritten around how the connect question is phrased,
 *   each with a question that answers it.
 * - 2026-10-23: Claude Code x LinkedIn and x Instagram.
 * - 2026-11-10: Claude Code x X. `claude code x` and `claude code twitter` 140/mo
 *   each (DataForSEO, US); the SERP for both is posting how-tos (OpenTweet,
 *   MCP Market skills, ClaudeLog's Twitter MCP), so the intent is publishing.
 */
/**
 * Every leaf, re-checked against the product 2026-11-04, when AI assistants
 * had started citing other tools' how-to pages dated late October for the
 * questions these pages answer. What changed in the product since they were
 * written: the Free/Pro plans (posts a month, the no-card trial, links on X),
 * comments (read and replied to on X, Bluesky, Mastodon and LinkedIn Company
 * Pages, read on YouTube, not yet on Instagram and Facebook),
 * Instagram Stories, YouTube custom thumbnails and watch time, TikTok stats
 * and past videos, and four more networks.
 */
const LEAF_NOV4_UPDATED = '2026-11-04'
/**
 * Titles, descriptions and openers aimed at the searched words (#3146, DataForSEO
 * 2026-11-20): `claude linkedin connector` 320/mo US, `claude instagram` and `chatgpt
 * instagram` 210/mo each.
 */
const LEAF_NOV20_UPDATED = '2026-11-20'
/**
 * ChatGPT x Facebook retitled to the connect query (#3243), and the es Claude x
 * Facebook and Claude x Instagram leaves (#3246).
 */
const LEAF_NOV23_UPDATED = '2026-11-23'
/**
 * ChatGPT x X opens on how to connect, in the subhead and the description,
 * and answers the plan and thread questions that follow it.
 * Claude x X and Claude Code x X answer the thread question the same way
 *.
 */
const LEAF_DEC2_UPDATED = '2026-12-02'
/**
 * The es ChatGPT x Instagram leaf rewritten around how the Spanish question is
 * typed (#192), in the shape of the es Claude x Instagram and Claude x
 * Facebook leaves, instead of a translation of the en page.
 */
const LEAF_DEC9_UPDATED = '2026-12-09'
/** "Pro", as the plan is sold. */
const PRO = PAID_PLAN_NAMES.builder
/** Every network a public page may name, in the rules file's order. */
const PUBLIC_PLATFORM_NAMES = PUBLIC_PLATFORMS.map((p) => getPlatformSpecs(p)?.displayName ?? p)
function listNames(names: string[], locale: AutomationLocale): string {
  const and = locale === 'es' ? 'y' : 'and'
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}` : names.join('')
}
/** Where Antwork reads and replies to comments for everyone today (`src/lib/comments/registry.ts`). */
const COMMENTS_LIVE: Record<AutomationLocale, string> = {
  en: `reads and replies to comments on X, Bluesky, Mastodon and LinkedIn Company Pages, and reads YouTube comments, on ${PRO} and during its trial`,
  es: `lee y responde comentarios en X, Bluesky, Mastodon y Páginas de empresa de LinkedIn, y lee los comentarios de YouTube, con ${PRO} y durante su prueba`,
}
/**
 * Seeing post numbers is a paid feature: Free has no analytics (`plans.json`
 * `analytics: false`, `analytics-access.ts`). Metrics are still collected on
 * Free, so drafting learns from them; only showing them is gated.
 */
const METRICS_PLAN: Record<AutomationLocale, string> = {
  en: `on ${PRO} or during its ${PLANS.trialDays}-day trial`,
  es: `con ${PRO} o durante su prueba de ${PLANS.trialDays} días`,
}
/** What the Free plan holds and what the trial and Pro add, from `plans.json`. */
const PLAN_LINE: Record<AutomationLocale, string> = {
  en:
    `Antwork's Free plan covers ${PLANS.free.accounts} connected social accounts and ${PLANS.free.postsPerMonth} posts a month, with no card. ` +
    `Every new account starts with a ${PLANS.trialDays}-day trial of ${PRO}, also with no card; ${PRO} is $${PLANS.builder.monthlyUsd} a month ` +
    `for ${PLANS.builder.accounts} accounts, with unlimited posts, analytics and comments.`,
  es:
    `El plan Free de Antwork incluye ${PLANS.free.accounts} cuentas sociales conectadas y ${PLANS.free.postsPerMonth} publicaciones al mes, sin tarjeta. ` +
    `Toda cuenta nueva empieza con una prueba de ${PLANS.trialDays} días de ${PRO}, también sin tarjeta; ${PRO} cuesta ${PLANS.builder.monthlyUsd} $ al mes ` +
    `por ${PLANS.builder.accounts} cuentas, con publicaciones ilimitadas, analítica y comentarios.`,
}
/**
 * "Is it free?", the usual follow-up once a leaf has told them the
 * connection exists. Every figure comes from `plans.json`; the claim that the
 * paid plans add unlimited posts, analytics and comments is held to that file
 * by `automation-pages.test.ts`. `linkText` is the part the page links to
 * /pricing, and `answer` (the FAQPage JSON-LD text) is `lead + linkText + tail`.
 */
export function freePlanFaq(
  l: AutomationLocale,
  clientName: string
): { question: string; answer: string; lead: string; linkText: string; tail: string } {
  const lead =
    l === 'es'
      ? `Sí. El plan Free de Antwork incluye ${PLANS.free.accounts} cuentas sociales conectadas y ` +
        `${PLANS.free.postsPerMonth} publicaciones al mes, sin tarjeta, y conectar ${clientName} funciona en todos ` +
        `los planes. Los planes de pago añaden publicaciones ilimitadas, analítica y comentarios, desde ${PRO} a ` +
        `${PLANS.builder.monthlyUsd} $ al mes por ${PLANS.builder.accounts} cuentas, y toda cuenta nueva empieza ` +
        `con una prueba de ${PLANS.trialDays} días de ${PRO}, sin tarjeta. Todos los planes están en la `
      : `Yes. Antwork's Free plan covers ${PLANS.free.accounts} connected social accounts and ` +
        `${PLANS.free.postsPerMonth} posts a month, with no card, and connecting ${clientName} works on every plan. ` +
        `The paid plans add unlimited posts, analytics and comments, from ${PRO} at $${PLANS.builder.monthlyUsd} a ` +
        `month for ${PLANS.builder.accounts} accounts, and every new account starts with a ${PLANS.trialDays}-day ` +
        `trial of ${PRO}, no card needed. Every plan is on the `
  const linkText = l === 'es' ? 'página de precios' : 'pricing page'
  const tail = '.'
  return {
    question: l === 'es' ? '¿Es gratis?' : 'Is it free?',
    answer: lead + linkText + tail,
    lead,
    linkText,
    tail,
  }
}

/**
 * Leaves that keep their FAQ as it was, "Do I need a paid account?" and all,
 * because a change of their own is still being measured (or, for ChatGPT x
 * Facebook in English, the leaf already asks it). Keyed `<locale>:<client>/<platform>`.
 */
export const FREE_FAQ_HELD_OUT: ReadonlySet<string> = new Set([
  'en:claude-desktop/youtube',
  'en:claude-desktop/linkedin',
  'en:chatgpt/facebook',
  'es:claude-desktop/facebook',
  'es:claude-desktop/instagram',
])

/** Whether a leaf's FAQ carries the "Is it free?" entry. */
export function hasFreePlanFaq(client: string, platform: string, l: AutomationLocale): boolean {
  return hasAutomationLeafPage(client, platform) && !FREE_FAQ_HELD_OUT.has(`${l}:${client}/${platform}`)
}

/**
 * What each plan allows on X, from `plans.json` and the daily caps: Free's X
 * posts come out of its monthly posts and carry no link; each paid plan has
 * its own X posts and link posts a billing cycle (the /pricing and
 * /docs/limits rows read the same fields).
 */
const X_PLAN_LINE: Record<AutomationLocale, string> = (() => {
  const n = (v: number | null, l: AutomationLocale) => (v ?? 0).toLocaleString(l === 'es' ? 'es-ES' : 'en-US')
  const paid = (l: AutomationLocale) =>
    listNames(
      PAID_PLANS.map((p) =>
        l === 'es'
          ? `${PAID_PLAN_NAMES[p]} ${n(PLANS[p].x.fairUsePostsPerMonth, l)} (${n(PLANS[p].x.linkPostsPerMonth, l)} con enlace)`
          : `${PAID_PLAN_NAMES[p]} ${n(PLANS[p].x.fairUsePostsPerMonth, l)} (${n(PLANS[p].x.linkPostsPerMonth, l)} with a link)`
      ),
      l
    )
  return {
    en:
      `On Free, X posts come out of the plan's ${PLANS.free.postsPerMonth} posts a month, at most ` +
      `${DAILY_POST_CAPS.free.x} a day per X account, and none can carry a link. Each paid plan includes X posts ` +
      `per billing cycle: ${paid('en')}. On a paid plan or the trial an X account can publish up to ` +
      `${DAILY_POST_CAPS.paid.x} posts in any 24 hours, and past the included posts or links, X credits from the ` +
      `Billing page cover the rest.`,
    es:
      `En Free, los posts de X salen de las ${PLANS.free.postsPerMonth} publicaciones al mes del plan, con un máximo ` +
      `de ${DAILY_POST_CAPS.free.x} al día por cuenta de X, y ninguno puede llevar enlace. Cada plan de pago incluye ` +
      `posts de X por ciclo de facturación: ${paid('es')}. Con un plan de pago o la prueba, una cuenta de X puede ` +
      `publicar hasta ${DAILY_POST_CAPS.paid.x} posts en cualquier periodo de 24 horas, y más allá de los posts o ` +
      `enlaces incluidos, los créditos de X de la página de Facturación cubren el resto.`,
  }
})()
/** What a video attached in the ChatGPT chat can weigh: streamed to storage, so the upload cap ("1 GB"). */
const CHATGPT_FILE_CAP = formatUploadCap(MAX_VIDEO_PDF_UPLOAD_BYTES)


/**
 * Keyed `<client>/<platform>`, one entry per `AUTOMATION_LEAF_PAGES` pair.
 * `automation-pages.test.ts` fails if a leaf has no entry here, because a leaf
 * without its own answer is exactly the thin page the 128 were.
 */
export const LEAF_ANGLE: Record<string, Record<AutomationLocale, LeafAngle>> = {
  'claude-desktop/linkedin': {
    en: {
      // Retitled 2026-10-21 to the YouTube leaf's shape: the query names first
      // (`linkedin mcp`, `claude linkedin connector`), then the price, the
      // usual follow-up question.
      // Retitled 2026-11-20 (#3146) to lead with `claude linkedin connector`
      // (320/mo US, 880 in October).
      title: 'Claude LinkedIn Connector: Post & Schedule Free | Antwork',
      description:
        `Claude has no official LinkedIn connector. Antwork adds one on LinkedIn's API, free for ${PLANS.free.accounts} accounts with no card: Claude drafts, schedules and publishes to your profile or Company Page.`,
      h1: ['Post to LinkedIn from', 'Claude', ''],
      subhead:
        'Claude drafts your next LinkedIn post in the chat, shows it to you, and schedules or publishes it to your profile or Company Page once you approve. No copying drafts between tabs.',
      answer:
        `Claude has no official LinkedIn connector, but it can post to LinkedIn through Antwork, a ` +
        `third-party Claude LinkedIn connector built on the Model Context Protocol (MCP). Setup takes three ` +
        `steps: paste one URL into Claude's Add custom connector dialog, approve LinkedIn once on LinkedIn's own ` +
        `OAuth screen, and ask Claude for a post. From then on Claude drafts, schedules and publishes posts to your personal LinkedIn ` +
        `profile or to a Company Page you manage, from inside the conversation. Antwork calls LinkedIn's ` +
        `official API with the scopes you granted (w_member_social for your profile, w_organization_social ` +
        `for Company Pages), so ` +
        `there is no API key to generate, no browser extension to install, and no logged-in browser session ` +
        `being driven on your behalf.`,
      boundary:
        `Antwork is a publishing connector, not a prospecting one. It drafts, schedules and publishes posts, ` +
        `reads the engagement on posts you own (${METRICS_PLAN.en}), and replies to comments on a Company Page's posts. It does not ` +
        `comment on other people's posts, read comments on a personal profile, search ` +
        `or scrape profiles, enrich leads, send connection requests, or send direct messages.`,
      native:
        `Neither Anthropic nor LinkedIn publishes a LinkedIn connector or MCP server for Claude, so every option is ` +
        `third-party. Most LinkedIn MCP servers on GitHub either drive your logged-in browser session, which ` +
        `LinkedIn's User Agreement prohibits, or need you to register your own LinkedIn developer app and paste ` +
        `its token. Antwork is hosted on LinkedIn's official API instead: you add it from Claude's connector ` +
        `settings, approve LinkedIn on its own consent screen, and its tools appear like any other.`,
      faq: [
        {
          question: 'Is there an official Claude LinkedIn connector?',
          answer:
            `Not an official one. Neither Anthropic nor LinkedIn ships a LinkedIn connector for Claude. Claude ` +
            `supports custom connectors over the Model Context Protocol (MCP), and Antwork is a third-party ` +
            `LinkedIn connector built on it: you add Antwork's server URL in Claude's connector settings, approve ` +
            `LinkedIn once on LinkedIn's own consent screen, and Claude can then draft, schedule and publish posts ` +
            `to your profile or Company Page through LinkedIn's official API.`,
        },
        {
          question: 'How do I give Claude access to my LinkedIn profile?',
          answer:
            'Through a connector, never a password. Add Antwork as a custom connector in Claude (Customize, then Connectors, then Add, then Add custom connector, and paste the server URL), then ask Claude to connect LinkedIn. LinkedIn\'s own consent screen opens; once you approve it, Claude can publish to your profile or to a Page you manage. What it gets is permission to post and to read the engagement on your own posts, not your inbox or anyone else\'s profile.',
        },
        {
          question: 'Will connecting Claude get my LinkedIn account restricted?',
          answer:
            `Antwork is not the kind of access LinkedIn restricts, and LinkedIn does not block Claude specifically. What it restricts is automated access to the site ` +
            `itself: the LinkedIn User Agreement prohibits scraping and driving linkedin.com with bots, ` +
            `extensions or browser automation, and that is what most Claude-to-LinkedIn setups are built on. ` +
            `Antwork never touches the website. It calls LinkedIn's official API with a token you granted on ` +
            `LinkedIn's own consent screen, so what LinkedIn sees is an authorized application using the ` +
            `scopes you approved: w_member_social to post as you, w_organization_social to post as a Page you ` +
            `manage.`,
        },
        {
          question: 'How do I connect Claude to LinkedIn for free?',
          answer:
            `Both halves have a free tier. The free Claude plan allows one custom connector, which is enough for ` +
            `Antwork, and Antwork's Free plan covers ${PLANS.free.accounts} connected social accounts and ` +
            `${PLANS.free.postsPerMonth} posts a month, with no card. Add ` +
            `Antwork's server URL under Customize, then Connectors, then Add, then Add custom connector, sign in, and ask ` +
            `Claude to connect LinkedIn. You approve LinkedIn once on its own consent screen; there is no LinkedIn ` +
            `developer app to register and no API key to pay for.`,
        },
        {
          question: 'Why is the connector not found in Claude?',
          answer:
            `On the free Claude plan you can add one custom connector, so if another one already uses that ` +
            `slot, the new one cannot be added until you remove it. Pro, Max, Team and Enterprise have no such ` +
            `limit. The option sits under Customize, then Connectors, then Add, then Add custom connector. If the dialog is ` +
            `there but Antwork's ` +
            `tools never appear after you add it, the OAuth approval did not finish: open the connector again ` +
            `and complete the browser consent screen.`,
        },
        {
          question: 'Can Claude read my LinkedIn messages or other people\'s profiles?',
          answer:
            `No. Antwork requests only the scopes it needs to publish on your behalf and to read engagement on ` +
            `your own posts. It never receives your LinkedIn password, it has no messaging scope so it cannot ` +
            `open your inbox or your direct messages, and it cannot look up anyone else's profile. You can ` +
            `revoke the connection from LinkedIn at any time and the token stops working immediately.`,
        },
        {
          question: 'Can Claude post a PDF carousel to LinkedIn?',
          answer:
            `Yes. Attach a PDF and Antwork publishes it as a LinkedIn document post, the carousel readers swipe ` +
            `through in the feed, up to ${LINKEDIN_PDF_SIZE}. A document post is the PDF and your text only, so ` +
            `post images separately: a regular post takes up to ${LINKEDIN_MAX_IMAGES} images, or one video, ` +
            `never both.`,
        },
        {
          question: 'Can Claude tag people or Company Pages in a LinkedIn post?',
          answer:
            `Yes, when Antwork has their LinkedIn ID. A mention goes out as a real LinkedIn tag when the post ` +
            `carries the person's or Page's LinkedIn URN; give Claude the URN and it attaches the tag, and in the ` +
            `Antwork composer typing @ offers the accounts connected to your workspace. A name without an ID is ` +
            `posted as plain text, and a PDF document post carries no tags.`,
        },
        {
          question: 'Does Claude read my past LinkedIn posts to match my voice?',
          answer:
            `For a Company Page, yes: Antwork reads the Page's recent posts from LinkedIn and Claude writes to ` +
            `match them. For a personal profile, LinkedIn does not let apps read your post history, so Claude ` +
            `learns from the posts you publish through Antwork. Until there are some, paste two or three posts ` +
            `you like into the chat and Claude follows those.`,
        },
        {
          question: 'How many LinkedIn posts can Claude schedule?',
          answer:
            `On the Free plan, ${PLANS.free.postsPerMonth} posts a month across your accounts. ${PRO} and the ` +
            `plans above have no monthly limit, and each LinkedIn account can publish up to ` +
            `${DAILY_POST_CAPS.paid.linkedin} posts in any 24 hours. Each post can run to ` +
            `${PLATFORM_TEXT_LIMITS.linkedin.toLocaleString('en-US')} characters, scheduled up to ` +
            `${MAX_SCHEDULE_DAYS} days ahead. Antwork publishes at the time ` +
            `you gave Claude, whether or not the chat is still open, and you can move or cancel a scheduled post ` +
            `from the chat or the web app.`,
        },
        {
          question: 'Can Claude reply to comments on my LinkedIn posts?',
          answer:
            `On a Company Page, yes. Ask Claude what people said under a post and it reads the latest comments; ` +
            `ask it to answer one and it writes the reply, shows you the exact text, and posts it as the Page once ` +
            `you approve. On a personal profile, no: LinkedIn shares comments with apps only for Company Pages. ` +
            `Comments come with ${PRO} and its ${PLANS.trialDays}-day trial, not the Free plan.`,
        },
      ],
      updated: LEAF_NOV20_UPDATED,
    },
    es: {
      title: 'Conectar Claude con LinkedIn: conector gratis | Antwork',
      description:
        `Antwork es gratis para ${PLANS.free.accounts} cuentas, sin tarjeta: Claude redacta, programa y publica en tu perfil o Página de empresa de LinkedIn con su API oficial.`,
      h1: ['Publica en LinkedIn desde', 'Claude', ''],
      subhead:
        'Claude redacta tu próxima publicación de LinkedIn en el chat, te la enseña y la programa o publica en tu perfil o tu Página de empresa cuando la apruebas. Sin copiar borradores entre pestañas.',
      answer:
        `Sí. Claude puede publicar en LinkedIn a través de Antwork, un conector sobre Model Context Protocol ` +
        `(MCP). Pegas una URL en el diálogo Add custom connector de Claude, apruebas LinkedIn una vez en la ` +
        `propia pantalla de OAuth de LinkedIn, y a partir de ahí Claude redacta, programa y publica en tu ` +
        `perfil personal de LinkedIn o en una Página de empresa que gestiones, desde la conversación. Antwork ` +
        `llama a la API oficial de LinkedIn con los permisos que concediste (w_member_social para tu perfil, ` +
        `w_organization_social para Páginas de empresa), así que no hay clave de API que generar, ni extensión ` +
        `de navegador que instalar, ni ` +
        `una sesión abierta del navegador que alguien maneje por ti.`,
      boundary:
        `Antwork es un conector de publicación, no de prospección. Redacta, programa y publica, lee el ` +
        `engagement de las publicaciones que son tuyas (${METRICS_PLAN.es}) y responde a comentarios en las de una Página de empresa. ` +
        `No comenta en publicaciones de otras personas, no lee comentarios de un perfil personal, no busca ` +
        `ni extrae perfiles, no enriquece leads, no envía invitaciones y no manda mensajes directos.`,
      native:
        `Ni Anthropic ni LinkedIn publican un conector o servidor MCP de LinkedIn para Claude, así que todas las ` +
        `opciones son de terceros. La mayoría de servidores MCP de LinkedIn en GitHub manejan tu sesión abierta ` +
        `del navegador, algo que prohíbe el Acuerdo de Usuario de LinkedIn, o te piden registrar tu propia app de ` +
        `desarrollador de LinkedIn y pegar su token. Antwork, en cambio, está alojado sobre la API oficial de ` +
        `LinkedIn: lo añades desde los ajustes de conectores de Claude, apruebas LinkedIn en su propia pantalla ` +
        `de consentimiento y sus herramientas aparecen como las demás.`,
      faq: [
        {
          question: '¿Existe un conector de LinkedIn para Claude?',
          answer:
            `No uno oficial. Ni Anthropic ni LinkedIn ofrecen un conector de LinkedIn para Claude. Claude admite ` +
            `conectores personalizados sobre Model Context Protocol (MCP), y Antwork es un conector de LinkedIn ` +
            `de terceros construido sobre él: añades la URL del servidor de Antwork en los ajustes de conectores ` +
            `de Claude, apruebas LinkedIn una vez en su propia pantalla de consentimiento, y Claude ya puede ` +
            `redactar, programar y publicar en tu perfil o tu Página de empresa a través de la API oficial de ` +
            `LinkedIn.`,
        },
        {
          question: '¿Cómo le doy a Claude acceso a mi perfil de LinkedIn?',
          answer:
            'Con un conector, nunca con una contraseña. Añade Antwork como conector personalizado en Claude (Customize, luego Connectors, luego Add, luego Add custom connector, y pega la URL del servidor) y pídele a Claude que conecte LinkedIn. Se abre la propia pantalla de consentimiento de LinkedIn; cuando la apruebas, Claude puede publicar en tu perfil o en una Página que gestiones. Lo que obtiene es permiso para publicar y para leer el engagement de tus propias publicaciones, no tu bandeja de entrada ni el perfil de nadie más.',
        },
        {
          question: '¿Conectar Claude puede hacer que LinkedIn restrinja mi cuenta?',
          answer:
            `Antwork no es el tipo de acceso que LinkedIn restringe, y LinkedIn no bloquea a Claude en particular. Lo que restringe es el acceso automatizado al propio ` +
            `sitio: el Acuerdo de Usuario de LinkedIn prohíbe el scraping y manejar linkedin.com con bots, ` +
            `extensiones o automatización del navegador, que es justo sobre lo que están construidos la ` +
            `mayoría de montajes de Claude con LinkedIn. Antwork no toca la web. Llama a la API oficial de ` +
            `LinkedIn con un token que concediste en la pantalla de consentimiento de LinkedIn, así que lo que ` +
            `LinkedIn ve es una aplicación autorizada usando los permisos que aprobaste: w_member_social para ` +
            `publicar como tú, w_organization_social para publicar como una Página que gestionas.`,
        },
        {
          question: '¿Cómo conecto Claude con LinkedIn gratis?',
          answer:
            `Las dos partes tienen un plan gratuito. El plan gratuito de Claude permite un conector personalizado, ` +
            `que basta para Antwork, y el plan Free de Antwork incluye ${PLANS.free.accounts} cuentas sociales ` +
            `conectadas y ${PLANS.free.postsPerMonth} publicaciones al mes, sin tarjeta. Añade la URL del servidor ` +
            `de Antwork en Customize, luego Connectors, luego Add, luego Add custom ` +
            `connector, inicia sesión y pídele a Claude que conecte LinkedIn. Apruebas LinkedIn una vez en su propia ` +
            `pantalla de consentimiento; no hay app de desarrollador de LinkedIn que registrar ni clave de API que pagar.`,
        },
        {
          question: '¿Por qué no aparece el conector en Claude?',
          answer:
            `En el plan gratuito de Claude puedes añadir un conector personalizado, así que si ya lo ocupa ` +
            `otro, no podrás añadir el nuevo hasta quitarlo. Pro, Max, Team y Enterprise no tienen ese límite. ` +
            `La opción está en Customize, luego Connectors, luego Add, luego Add custom connector. Si el diálogo ` +
            `sí está pero las herramientas de Antwork no aparecen tras añadirlo, la autorización de OAuth no ` +
            `llegó a completarse: abre el conector otra vez y termina la pantalla de consentimiento.`,
        },
        {
          question: '¿Puede Claude leer mis mensajes de LinkedIn o los perfiles de otras personas?',
          answer:
            `No. Antwork pide solo los permisos que necesita para publicar en tu nombre y leer el engagement de ` +
            `tus propias publicaciones. Nunca recibe tu contraseña de LinkedIn, no tiene permiso de mensajería ` +
            `así que no puede abrir tu bandeja ni tus mensajes directos, y no puede consultar el perfil de ` +
            `nadie más. Puedes revocar la conexión desde LinkedIn cuando quieras y el token deja de funcionar ` +
            `al instante.`,
        },
        {
          question: '¿Puede Claude publicar un carrusel en PDF en LinkedIn?',
          answer:
            `Sí. Adjunta un PDF y Antwork lo publica como publicación de documento de LinkedIn, el carrusel que ` +
            `se desliza en el feed, de hasta ${LINKEDIN_PDF_SIZE}. Una publicación de documento lleva solo el PDF ` +
            `y tu texto, así que las imágenes van aparte: una publicación normal admite hasta ` +
            `${LINKEDIN_MAX_IMAGES} imágenes o un vídeo, nunca las dos cosas.`,
        },
        {
          question: '¿Puede Claude etiquetar a personas o Páginas de empresa en LinkedIn?',
          answer:
            `Sí, cuando Antwork tiene su identificador de LinkedIn. Una mención sale como etiqueta real de ` +
            `LinkedIn cuando la publicación lleva el URN de LinkedIn de esa persona o Página; dale el URN a ` +
            `Claude y añade la etiqueta, y en el editor de Antwork, al escribir @, te ofrece las cuentas ` +
            `conectadas a tu espacio. Un nombre sin identificador se publica como texto normal, y una publicación ` +
            `de documento en PDF no lleva etiquetas.`,
        },
        {
          question: '¿Lee Claude mis publicaciones anteriores de LinkedIn para imitar mi voz?',
          answer:
            `En una Página de empresa, sí: Antwork lee de LinkedIn las publicaciones recientes de la Página y ` +
            `Claude escribe en esa línea. En un perfil personal, LinkedIn no deja que las apps lean tu historial, ` +
            `así que Claude aprende de las publicaciones que haces a través de Antwork. Mientras no haya ninguna, ` +
            `pega en el chat dos o tres publicaciones que te gusten y Claude las sigue.`,
        },
        {
          question: '¿Cuántas publicaciones de LinkedIn puede programar Claude?',
          answer:
            `En el plan Free, ${PLANS.free.postsPerMonth} publicaciones al mes entre todas tus cuentas. ${PRO} y ` +
            `los planes superiores no tienen límite mensual, y cada cuenta de LinkedIn puede publicar hasta ` +
            `${DAILY_POST_CAPS.paid.linkedin} veces en 24 horas. ` +
            `Cada una puede llegar a ${PLATFORM_TEXT_LIMITS.linkedin.toLocaleString('es-ES')} caracteres, ` +
            `programada con hasta ${MAX_SCHEDULE_DAYS} días de antelación. ` +
            `Antwork publica a la hora que le diste a Claude, aunque el chat ya esté cerrado, y puedes mover o ` +
            `cancelar una publicación programada desde el chat o la app web.`,
        },
        {
          question: '¿Puede Claude responder a los comentarios de mis publicaciones de LinkedIn?',
          answer:
            `En una Página de empresa, sí. Pregúntale a Claude qué dijo la gente bajo una publicación y lee los ` +
            `últimos comentarios; pídele que conteste uno y escribe la respuesta, te enseña el texto exacto y la ` +
            `publica como la Página cuando la apruebas. En un perfil personal, no: LinkedIn solo comparte los ` +
            `comentarios con las apps en las Páginas de empresa. Los comentarios vienen con ${PRO} y su prueba de ` +
            `${PLANS.trialDays} días, no con el plan Free.`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
  },
  'claude-desktop/instagram': {
    en: {
      title: 'Claude Instagram Connector: Post to Instagram From Claude | Antwork',
      description:
        `Yes, Claude can post to Instagram. Antwork connects Claude to your Business or Creator account, so Claude captions, schedules and publishes from the chat. Free for ${PLANS.free.accounts} accounts, no API key.`,
      h1: ['Post to Instagram from', 'Claude', ''],
      subhead:
        'Claude writes the caption in the voice of your recent posts, attaches your photos or video, and schedules or publishes to your Business or Creator account once you approve, without leaving the chat.',
      answer:
        'Yes. Claude can post to Instagram through Antwork, a Model Context Protocol (MCP) connector. You add Antwork\'s server URL as a custom connector in Claude, connect your Instagram professional account (Business or Creator) once on Instagram\'s own login screen, and from then on Claude writes captions, schedules and publishes posts, carousels, Reels and Stories from inside the conversation. Every post is saved as a draft first and goes out only when you approve it. Antwork uses Instagram\'s official publishing API with the permissions you granted, so there is no password to share, no API key to paste, no Facebook Page to link and no browser extension driving your logged-in Instagram.',
      boundary:
        `Antwork publishes and schedules to your own Instagram account and reads the engagement on your own posts (${METRICS_PLAN.en}). It does not browse or scrape other accounts, send or read direct messages, follow or like on your behalf, delete a live post, or read and reply to comments.`,
      native:
        'Claude does not post to Instagram on its own, and Anthropic does not ship an Instagram connector. Claude supports custom connectors over MCP, and Antwork is one built for publishing: you add it from Claude\'s connector settings and its tools appear like any other, with no browser extension and no API key.',
      faq: [
        {
          question: 'Can Claude AI access Instagram?',
          answer:
            `Not on its own. Claude has no built-in Instagram access; it reaches Instagram through a connector you add. With Antwork connected, Claude can publish to your Instagram professional account and read how your own posts performed (${METRICS_PLAN.en}). It cannot browse Instagram, see other accounts or open your direct messages.`,
        },
        {
          question: 'How do I set up Claude for Instagram?',
          answer:
            'Add Antwork as a custom connector in Claude (Customize, then Connectors, then Add, then Add custom connector, and paste the server URL), sign in to Antwork, then ask Claude to connect Instagram. Instagram\'s own login screen opens; approve it with your Business or Creator account and Claude can draft and post from then on. The free Claude plan allows one custom connector.',
        },
        {
          question: 'Can Claude post to social media?',
          answer:
            `Yes, through a connector. With Antwork, Claude publishes to ${listNames(PUBLIC_PLATFORM_NAMES, 'en')} from the same conversation, each account connected once through that platform's own sign-in. Drafting and publishing are separate steps, so a post goes out when you ask, or on a schedule you set up.`,
        },
        {
          question: 'Can I connect a personal Instagram account?',
          answer:
            'No. Instagram only lets third-party apps publish to professional accounts, Business or Creator. Switching an account to Creator is free and done in Instagram\'s own settings. You do not need a Facebook Page: Antwork connects through Instagram\'s own login.',
        },
        {
          question: 'What can Claude post to Instagram?',
          answer:
            'Single photo or video posts, carousels of up to ten items that can mix images and video, Reels, and Stories. Instagram takes only JPEG images, and Antwork converts a PNG or WebP to JPEG at publish. Claude can also tag public Instagram accounts on a photo or a Reel. Claude writes the caption and the hashtags; the photos and video are yours.',
        },
        {
          question: 'Can Claude reply to comments on Instagram?',
          answer:
            `No. Reading and replying to Instagram comments needs a Meta permission Antwork does not have, so comments stay in the Instagram app. Antwork already ${COMMENTS_LIVE.en}. It never reads or sends Instagram direct messages.`,
        },
        {
          question: 'Can Claude delete an Instagram post?',
          answer:
            'Not once it is live: Instagram does not let apps connected through Instagram\'s login delete posts, so a published post is removed in the Instagram app. A draft or a scheduled post that has not gone out yet can be deleted from the chat.',
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      // 2026-11-23 (#3246): the old 78-character title was cut in the SERP. Same shape
      // as the Facebook leaf: the searched words first, then the answer and
      // the free allowance.
      title: 'Conectar Claude con Instagram: publica gratis | Antwork',
      description:
        `Sí, Claude puede publicar en Instagram. Antwork es gratis para ${PLANS.free.accounts} cuentas, sin tarjeta: conectas tu cuenta de Empresa o Creador y Claude escribe, programa y publica cuando lo apruebas.`,
      h1: ['Publica en Instagram desde', 'Claude', ''],
      subhead:
        'Claude escribe el pie de foto con la voz de tus publicaciones recientes, adjunta tus fotos o tu vídeo y programa o publica en tu cuenta de Empresa o Creador cuando lo apruebas, sin salir del chat.',
      answer:
        'Sí. Para conectar Claude con Instagram usas Antwork, un conector sobre Model Context Protocol (MCP) con el que Claude publica directamente en tu cuenta. Son tres pasos: añades la URL del servidor de Antwork como conector personalizado en Claude, conectas tu cuenta profesional de Instagram (Empresa o Creador) una vez en la propia pantalla de inicio de sesión de Instagram y le pides a Claude una publicación. A partir de ahí Claude escribe pies de foto, programa y publica posts, carruseles, Reels e historias desde la conversación. Cada publicación se guarda antes como borrador y solo sale cuando la apruebas. Antwork usa la API oficial de publicación de Instagram con los permisos que concediste, así que no hay contraseña que compartir, ni clave de API que pegar, ni Página de Facebook que vincular, ni una extensión de navegador manejando tu sesión de Instagram.',
      boundary:
        `Antwork publica y programa en tu propia cuenta de Instagram y lee el engagement de tus propias publicaciones (${METRICS_PLAN.es}). No navega ni extrae datos de otras cuentas, no lee ni envía mensajes directos, no sigue ni da me gusta en tu nombre, no borra una publicación ya publicada y no lee ni responde comentarios.`,
      native:
        'Claude no publica en Instagram por sí solo, y Anthropic no ofrece un conector de Instagram. Claude admite conectores personalizados sobre MCP, y Antwork es uno pensado para publicar: lo añades desde los ajustes de conectores de Claude y sus herramientas aparecen como las demás, sin extensión de navegador ni clave de API.',
      faq: [
        {
          question: '¿Puede Claude acceder a Instagram?',
          answer:
            'Por sí solo, no. Claude no trae acceso a Instagram; llega a través de un conector que añades tú. Con Antwork conectado, Claude puede publicar en tu cuenta profesional de Instagram y leer cómo rindieron tus propias publicaciones. No puede navegar por Instagram, ver otras cuentas ni abrir tus mensajes directos.',
        },
        {
          question: '¿Cómo conecto Claude con Instagram?',
          answer:
            'Añade Antwork como conector personalizado en Claude (Customize, luego Connectors, luego Add, luego Add custom connector, y pega la URL del servidor), inicia sesión en Antwork y pídele a Claude que conecte Instagram. Se abre la propia pantalla de inicio de sesión de Instagram; apruébala con tu cuenta de Empresa o Creador y Claude podrá redactar y publicar desde entonces. El plan gratuito de Claude permite un conector personalizado.',
        },
        {
          question: '¿Puede Claude publicar en redes sociales?',
          answer:
            `Sí, mediante un conector. Con Antwork, Claude publica en ${listNames(PUBLIC_PLATFORM_NAMES, 'es')} desde la misma conversación, con cada cuenta conectada una vez con el inicio de sesión de su plataforma. Redactar y publicar son pasos separados, así que una publicación sale cuando tú lo pides, o según lo que dejes programado.`,
        },
        {
          question: '¿Puedo conectar una cuenta personal de Instagram?',
          answer:
            'No. Instagram solo permite que apps de terceros publiquen en cuentas profesionales, de Empresa o de Creador. Pasar una cuenta a Creador es gratis y se hace en los propios ajustes de Instagram. No necesitas una Página de Facebook: Antwork se conecta con el propio inicio de sesión de Instagram.',
        },
        {
          question: '¿Qué puede publicar Claude en Instagram?',
          answer:
            'Publicaciones de una foto o un vídeo, carruseles de hasta diez elementos que pueden mezclar imágenes y vídeo, Reels e historias. Instagram solo acepta imágenes JPEG, y Antwork convierte un PNG o WebP a JPEG al publicar. Claude también puede etiquetar cuentas públicas de Instagram en una foto o un Reel. Claude escribe el pie de foto y los hashtags; las fotos y los vídeos son tuyos.',
        },
        {
          question: '¿Puede Claude responder a comentarios en Instagram?',
          answer:
            `No. Leer y responder comentarios de Instagram necesita un permiso de Meta que Antwork no tiene, así que los comentarios se quedan en la app de Instagram. Antwork ya ${COMMENTS_LIVE.es}. Nunca lee ni envía mensajes directos de Instagram.`,
        },
        {
          question: '¿Puede Claude borrar una publicación de Instagram?',
          answer:
            'Una vez publicada, no: Instagram no deja que las apps conectadas con su inicio de sesión borren publicaciones, así que una publicación ya publicada se borra desde la app de Instagram. Un borrador o una publicación programada que aún no ha salido sí se puede borrar desde el chat.',
        },
      ],
      updated: LEAF_NOV23_UPDATED,
    },
  },
  'claude-desktop/facebook': {
    en: {
      title: 'Claude Facebook Connector: Post to Your Facebook Page From Claude | Antwork',
      description:
        'Yes, Claude can post to a Facebook Page. Antwork connects Claude to the Pages you manage over Facebook\'s own login, so Claude writes, schedules and publishes from the chat. No API key, no browser extension.',
      h1: ['Post to your Facebook Page from', 'Claude', ''],
      subhead:
        'Claude drafts Page posts in the voice of your recent ones, attaches your images or video, and schedules or publishes them to the Pages you manage once you approve.',
      answer:
        'Yes. Claude can post to a Facebook Page through Antwork, a Model Context Protocol (MCP) connector. You add Antwork\'s server URL as a custom connector in Claude, connect Facebook once on Facebook\'s own login screen and pick the Pages you manage, and from then on Claude writes, schedules and publishes Page posts with images or a video from inside the conversation. Antwork uses Meta\'s official Pages API with the permission you granted to post as those Pages, so there is no password to share, no API key to paste and no browser extension driving your logged-in Facebook.',
      boundary:
        `Antwork publishes and schedules to Facebook Pages you manage and reads the engagement on those Pages' posts (${METRICS_PLAN.en}). It does not post to personal profiles or Groups, does not use Messenger or Marketplace, and does not browse or scrape other Pages or people.`,
      native:
        'Claude does not post to Facebook on its own, and neither Anthropic nor Meta ships a Facebook connector for Claude. Claude supports custom connectors over MCP, and Antwork is one built for publishing: you add it from Claude\'s connector settings and its tools appear like any other, with no browser extension, no API key and no automation workflow to maintain.',
      faq: [
        {
          question: 'Can Claude post to Facebook?',
          answer:
            'Yes, to a Facebook Page, through a connector. With Antwork connected, Claude drafts a post in the conversation, shows it to you, and schedules or publishes it to the Page you choose once you approve. A post goes out when you ask, or on a schedule you set up.',
        },
        {
          question: 'Can Claude post to my personal Facebook profile?',
          answer:
            'No. Meta only lets third-party apps publish to Facebook Pages, not to personal profiles, and that applies to every tool built on its API. If you post as a business, a creator or a brand, a Page is what you connect.',
        },
        {
          question: 'How do I connect Claude to Facebook?',
          answer:
            'Add Antwork as a custom connector in Claude (Customize, then Connectors, then Add custom connector, and paste the server URL), sign in to Antwork, then ask Claude to connect Facebook. Facebook\'s own login opens; approve it and choose the Pages Claude may post to. The free Claude plan allows one custom connector.',
        },
        {
          question: 'Can Claude post the same idea to Facebook and Instagram?',
          answer:
            'Yes. Connect both accounts, and Claude can draft one post per account from the same idea, each written for its platform, and schedule them together. Instagram is connected separately, with a Business or Creator account.',
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      // 2026-11-23 (#3246): the old 89-character title was cut in the SERP. It gets the
      // 2026-11-20 shape: the searched words first, the description opening
      // with the answer and the free allowance.
      title: 'Conectar Claude con Facebook: publica gratis | Antwork',
      description:
        `Sí, Claude puede publicar en tu Página de Facebook. Antwork es gratis para ${PLANS.free.accounts} cuentas, sin tarjeta: conectas tus Páginas y Claude redacta, programa y publica cuando lo apruebas.`,
      h1: ['Publica en tu Página de Facebook desde', 'Claude', ''],
      subhead:
        'Claude redacta posts para tu Página con la voz de los recientes, adjunta tus imágenes o tu vídeo y los programa o publica en las Páginas que gestionas cuando los apruebas.',
      answer:
        'Sí. Para conectar Claude con Facebook usas Antwork, un conector sobre Model Context Protocol (MCP) con el que Claude publica directamente en tu Página de Facebook. Son tres pasos: añades la URL del servidor de Antwork como conector personalizado en Claude, conectas Facebook una vez en su propia pantalla de inicio de sesión y eliges las Páginas que gestionas. A partir de ahí Claude escribe, programa y publica posts de Página con imágenes o un vídeo desde la conversación. Antwork usa la API oficial de Páginas de Meta con el permiso que concediste para publicar como esas Páginas, así que no hay contraseña que compartir, ni clave de API que pegar, ni una extensión de navegador manejando tu sesión de Facebook.',
      boundary:
        `Antwork publica y programa en las Páginas de Facebook que gestionas y lee el engagement de sus publicaciones (${METRICS_PLAN.es}). No publica en perfiles personales ni en Grupos, no usa Messenger ni Marketplace, y no navega ni extrae datos de otras Páginas o personas.`,
      native:
        'Claude no publica en Facebook por sí solo, y ni Anthropic ni Meta ofrecen un conector de Facebook para Claude. Claude admite conectores personalizados sobre MCP, y Antwork es uno pensado para publicar: lo añades desde los ajustes de conectores de Claude y sus herramientas aparecen como las demás, sin extensión de navegador, sin clave de API y sin un flujo de automatización que mantener.',
      faq: [
        {
          question: '¿Puede Claude publicar en Facebook?',
          answer:
            'Sí, en una Página de Facebook, mediante un conector. Con Antwork conectado, Claude redacta el post en la conversación, te lo enseña y lo programa o publica en la Página que elijas cuando lo apruebas. Una publicación sale cuando tú lo pides, o según lo que dejes programado.',
        },
        {
          question: '¿Puede Claude publicar en mi perfil personal de Facebook?',
          answer:
            'No. Meta solo permite que apps de terceros publiquen en Páginas de Facebook, no en perfiles personales, y eso vale para cualquier herramienta construida sobre su API. Si publicas como negocio, creador o marca, lo que conectas es una Página.',
        },
        {
          question: '¿Cómo conecto Claude con Facebook?',
          answer:
            'Añade Antwork como conector personalizado en Claude (Customize, luego Connectors, luego Add custom connector, y pega la URL del servidor), inicia sesión en Antwork y pídele a Claude que conecte Facebook. Se abre el propio inicio de sesión de Facebook; apruébalo y elige las Páginas en las que Claude puede publicar. El plan gratuito de Claude permite un conector personalizado.',
        },
        {
          question: '¿Puede Claude publicar la misma idea en Facebook e Instagram?',
          answer:
            'Sí. Conecta las dos cuentas y Claude puede redactar un post por cuenta a partir de la misma idea, cada uno escrito para su plataforma, y programarlos juntos. Instagram se conecta aparte, con una cuenta de Empresa o Creador.',
        },
      ],
      updated: LEAF_NOV23_UPDATED,
    },
  },
  'claude-desktop/tiktok': {
    en: {
      // Retitled 2026-10-21 to the YouTube leaf's shape: `tiktok mcp` first,
      // then the public-posting angle and the price.
      title: 'TikTok MCP for Claude: Public Posts, Free to Start | Antwork',
      description:
        `Antwork is free for ${PLANS.free.accounts} social accounts, no card: Claude writes the caption and posts your video to TikTok, public included, through TikTok\'s Direct Post API.`,
      h1: ['Post to TikTok from', 'Claude', ''],
      subhead:
        'Claude writes the caption and the hook for your video, you choose who can see it, and it goes out now or on schedule from the chat, publicly, through TikTok\'s Direct Post API.',
      answer:
        'Yes. Claude can post to TikTok through Antwork, a hosted Model Context Protocol (MCP) connector. You add Antwork\'s server URL as a custom connector in Claude, connect TikTok once on TikTok\'s own login screen, and from then on Claude writes the caption and hook, schedules and publishes your videos from inside the conversation. Antwork posts through its own TikTok app on TikTok\'s Direct Post API, and that matters here: TikTok limits unaudited apps to private posts, so a do-it-yourself TikTok MCP server on your own developer app can only post videos that nobody else can see.',
      boundary:
        'Antwork publishes and schedules videos to your own TikTok account. It does not make or edit the video, post photo carousels, send drafts to your TikTok inbox, delete a video once it is live, browse the For You feed, follow, like or comment on other accounts, or send direct messages. It reads the views, likes, comments and shares on your public videos.',
      native:
        'Claude does not post to TikTok on its own, and Anthropic does not ship a TikTok connector. TikTok\'s own MCP server, from TikTok for Business, runs ads rather than organic posts. The open-source TikTok MCP servers on GitHub run on your own TikTok developer app, and TikTok limits an unaudited app to private posts. Antwork is hosted on its own TikTok app instead: you add it from Claude\'s connector settings, sign in with TikTok, and the audience options TikTok offers your account include public.',
      faq: [
        {
          question: 'Can Claude post to TikTok?',
          answer:
            'Yes, through a connector. With Antwork connected, Claude writes the caption for a video you provide, shows you the post, and schedules or publishes it to your TikTok account once you approve. A post goes out when you ask, or on a schedule you set up.',
        },
        {
          question: 'Will my TikTok posts be public?',
          answer:
            'They can be. Antwork posts through TikTok\'s Direct Post API, so TikTok offers the same audience options it shows you in the app, including everyone, rather than only private. TikTok requires you to choose the audience yourself for each post, so before it goes out Claude asks you, with the options TikTok offers your account, and never picks for you.',
        },
        {
          question: 'Do I need a TikTok developer account or API key?',
          answer:
            'No. A self-hosted TikTok MCP server needs your own TikTok developer app, its client key and secret, and TikTok\'s audit before anything you post can be public. Antwork already runs its own TikTok app, so you only sign in with the TikTok account you post from and approve the permissions it asks for.',
        },
        {
          question: 'What can I set on a TikTok post?',
          answer:
            'The settings TikTok asks the creator to choose: who can see the video, from the options TikTok offers your account; whether comments, Duets and Stitches are allowed, all off until you turn them on, as TikTok requires; and whether the video promotes your own brand or a paid partnership. Claude asks you each one in the chat every time you post, and shows TikTok\'s music usage declaration for you to agree to; it cannot choose them for you. After your first TikTok it can offer the settings you used last time in one question, and still waits for your yes. You can also set them in Antwork.',
        },
        {
          question: 'How long can a TikTok video be?',
          answer:
            `Up to ${TIKTOK_MAX_MINUTES} minutes, or less if TikTok allows your account less: Antwork asks TikTok ` +
            `for your account's own maximum before it posts. The file can be up to ${UPLOAD_CAP}, Antwork's upload ` +
            `limit, in ${TIKTOK_FORMATS.join(', ')}, at ${TIKTOK_RATIOS}. The caption can run to ` +
            `${PLATFORM_TEXT_LIMITS.tiktok.toLocaleString('en-US')} characters.`,
        },
        {
          question: 'Can Claude make the TikTok video for me?',
          answer:
            'No. Claude writes the caption, the hook and the hashtags; the video is yours. Attach it on the post Claude drafts, or pick one already in your Antwork media library.',
        },
        {
          question: 'Can Claude see how my TikToks performed?',
          answer:
            `Yes, for your public videos, ${METRICS_PLAN.en}. Antwork reads their views, likes, comments and shares every few hours, so Claude can tell you which ones did best, and it reads your recent captions before drafting so new ones sound like you. TikTok only shares public videos with apps, so a video posted to followers or friends only has no numbers. If you connected TikTok before November 4, 2026, reconnect it once to allow the new permissions.`,
        },
        {
          question: 'Can Claude delete a TikTok after it is posted?',
          answer:
            'No. TikTok\'s API gives apps no way to delete a video, so a live TikTok is removed in the TikTok app. A draft or a scheduled post that has not gone out yet can be deleted from the chat.',
        },
        {
          question: 'How do I set up Claude for TikTok?',
          answer:
            'Add Antwork as a custom connector in Claude (Customize, then Connectors, then Add custom connector, and paste the server URL), sign in to Antwork, then ask Claude to connect TikTok. TikTok\'s own login opens; approve it and Claude can draft and post from then on. The free Claude plan allows one custom connector.',
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      title: 'MCP de TikTok para Claude: en público y gratis | Antwork',
      description:
        `Antwork es gratis para ${PLANS.free.accounts} cuentas, sin tarjeta: Claude escribe el texto y publica tu vídeo en TikTok, también en público, con la API Direct Post de TikTok.`,
      h1: ['Publica en TikTok desde', 'Claude', ''],
      subhead:
        'Claude escribe el texto y el gancho de tu vídeo, tú eliges quién puede verlo y sale ahora o programado desde el chat, en público, a través de la API Direct Post de TikTok.',
      answer:
        'Sí. Claude puede publicar en TikTok a través de Antwork, un conector alojado sobre Model Context Protocol (MCP). Añades la URL del servidor de Antwork como conector personalizado en Claude, conectas TikTok una vez en la propia pantalla de inicio de sesión de TikTok, y a partir de ahí Claude escribe el texto y el gancho, programa y publica tus vídeos desde la conversación. Antwork publica con su propia app de TikTok sobre la API Direct Post de TikTok, y eso importa: TikTok limita a publicaciones privadas a las apps sin auditar, así que un servidor MCP de TikTok casero, con tu propia app de desarrollador, solo puede publicar vídeos que no ve nadie más.',
      boundary:
        'Antwork publica y programa vídeos en tu propia cuenta de TikTok. No crea ni edita el vídeo, no publica carruseles de fotos, no envía borradores a tu bandeja de TikTok, no borra un vídeo ya publicado, no navega por el feed Para ti, no sigue, da me gusta ni comenta en otras cuentas, y no envía mensajes directos. Lee las visualizaciones, los me gusta, los comentarios y las veces compartidas de tus vídeos públicos.',
      native:
        'Claude no publica en TikTok por sí solo, y Anthropic no ofrece un conector de TikTok. El servidor MCP propio de TikTok, de TikTok for Business, gestiona anuncios, no publicaciones orgánicas. Los servidores MCP de TikTok de código abierto en GitHub funcionan con tu propia app de desarrollador de TikTok, y TikTok limita a publicaciones privadas a una app sin auditar. Antwork, en cambio, está alojado sobre su propia app de TikTok: lo añades desde los ajustes de conectores de Claude, inicias sesión con TikTok y las opciones de audiencia que TikTok ofrece a tu cuenta incluyen la pública.',
      faq: [
        {
          question: '¿Puede Claude publicar en TikTok?',
          answer:
            'Sí, mediante un conector. Con Antwork conectado, Claude escribe el texto de un vídeo que tú aportas, te enseña la publicación y la programa o publica en tu cuenta de TikTok cuando la apruebas. Una publicación sale cuando tú lo pides, o según lo que dejes programado.',
        },
        {
          question: '¿Serán públicas mis publicaciones de TikTok?',
          answer:
            'Pueden serlo. Antwork publica con la API Direct Post de TikTok, así que TikTok ofrece las mismas opciones de audiencia que te muestra en la app, incluida todo el mundo, y no solo privada. TikTok exige que elijas tú la audiencia en cada publicación, así que antes de que salga Claude te pregunta, con las opciones que TikTok ofrece a tu cuenta, y nunca la elige por ti.',
        },
        {
          question: '¿Necesito una cuenta de desarrollador de TikTok o una clave de API?',
          answer:
            'No. Un servidor MCP de TikTok autoalojado necesita tu propia app de desarrollador de TikTok, su clave y su secreto de cliente, y pasar la auditoría de TikTok antes de que lo que publiques pueda ser público. Antwork ya tiene su propia app de TikTok, así que solo inicias sesión con la cuenta de TikTok desde la que publicas y apruebas los permisos que pide.',
        },
        {
          question: '¿Qué puedo ajustar en una publicación de TikTok?',
          answer:
            'Los ajustes que TikTok pide elegir al creador: quién puede ver el vídeo, entre las opciones que TikTok ofrece a tu cuenta; si se permiten comentarios, Dúos y Stitch, todos desactivados hasta que los actives, como exige TikTok; y si el vídeo promociona tu propia marca o una colaboración pagada. Claude te pregunta cada uno en el chat cada vez que publicas, y te muestra la declaración de uso de música de TikTok para que la aceptes; no puede elegirlos por ti. Después de tu primer TikTok puede ofrecerte en una sola pregunta los ajustes que usaste la última vez, y aun así espera tu sí. También puedes ajustarlos en Antwork.',
        },
        {
          question: '¿Cuánto puede durar un vídeo de TikTok?',
          answer:
            `Hasta ${TIKTOK_MAX_MINUTES} minutos, o menos si TikTok permite menos a tu cuenta: Antwork le pregunta a ` +
            `TikTok el máximo de tu cuenta antes de publicar. El archivo puede pesar hasta ${UPLOAD_CAP}, el límite ` +
            `de subida de Antwork, en ${TIKTOK_FORMATS.join(', ')}, con formato ${TIKTOK_RATIOS}. El texto puede ` +
            `llegar a ${PLATFORM_TEXT_LIMITS.tiktok.toLocaleString('es-ES')} caracteres.`,
        },
        {
          question: '¿Puede Claude hacer el vídeo de TikTok por mí?',
          answer:
            'No. Claude escribe el texto, el gancho y los hashtags; el vídeo es tuyo. Adjúntalo en la publicación que redacta Claude o elige uno que ya tengas en tu biblioteca de medios de Antwork.',
        },
        {
          question: '¿Puede Claude ver qué tal han ido mis TikToks?',
          answer:
            `Sí, de tus vídeos públicos, ${METRICS_PLAN.es}. Antwork lee sus visualizaciones, me gusta, comentarios y veces compartidas cada pocas horas, así que Claude puede decirte cuáles funcionaron mejor, y lee tus textos recientes antes de redactar para que los nuevos suenen a ti. TikTok solo comparte con las apps los vídeos públicos, así que uno publicado solo para seguidores o amigos no tiene cifras. Si conectaste TikTok antes del 4 de noviembre de 2026, vuelve a conectarlo una vez para permitir los nuevos permisos.`,
        },
        {
          question: '¿Puede Claude borrar un TikTok ya publicado?',
          answer:
            'No. La API de TikTok no deja que las apps borren vídeos, así que un TikTok publicado se borra desde la app de TikTok. Un borrador o una publicación programada que aún no ha salido sí se puede borrar desde el chat.',
        },
        {
          question: '¿Cómo configuro Claude para TikTok?',
          answer:
            'Añade Antwork como conector personalizado en Claude (Customize, luego Connectors, luego Add custom connector, y pega la URL del servidor), inicia sesión en Antwork y pídele a Claude que conecte TikTok. Se abre el propio inicio de sesión de TikTok; apruébalo y Claude podrá redactar y publicar desde entonces. El plan gratuito de Claude permite un conector personalizado.',
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
  },
  'claude-desktop/youtube': {
    en: {
      // Retitled 2026-10-21 so the snippet answers the price ("which one is
      // free?") before anything else.
      // And 2026-10-22: the title carries both phrasings of the connector
      // ("claude youtube connector", "connect youtube to claude"), in the
      // LinkedIn leaf's shape.
      // And 2026-11-05: the title now opens with that phrase, the leaf's own
      // query, as the ChatGPT leaves do.
      // 2026-11-20 (#3146): the query is asked as a question, so the
      // description now opens with the answer.
      title: 'Connect YouTube to Claude: Free YouTube Connector | Antwork',
      description:
        `Yes, Claude can upload videos to YouTube. Antwork is the YouTube connector for Claude, free for ${PLANS.free.accounts} accounts with no card: it uploads and schedules to your channel, no Google Cloud project or API key.`,
      h1: ['Post to YouTube from', 'Claude', ''],
      subhead:
        'Claude writes the title and description for your video, you pick public, unlisted or private, and it uploads to your channel now or on schedule once you approve.',
      answer:
        'Yes. Claude can upload videos to YouTube through Antwork, a hosted Model Context Protocol (MCP) connector. You add Antwork\'s server URL as a custom connector in Claude, connect your YouTube channel once on Google\'s own sign-in screen, and from then on Claude writes the title and description, then publishes or schedules your video from inside the conversation, as public, unlisted or private. There is no Google Cloud project to create, no YouTube Data API to enable and no OAuth client to configure, because Antwork runs the server.',
      boundary:
        'Antwork uploads and schedules videos to your own YouTube channel, sets a custom thumbnail you provide, and reads the views, likes, comments, shares and watch time on them. It does not make or edit the video, manage playlists, reply to comments, or browse and scrape other channels.',
      native:
        'Claude does not upload to YouTube on its own. The YouTube MCP servers on GitHub are self-hosted: you run the server, create a Google Cloud project, enable the YouTube Data API and set up your own OAuth client. Antwork is hosted instead: you add it from Claude\'s connector settings, sign in with Google, and its tools appear like any other.',
      faq: [
        {
          question: 'Can Claude upload videos to YouTube?',
          answer:
            'Yes, through a connector. With Antwork connected, Claude writes the title and description for a video you provide, shows you the post, and uploads it to your channel now or at the time you choose once you approve. A post goes out when you ask, or on a schedule you set up.',
        },
        {
          question: 'Do I need my own Google Cloud project or YouTube API key?',
          answer:
            'No. Self-hosted YouTube MCP servers need both, plus an OAuth client you configure. Antwork already runs its own Google project, so you only sign in with the Google account that owns your channel and approve the upload permission.',
        },
        {
          question: 'Will my YouTube uploads be public?',
          answer:
            'Yes, when you choose public. You pick public, unlisted or private for each video, and a scheduled video stays private until its publish time. Google\'s API documentation says uploads from unverified API projects are no longer restricted to private.',
        },
        {
          question: 'Can Claude post YouTube Shorts?',
          answer:
            `Yes. YouTube decides what is a Short: a vertical video of three minutes or less. Antwork uploads it the same way as a long video and adds the #Shorts tag to any vertical or square video of three minutes or less. Videos can be up to ${UPLOAD_CAP}, which is Antwork's limit rather than YouTube's.`,
        },
        {
          question: 'Can Claude make the video for me?',
          answer:
            'No. Claude writes the title, the description and the hashtags; the video is yours. Attach it on the post Claude drafts, or pick one already in your Antwork media library.',
        },
        {
          question: 'How do I connect YouTube to Claude?',
          answer:
            'Add Antwork as a custom connector in Claude (Customize, then Connectors, then Add custom connector, and paste the server URL) and sign in to Antwork. Then ask Claude to connect YouTube: Google\'s own sign-in opens, you pick the account that owns your channel and approve the upload permission, and Claude can upload to that channel from then on. The free Claude plan allows one custom connector.',
        },
        {
          question: 'How do I upload a video through Claude?',
          answer:
            `Ask Claude for the post and it drafts the title and description. The draft comes with a link that opens it in Antwork with the media picker open, where you add the video file, up to ${UPLOAD_CAP}, or pick one already in your library. Then tell Claude to publish now or give it a day and time, up to ${MAX_SCHEDULE_DAYS} days ahead.`,
        },
        {
          question: 'Can Claude watch or summarise YouTube videos?',
          answer:
            'Not through Antwork, which uploads to your channel rather than reading other videos. Summarising a video is a different kind of YouTube MCP server, usually one that downloads the video\'s subtitles for Claude to read; our comparison of YouTube MCP servers lists both kinds.',
        },
        {
          question: 'Can Claude read my YouTube analytics?',
          answer:
            `For your own channel, yes, ${METRICS_PLAN.en}: Antwork reads the views, likes, comments, shares, watch time and subscribers gained on each of your videos every few hours, so Claude can tell you which ones did best and what to post next. Watch time, shares and subscribers come from YouTube Analytics, a permission Antwork asks for since 20 October 2026: a channel connected before then reconnects once to allow it. It is not a full YouTube Analytics export, and it does not read other channels.`,
        },
        {
          question: 'Does it work with Claude Code?',
          answer:
            `Yes, it is the same server. In a terminal, run ${getClientFacts('claude-code').install}, then /mcp to sign in, and connect YouTube the same way.`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      title: 'Conectar YouTube con Claude: sube vídeos gratis | Antwork',
      description:
        `Antwork es gratis para ${PLANS.free.accounts} cuentas, sin tarjeta: Claude sube y programa vídeos en tu canal de YouTube. Sin proyecto de Google Cloud ni clave de API.`,
      h1: ['Publica en YouTube desde', 'Claude', ''],
      subhead:
        'Claude escribe el título y la descripción de tu vídeo, tú eliges si es público, oculto o privado, y se sube a tu canal ahora o programado cuando lo apruebas.',
      answer:
        'Sí. Claude puede subir vídeos a YouTube a través de Antwork, un conector alojado sobre Model Context Protocol (MCP). Añades la URL del servidor de Antwork como conector personalizado en Claude, conectas tu canal de YouTube una vez en la propia pantalla de inicio de sesión de Google, y a partir de ahí Claude escribe el título y la descripción y publica o programa tu vídeo desde la conversación, como público, oculto o privado. No hay que crear un proyecto de Google Cloud, ni activar la API de datos de YouTube, ni configurar un cliente OAuth, porque el servidor lo pone Antwork.',
      boundary:
        'Antwork sube y programa vídeos en tu propio canal de YouTube, pone la miniatura personalizada que le das y lee sus visualizaciones, me gusta, comentarios, veces compartidas y tiempo de visualización. No crea ni edita el vídeo, no gestiona listas de reproducción, no responde comentarios y no navega ni extrae datos de otros canales.',
      native:
        'Claude no sube vídeos a YouTube por sí solo. Los servidores MCP de YouTube que hay en GitHub son para alojar tú: ejecutas el servidor, creas un proyecto de Google Cloud, activas la API de datos de YouTube y configuras tu propio cliente OAuth. Antwork, en cambio, está alojado: lo añades desde los ajustes de conectores de Claude, inicias sesión con Google y sus herramientas aparecen como las demás.',
      faq: [
        {
          question: '¿Puede Claude subir vídeos a YouTube?',
          answer:
            'Sí, mediante un conector. Con Antwork conectado, Claude escribe el título y la descripción de un vídeo que tú aportas, te enseña la publicación y la sube a tu canal ahora o a la hora que elijas cuando la apruebas. Una publicación sale cuando tú lo pides, o según lo que dejes programado.',
        },
        {
          question: '¿Necesito mi propio proyecto de Google Cloud o una clave de la API de YouTube?',
          answer:
            'No. Los servidores MCP de YouTube autoalojados necesitan las dos cosas, además de un cliente OAuth que configuras tú. Antwork ya tiene su propio proyecto de Google, así que solo inicias sesión con la cuenta de Google de tu canal y apruebas el permiso de subida.',
        },
        {
          question: '¿Serán públicos mis vídeos de YouTube?',
          answer:
            'Sí, si eliges público. Eliges público, oculto o privado en cada vídeo, y un vídeo programado queda privado hasta su hora de publicación. La documentación de la API de Google dice que lo que suben los proyectos de API sin verificar ya no queda restringido a privado.',
        },
        {
          question: '¿Puede Claude publicar YouTube Shorts?',
          answer:
            `Sí. Qué es un Short lo decide YouTube: un vídeo vertical de tres minutos o menos. Antwork lo sube igual que un vídeo largo y añade la etiqueta #Shorts a cualquier vídeo vertical o cuadrado de tres minutos o menos. Los vídeos pueden pesar hasta ${UPLOAD_CAP}, que es un límite de Antwork y no de YouTube.`,
        },
        {
          question: '¿Puede Claude hacer el vídeo por mí?',
          answer:
            'No. Claude escribe el título, la descripción y los hashtags; el vídeo es tuyo. Adjúntalo en la publicación que redacta Claude o elige uno que ya tengas en tu biblioteca de medios de Antwork.',
        },
        {
          question: '¿Puede Claude ver vídeos de YouTube?',
          answer:
            'No a través de Antwork, que sube vídeos a tu canal en vez de leer otros. Resumir un vídeo es trabajo de otro tipo de servidor MCP de YouTube, normalmente uno que descarga los subtítulos del vídeo para que Claude los lea; nuestra comparativa de servidores MCP de YouTube recoge los dos tipos.',
        },
        {
          question: '¿Cómo conecto Claude con YouTube?',
          answer:
            'Añade Antwork como conector personalizado en Claude (Customize, luego Connectors, luego Add custom connector, y pega la URL del servidor) e inicia sesión en Antwork. Después pídele a Claude que conecte YouTube: se abre el propio inicio de sesión de Google, eliges la cuenta de tu canal y apruebas el permiso de subida, y desde entonces Claude puede subir vídeos a ese canal. El plan gratuito de Claude permite un conector personalizado.',
        },
        {
          question: '¿Cómo subo un vídeo a través de Claude?',
          answer:
            `Pídele a Claude la publicación y redacta el título y la descripción. El borrador trae un enlace que lo abre en Antwork con el selector de medios abierto, donde añades el archivo de vídeo, de hasta ${UPLOAD_CAP}, o eliges uno de tu biblioteca. Después dile a Claude que lo publique ya o dale un día y una hora, hasta con ${MAX_SCHEDULE_DAYS} días de antelación.`,
        },
        {
          question: '¿Puede Claude leer mis estadísticas de YouTube?',
          answer:
            `De tu propio canal, sí, ${METRICS_PLAN.es}: Antwork lee las visualizaciones, los me gusta, los comentarios, las veces compartidas, el tiempo de visualización y los suscriptores ganados de cada vídeo cada pocas horas, así que Claude puede decirte cuáles funcionaron mejor y qué publicar después. El tiempo de visualización, las veces compartidas y los suscriptores vienen de YouTube Analytics, un permiso que Antwork pide desde el 20 de octubre de 2026: un canal conectado antes vuelve a conectarse una vez para permitirlo. No es una exportación completa de YouTube Analytics y no lee otros canales.`,
        },
        {
          question: '¿Funciona con Claude Code?',
          answer:
            `Sí, es el mismo servidor. En una terminal, ejecuta ${getClientFacts('claude-code').install}, luego /mcp para iniciar sesión, y conecta YouTube del mismo modo.`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
  },
  'claude-desktop/x': {
    en: {
      title: 'Twitter MCP for Claude: Post to X (Twitter) From Claude | Antwork',
      description:
        'Yes, Claude can post to X. Antwork is a hosted X connector for Claude: approve X once over OAuth, and Claude drafts, schedules and publishes from the chat, counted the way X counts. No developer account, no API key.',
      h1: ['Post to X (Twitter) from', 'Claude', ''],
      subhead:
        `Claude drafts posts in the voice of your recent ones, fits them to X's limit, and schedules or publishes them to your account once you approve, then, ${METRICS_PLAN.en}, shows you how they did.`,
      answer:
        'Yes. Claude can post to X (formerly Twitter) through Antwork, a hosted Model Context Protocol (MCP) connector. You add Antwork\'s server URL as a custom connector in Claude, sign in to Antwork, and approve X once on X\'s own OAuth screen. From then on Claude reads your recent posts on X, drafts new ones in that voice, counts them the way X does, and schedules or publishes them to your account from inside the conversation, through X\'s official API. There is no X developer account to apply for, no API key to paste and no browser extension driving your logged-in x.com.',
      boundary:
        `Antwork publishes and schedules posts and threads to your own X account, reads the engagement on your own posts (${METRICS_PLAN.en}), and replies to comments on them once you approve the reply. It does not follow, like or repost on your behalf, read your direct messages, or search and scrape other accounts.`,
      native:
        'Claude does not post to X on its own, and Anthropic does not ship an X connector. Claude supports custom connectors over MCP, and Antwork is one built for publishing: you add it from Claude\'s connector settings and its tools appear like any other, with no developer account, no API key and no browser extension.',
      faq: [
        {
          question: 'Can Claude post to X (Twitter)?',
          answer:
            'Yes, through a connector. With Antwork connected, Claude drafts the post in the conversation, shows it to you, and publishes it or schedules it for later once you approve. A post goes out when you ask, or on a schedule you set up.',
        },
        {
          question: 'Will Claude get the X character count right?',
          answer:
            'Yes, because Antwork checks it rather than Claude guessing. X weighs characters instead of counting them: links count as a fixed length however long they are, and characters outside the Latin range count double. Antwork counts the way X\'s server does, so a draft that fits is a draft that posts.',
        },
        {
          question: 'Can Claude post a thread on X?',
          answer:
            `Yes. Ask Claude for a thread and Antwork publishes it as one: the first post, then up to ` +
            `${THREAD_MAX_EXTRA_PARTS} replies in order, each within X's ${PLATFORM_TEXT_LIMITS.x}-character limit and ` +
            `at most one of them with a link. It works on every plan, can be scheduled like any post, and each post in ` +
            `the thread counts as one X post toward your plan and the account's daily limit.`,
        },
        {
          question: 'Is this an official Anthropic or X product?',
          answer:
            'No. Antwork is an independent product. It connects to Claude as a custom connector, the way Anthropic supports, and to X through X\'s official API with a token you approve on X\'s own consent screen. You can revoke it from X at any time.',
        },
      ],
      updated: LEAF_DEC2_UPDATED,
    },
    es: {
      title: 'MCP de Twitter para Claude: publica en X (Twitter) desde Claude | Antwork',
      description:
        'Sí, Claude puede publicar en X. Antwork es un conector de X alojado para Claude: apruebas X una vez por OAuth y Claude redacta, programa y publica desde el chat, contando como cuenta X. Sin cuenta de desarrollador ni clave de API.',
      h1: ['Publica en X (Twitter) desde', 'Claude', ''],
      subhead:
        `Claude redacta posts con la voz de los recientes, los ajusta al límite de X y los programa o publica en tu cuenta cuando los apruebas, y luego, ${METRICS_PLAN.es}, te enseña cómo han ido.`,
      answer:
        'Sí. Claude puede publicar en X (antes Twitter) a través de Antwork, un conector alojado sobre Model Context Protocol (MCP). Añades la URL del servidor de Antwork como conector personalizado en Claude, inicias sesión en Antwork y apruebas X una vez en la propia pantalla de OAuth de X. A partir de ahí Claude lee tus publicaciones recientes en X, redacta nuevas con esa voz, las cuenta como las cuenta X y las programa o publica en tu cuenta desde la conversación, mediante la API oficial de X. No hay que pedir una cuenta de desarrollador de X, ni pegar una clave de API, ni dejar que una extensión de navegador maneje tu sesión de x.com.',
      boundary:
        `Antwork publica y programa posts e hilos en tu propia cuenta de X, lee el engagement de tus propias publicaciones (${METRICS_PLAN.es}) y responde a los comentarios en ellas cuando apruebas la respuesta. No sigue, no da me gusta ni republica en tu nombre, no lee tus mensajes directos y no busca ni extrae datos de otras cuentas.`,
      native:
        'Claude no publica en X por sí solo, y Anthropic no ofrece un conector de X. Claude admite conectores personalizados sobre MCP, y Antwork es uno pensado para publicar: lo añades desde los ajustes de conectores de Claude y sus herramientas aparecen como las demás, sin cuenta de desarrollador, sin clave de API y sin extensión de navegador.',
      faq: [
        {
          question: '¿Puede Claude publicar en X (Twitter)?',
          answer:
            'Sí, mediante un conector. Con Antwork conectado, Claude redacta la publicación en la conversación, te la enseña y la publica o la programa para más tarde cuando la apruebas. Una publicación sale cuando tú lo pides, o según lo que dejes programado.',
        },
        {
          question: '¿Contará bien Claude los caracteres de X?',
          answer:
            'Sí, porque lo comprueba Antwork en vez de que Claude lo adivine. X pondera los caracteres en lugar de contarlos: los enlaces cuentan una longitud fija sea cual sea su tamaño y los caracteres fuera del alfabeto latino cuentan doble. Antwork cuenta como el servidor de X, así que un borrador que cabe es un borrador que se publica.',
        },
        {
          question: '¿Puede Claude publicar un hilo en X?',
          answer:
            `Sí. Pídele a Claude un hilo y Antwork lo publica como tal: el primer post y después hasta ` +
            `${THREAD_MAX_EXTRA_PARTS} respuestas en orden, cada una dentro del límite de ${PLATFORM_TEXT_LIMITS.x} ` +
            `caracteres de X y como mucho una con enlace. Funciona en todos los planes, se puede programar como ` +
            `cualquier post, y cada post del hilo cuenta como un post de X para tu plan y para el límite diario de la cuenta.`,
        },
        {
          question: '¿Es un producto oficial de Anthropic o de X?',
          answer:
            'No. Antwork es un producto independiente. Se conecta a Claude como conector personalizado, de la forma que admite Anthropic, y a X mediante la API oficial de X con un token que apruebas en la propia pantalla de consentimiento de X. Puedes revocarlo desde X cuando quieras.',
        },
      ],
      updated: LEAF_DEC2_UPDATED,
    },
  },
  'chatgpt/linkedin': {
    en: {
      // Retitled 2026-11-05 to "connect linkedin to chatgpt", the phrasing the
      // other ChatGPT leaves are titled with.
      title: 'Connect LinkedIn to ChatGPT: Post & Schedule Free | Antwork',
      description:
        'Yes, ChatGPT can post to LinkedIn. Connect Antwork from ChatGPT\'s app directory, approve LinkedIn once over OAuth, and ChatGPT drafts, schedules and publishes from the chat. No API key, no browser extension.',
      h1: ['Post to LinkedIn from', 'ChatGPT', ''],
      subhead:
        'ChatGPT drafts your next LinkedIn post in the chat, shows it to you, and schedules or publishes it to your profile or a Page you manage once you approve.',
      answer:
        'Yes. ChatGPT can post to LinkedIn through Antwork, a Model Context Protocol (MCP) app. You connect Antwork from ChatGPT\'s app directory, sign in to Antwork, and approve LinkedIn once on LinkedIn\'s own OAuth screen. From then on ChatGPT reads your recent posts (a Company Page\'s from LinkedIn, a profile\'s from the ones you published through Antwork), drafts new ones in that voice, and schedules or publishes them to your profile or a Page you manage from inside the conversation. Antwork calls LinkedIn\'s official API with the scopes you granted, so there is no API key, no browser extension and no copying drafts between tabs.',
      boundary:
        `Antwork is a publishing app, not a prospecting one. It drafts, schedules and publishes posts, reads the engagement on posts you own (${METRICS_PLAN.en}), and replies to comments on a Company Page's posts once you approve the reply. It does not comment on other people's posts, read comments on a personal profile, look up or scrape profiles, enrich leads, send connection requests, or send direct messages.`,
      native:
        'OpenAI\'s LinkedIn app for ChatGPT is for looking people up: title, company and follower count. Publishing is not part of it. ChatGPT\'s app directory also lists Antwork, an official app built for posting: you click Connect, sign in, and its drafting, scheduling and publishing tools appear in the composer, with no API key and no browser extension.',
      faq: [
        {
          question: 'Can I use ChatGPT for LinkedIn?',
          answer:
            'Yes, for writing and, with an app connected, for posting. On its own ChatGPT drafts a post you then copy into LinkedIn yourself. With Antwork connected it reads your recent posts, writes in that voice, and schedules or publishes the result to your account, so nothing is pasted by hand.',
        },
        {
          question: 'Does ChatGPT have access to LinkedIn profiles?',
          answer:
            `Not by default. OpenAI's LinkedIn app looks up professional details when you ask it to. Antwork does something different: it acts only on the LinkedIn account you connect, publishing posts and reading the engagement on them (${METRICS_PLAN.en}). It cannot look up other people's profiles or read your messages.`,
        },
        {
          question: 'How do I give my LinkedIn profile to ChatGPT?',
          answer:
            'Connect it rather than paste it. Open Antwork in ChatGPT\'s app directory, click Connect and sign in to Antwork, then ask ChatGPT to connect LinkedIn. LinkedIn\'s own consent screen opens, and once you approve it ChatGPT can post to that profile. You can revoke the connection from LinkedIn at any time.',
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      title: 'Conectar LinkedIn con ChatGPT: publica gratis | Antwork',
      description:
        'Sí, ChatGPT puede publicar en LinkedIn. Conecta Antwork desde el directorio de apps de ChatGPT, aprueba LinkedIn una vez por OAuth y ChatGPT redacta, programa y publica desde el chat. Sin clave de API ni extensión.',
      h1: ['Publica en LinkedIn desde', 'ChatGPT', ''],
      subhead:
        'ChatGPT redacta tu próxima publicación de LinkedIn en el chat, te la enseña y la programa o publica en tu perfil o en una Página que gestionas cuando la apruebas.',
      answer:
        'Sí. ChatGPT puede publicar en LinkedIn a través de Antwork, una app sobre Model Context Protocol (MCP). Conectas Antwork desde el directorio de apps de ChatGPT, inicias sesión en Antwork y apruebas LinkedIn una vez en la propia pantalla de OAuth de LinkedIn. A partir de ahí ChatGPT lee tus publicaciones recientes (las de una Página de empresa desde LinkedIn, las de un perfil entre las que publicaste con Antwork), redacta nuevas con esa voz y las programa o publica en tu perfil o en una Página que gestiones, desde la conversación. Antwork llama a la API oficial de LinkedIn con los permisos que concediste, así que no hay clave de API, ni extensión de navegador, ni copiar borradores entre pestañas.',
      boundary:
        `Antwork es una app de publicación, no de prospección. Redacta, programa y publica, lee el engagement de las publicaciones que son tuyas (${METRICS_PLAN.es}) y responde a comentarios en las publicaciones de una Página de empresa cuando apruebas la respuesta. No comenta en publicaciones de otras personas, no lee comentarios de un perfil personal, no busca ni extrae perfiles, no enriquece leads, no envía invitaciones y no manda mensajes directos.`,
      native:
        'La app de LinkedIn de OpenAI para ChatGPT sirve para buscar personas: cargo, empresa y número de seguidores. Publicar no entra en lo que hace. El directorio de apps de ChatGPT también incluye Antwork, una app oficial pensada para publicar: haces clic en Connect, inicias sesión y sus herramientas de redactar, programar y publicar aparecen en el compositor, sin clave de API ni extensión de navegador.',
      faq: [
        {
          question: '¿Puedo usar ChatGPT para LinkedIn?',
          answer:
            'Sí, para escribir y, con una app conectada, para publicar. Por sí solo ChatGPT redacta un post que luego copias tú en LinkedIn. Con Antwork conectado lee tus publicaciones recientes, escribe con esa voz y programa o publica el resultado en tu cuenta, sin pegar nada a mano.',
        },
        {
          question: '¿Tiene ChatGPT acceso a los perfiles de LinkedIn?',
          answer:
            `No por defecto. La app de LinkedIn de OpenAI consulta datos profesionales cuando se lo pides. Antwork hace algo distinto: actúa solo sobre la cuenta de LinkedIn que conectas, publicando y leyendo el engagement de esas publicaciones (${METRICS_PLAN.es}). No puede consultar perfiles de otras personas ni leer tus mensajes.`,
        },
        {
          question: '¿Cómo le doy mi perfil de LinkedIn a ChatGPT?',
          answer:
            'Conéctalo en vez de pegarlo. Abre Antwork en el directorio de apps de ChatGPT, haz clic en Connect, inicia sesión en Antwork y pídele a ChatGPT que conecte LinkedIn. Se abre la propia pantalla de consentimiento de LinkedIn y, al aprobarla, ChatGPT puede publicar en ese perfil. Puedes revocar la conexión desde LinkedIn cuando quieras.',
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
  },
  'chatgpt/instagram': {
    en: {
      // Retitled 2026-10-15: Google's AI Overview answers this query with analytics
      // connectors, so the snippet has to say this one publishes.
      // Retitled again 2026-10-21 for the price follow-up ("which one is
      // free?"): the title says free and the description opens with the free
      // allowance.
      title: 'Connect ChatGPT to Instagram: Post & Schedule Free | Antwork',
      description:
        `Yes, ChatGPT can post to Instagram. Antwork is free for ${PLANS.free.accounts} accounts with no card: ChatGPT drafts, posts and schedules your photos, carousels, Reels and Stories once you approve.`,
      h1: ['Post to Instagram from', 'ChatGPT', ''],
      subhead:
        'ChatGPT writes the caption in the voice of your recent posts, attaches your photos or video, and schedules or publishes to your Business or Creator account once you approve.',
      answer:
        'Yes. ChatGPT can post to Instagram through Antwork, a Model Context Protocol (MCP) app. You connect Antwork from ChatGPT\'s app directory, sign in to Antwork, and connect your Instagram professional account (Business or Creator) once on Instagram\'s own login screen. From then on ChatGPT writes captions in your voice and schedules or publishes posts, carousels, Reels and Stories from inside the conversation, through Instagram\'s official publishing API, and a post goes out when you ask, or on a schedule you set up. No password shared, no API key, no Facebook Page to link, no browser extension. Most guides to connecting ChatGPT to Instagram describe analytics connectors, which bring your Instagram numbers into the chat but do not publish; Antwork is the publishing side.',
      boundary:
        `Antwork publishes and schedules to your own Instagram account and reads the engagement on your own posts (${METRICS_PLAN.en}). It does not browse or scrape other accounts, send direct messages, or follow and like on your behalf.`,
      native:
        'ChatGPT does not post to Instagram on its own. Its app directory lists Antwork, an official app built for publishing: you click Connect, sign in, and its drafting, scheduling and publishing tools appear in the composer, with no API key and no browser extension.',
      faq: [
        {
          question: 'How do I connect ChatGPT with Instagram?',
          answer:
            'Open Antwork in ChatGPT\'s app directory, click Connect, then sign in to Antwork and approve the permissions. Ask ChatGPT to connect Instagram and approve Instagram\'s login screen with your Business or Creator account. There is no API key at any point.',
        },
        {
          question: 'Can ChatGPT post on Instagram for me?',
          answer:
            'Yes, when you ask it to. ChatGPT saves each post as a draft in Antwork first, shows it to you, and only schedules or publishes when you say so. ChatGPT also asks for your permission before an app writes anything.',
        },
        {
          question: 'How do I use ChatGPT for Instagram?',
          answer:
            `On its own, ChatGPT can only help with the writing: you paste a photo or an idea and copy the caption it suggests into Instagram yourself. With an app connected, it can do the Instagram side too. With Antwork, ChatGPT reads your recent posts so captions sound like you, attaches your photos or video, builds carousels, and schedules or publishes to your Business or Creator account when you approve. It can also, ${METRICS_PLAN.en}, tell you which of your recent posts drew the most likes and comments, so the next one starts from what worked.`,
        },
        {
          question: 'Which ChatGPT Instagram connector should I use?',
          answer:
            'It depends on the job. To ask questions about your Instagram analytics, a reporting connector such as Windsor.ai or Supermetrics brings your account data into ChatGPT. To publish, you need one that writes to Instagram, and Instagram allows that only through its official publishing API on a professional account; Antwork is built for that. Antwork does not read or send direct messages. Our comparison of Instagram MCP servers lists what each option actually does, with a link to its own documentation.',
        },
        {
          question: 'Can I connect a personal Instagram account?',
          answer:
            'No. Instagram only lets third-party apps publish to professional accounts, Business or Creator. Switching an account to Creator is free and done in Instagram\'s own settings.',
        },
        {
          question: 'Can ChatGPT access Instagram links or public Instagram data?',
          answer:
            `Not through Antwork. Antwork works on the Instagram account you connect: it publishes to it and reads the likes, comments and views on its own posts, so ChatGPT can tell you what worked (${METRICS_PLAN.en}). It does not open Instagram links, read other accounts or collect public data. That is a job for a scraping or analytics tool, which is a different kind of connector.`,
        },
        {
          question: 'Is there a free way to connect ChatGPT to Instagram?',
          answer:
            `Yes. ${PLAN_LINE.en} Connecting it from ChatGPT's app directory costs nothing, and there is no API ` +
            `key or developer account to set up.`,
        },
        {
          question: 'Can ChatGPT post Reels and Stories?',
          answer:
            'Yes. Besides single photo or video posts and carousels of up to ten items mixing images and video, ChatGPT can publish a video as a Reel and a photo or video as a Story. Instagram takes only JPEG images, and Antwork converts a PNG or WebP at publish. ChatGPT writes the caption; the photos and video are yours, attached in the chat or picked from your Antwork library.',
        },
        {
          question: 'Can ChatGPT reply to my Instagram comments?',
          answer:
            `No. Reading and replying to Instagram comments needs a Meta permission Antwork does not have, so comments stay in the Instagram app. Antwork already ${COMMENTS_LIVE.en}.`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      // 2026-12-09 (#192): written for how the question is typed in Spanish
      // ("conectar ChatGPT con Instagram", "ChatGPT para Instagram"), not
      // translated from the en page. Same shape as the es Claude x Instagram
      // and Claude x Facebook leaves: the searched words first in the title,
      // the description opening with the answer and the free allowance.
      title: 'Conectar ChatGPT con Instagram: publica gratis | Antwork',
      description:
        `Sí, ChatGPT puede publicar en Instagram. Antwork es gratis para ${PLANS.free.accounts} cuentas, sin tarjeta: lo añades desde las apps de ChatGPT, conectas tu cuenta de Empresa o Creador y ChatGPT publica cuando lo apruebas.`,
      h1: ['Publica en Instagram desde', 'ChatGPT', ''],
      subhead:
        'Añades Antwork desde las apps de ChatGPT y apruebas tu cuenta de Empresa o Creador una vez. Después ChatGPT escribe el copy con tu voz, adjunta tus fotos o tu vídeo y publica o programa cuando lo apruebas, sin copiar y pegar en Instagram.',
      answer:
        'Sí. Para conectar ChatGPT con Instagram usas Antwork, una app del directorio de apps de ChatGPT construida sobre Model Context Protocol (MCP), con la que ChatGPT publica directamente en tu cuenta. Son tres pasos: abres Antwork en el directorio de apps de ChatGPT y haces clic en Connect, inicias sesión en Antwork y conectas tu cuenta profesional de Instagram (Empresa o Creador) una vez en la propia pantalla de inicio de sesión de Instagram. A partir de ahí le pides la publicación en el chat: ChatGPT escribe el copy con la voz de tus publicaciones recientes, adjunta tus fotos o tu vídeo y programa o publica posts, carruseles, Reels e historias mediante la API oficial de publicación de Instagram. Una publicación sale cuando tú lo pides, o según lo que dejes programado. Ya no hace falta pedirle el texto a ChatGPT y pegarlo a mano en la app de Instagram, y no hay contraseña que compartir, ni clave de API, ni Página de Facebook que vincular, ni extensión de navegador.',
      boundary:
        `Antwork publica y programa en tu propia cuenta de Instagram y lee el engagement de tus propias publicaciones (${METRICS_PLAN.es}). No navega ni extrae datos de otras cuentas, no envía mensajes directos y no sigue ni da me gusta en tu nombre.`,
      native:
        'ChatGPT no publica en Instagram por sí solo: sin una app conectada, lo habitual es pedirle el copy y los hashtags y pegarlos tú en Instagram. Su directorio de apps incluye Antwork, una app oficial pensada para publicar: haces clic en Connect, inicias sesión y sus herramientas de redactar, programar y publicar aparecen en el compositor, sin clave de API ni extensión de navegador.',
      faq: [
        {
          question: '¿Cómo conectar ChatGPT con Instagram?',
          answer:
            'Abre Antwork en el directorio de apps de ChatGPT y haz clic en Connect; después inicia sesión en Antwork y aprueba los permisos. Pídele a ChatGPT que conecte Instagram y aprueba la pantalla de inicio de sesión de Instagram con tu cuenta de Empresa o Creador. En ningún momento hay una clave de API.',
        },
        {
          question: '¿ChatGPT puede publicar directamente en Instagram?',
          answer:
            'Sí, con una app conectada. Con Antwork, ChatGPT guarda cada publicación como borrador, te la enseña en la conversación y solo la publica o la programa cuando lo dices. Además, ChatGPT te pide permiso antes de que una app escriba nada. Sin una app, ChatGPT solo puede darte el texto para que lo pegues tú.',
        },
        {
          question: '¿Cómo usar ChatGPT para Instagram?',
          answer:
            `Lo habitual es usarlo para escribir copys, ideas de contenido y hashtags, y copiarlos después en Instagram. Con Antwork conectado, ChatGPT se ocupa también de la parte de Instagram: lee tus publicaciones recientes para que el copy suene a ti, adjunta tus fotos o tu vídeo, monta carruseles y programa o publica en tu cuenta de Empresa o Creador cuando lo apruebas. También puede, ${METRICS_PLAN.es}, decirte cuáles de tus últimas publicaciones recibieron más me gusta y comentarios, para que la siguiente parta de lo que funcionó.`,
        },
        {
          question: '¿Puedo programar publicaciones de Instagram con ChatGPT?',
          answer:
            'Sí. Le dices el día y la hora en el chat y Antwork la publica a esa hora en tu cuenta, aunque hayas cerrado ChatGPT. Después puedes pedirle a ChatGPT que te enseñe lo programado, que cambie el texto o la hora, o que borre una publicación que aún no ha salido.',
        },
        {
          question: '¿Qué conector de Instagram para ChatGPT debería usar?',
          answer:
            'Depende de para qué. Si quieres preguntar por tu analítica de Instagram, un conector de informes como Windsor.ai o Supermetrics lleva los datos de tu cuenta a ChatGPT. Para publicar necesitas uno que escriba en Instagram, e Instagram solo lo permite mediante su API oficial de publicación y en una cuenta profesional; Antwork está hecho para eso. Antwork no lee ni envía mensajes directos. Nuestra comparativa de servidores MCP de Instagram recoge qué hace realmente cada opción, con un enlace a su propia documentación.',
        },
        {
          question: '¿Es gratis conectar ChatGPT con Instagram?',
          answer:
            `Sí. ${PLAN_LINE.es} Añadir Antwork desde el directorio de apps de ChatGPT no cuesta nada, y no hay clave ` +
            `de API ni cuenta de desarrollador que configurar.`,
        },
        {
          question: '¿Funciona con una cuenta personal de Instagram?',
          answer:
            'No. Instagram solo permite que apps de terceros publiquen en cuentas profesionales, de Empresa o de Creador. Pasar una cuenta a Creador es gratis y se hace en los propios ajustes de Instagram.',
        },
        {
          question: '¿Puede ChatGPT publicar Reels e historias?',
          answer:
            'Sí. Además de publicaciones de una foto o un vídeo y carruseles de hasta diez elementos que mezclan imágenes y vídeo, ChatGPT puede publicar un vídeo como Reel y una foto o un vídeo como historia. Instagram solo acepta imágenes JPEG, y Antwork convierte un PNG o WebP al publicar. ChatGPT escribe el copy; las fotos y los vídeos son tuyos, adjuntos en el chat o elegidos de tu biblioteca de Antwork.',
        },
        {
          question: '¿Puede ChatGPT responder comentarios o mensajes directos de Instagram?',
          answer:
            `No. Leer y responder comentarios de Instagram necesita un permiso de Meta que Antwork no tiene, así que los comentarios se quedan en la app de Instagram, y Antwork no lee ni envía mensajes directos. Antwork ya ${COMMENTS_LIVE.es}.`,
        },
        {
          question: '¿Puede ChatGPT abrir enlaces de Instagram o leer datos públicos?',
          answer:
            `No a través de Antwork. Antwork trabaja sobre la cuenta de Instagram que conectas: publica en ella y lee los me gusta, comentarios y visualizaciones de sus propias publicaciones, para que ChatGPT te diga qué funcionó (${METRICS_PLAN.es}). No abre enlaces de Instagram, no lee otras cuentas ni recoge datos públicos. Eso es trabajo de una herramienta de scraping o de analítica, que es otro tipo de conector.`,
        },
      ],
      updated: LEAF_DEC9_UPDATED,
    },
  },
  'chatgpt/x': {
    en: {
      // Retitled 2026-10-15 to the pattern of the LinkedIn and Facebook leaves. And
      // 2026-10-21: the title and description lead with the price, the usual
      // follow-up question.
      // And 2026-10-22: the title is the connect query ("connect chatgpt to x").
      // And 2026-12-02: the description and the subhead answer "how do I
      // connect ChatGPT to X" in their first words (#3709).
      title: 'Connect ChatGPT to X (Twitter): Post & Schedule Free | Antwork',
      description:
        `To connect ChatGPT to X, add Antwork from ChatGPT's app directory and approve X once. Free for ${PLANS.free.accounts} accounts, no card; ChatGPT drafts and posts once you approve.`,
      h1: ['Post to X (Twitter) from', 'ChatGPT', ''],
      subhead:
        `To connect ChatGPT to X, add Antwork from ChatGPT's app directory and approve your X account once. ChatGPT then drafts posts in your voice, fits them to X's limit, and schedules or publishes them once you approve.`,
      answer:
        'Yes. ChatGPT can post to X (formerly Twitter) through Antwork, a Model Context Protocol (MCP) app. You connect Antwork from ChatGPT\'s app directory, sign in to Antwork, and approve X once on X\'s own OAuth screen. From then on ChatGPT drafts posts in your voice, counts them the way X does, and schedules or publishes them to your account from inside the conversation, through X\'s official API. No API key, no browser extension, no copying drafts into x.com.',
      boundary:
        `Antwork publishes and schedules posts and threads to your own X account, reads the engagement on your own posts (${METRICS_PLAN.en}), and replies to comments on them once you approve the reply. It does not follow, like or repost on your behalf, read your direct messages, or search and scrape other accounts.`,
      native:
        'ChatGPT does not post to X on its own. Its app directory lists Antwork, an official app built for publishing: you click Connect, sign in, and its drafting, scheduling and publishing tools appear in the composer, with no API key and no browser extension.',
      faq: [
        {
          question: 'Can ChatGPT post to X (Twitter) automatically?',
          answer:
            'It publishes when you ask it to, and it can schedule posts for later. Each post is saved as a draft first and goes out when you ask, so it is automatic in the sense of no copying and pasting. It posts unsupervised only where you set that up, with an Autopilot routine or a repeating post.',
        },
        {
          question: 'Is there a ChatGPT app for X?',
          answer:
            'ChatGPT has no built-in way to post to X. Antwork adds one as an official app in ChatGPT\'s app directory, using X\'s official API and a token you approve on X\'s own consent screen. You can revoke it from X at any time.',
        },
        {
          question: 'Will ChatGPT get the X character count right?',
          answer:
            'Yes, because Antwork checks it rather than ChatGPT guessing. X weighs characters instead of counting them: links count as a fixed length however long they are, and characters outside the Latin range count double. Antwork counts the way X\'s server does, so a draft that fits is a draft that posts.',
        },
        {
          question: 'How do I connect ChatGPT to X?',
          answer:
            'Open Antwork in ChatGPT\'s app directory, click Connect, then sign in to Antwork and approve the permissions. Ask ChatGPT to connect X; X\'s own authorization screen opens, and once you approve it ChatGPT can post to that account. There is no API key and no X developer account to set up.',
        },
        {
          question: 'Is there a free way to post to X from ChatGPT?',
          answer:
            `Yes. ChatGPT posts to X on Antwork's Free plan, and you do not pay for X API access yourself. One ` +
            `limit comes from X's pricing: on Free an X post with a link is refused, because X charges about 13 times ` +
            `more for one, so links on X need ${PRO} or its trial, and your profile bio is the usual home for one. ` +
            `Each post can run to ${PLATFORM_TEXT_LIMITS.x} characters as X counts them.`,
        },
        {
          question: 'How many X posts can I publish on each plan?',
          answer: `${X_PLAN_LINE.en} A thread counts each of its posts.`,
        },
        {
          question: 'Can ChatGPT post a thread on X?',
          answer:
            `Yes. Ask ChatGPT for a thread and Antwork publishes it as one: the first post, then up to ` +
            `${THREAD_MAX_EXTRA_PARTS} replies in order, each within X's ${PLATFORM_TEXT_LIMITS.x}-character limit and ` +
            `at most one of them with a link. It works on every plan, can be scheduled like any post, and each post in ` +
            `the thread counts as one X post toward your plan and the account's daily limit.`,
        },
        {
          question: 'Can ChatGPT read X posts?',
          answer:
            `Only your own, through Antwork. Once your X account is connected, and ${METRICS_PLAN.en}, ChatGPT can read the engagement on the posts you published, to tell you which ones did best. Antwork does not search X, read other accounts' posts or open X links, and it needs your own account connected to do anything.`,
        },
      ],
      updated: LEAF_DEC2_UPDATED,
    },
    es: {
      title: 'Conecta ChatGPT con X (Twitter): publica gratis | Antwork',
      description:
        `Para conectar ChatGPT con X, añade Antwork desde el directorio de apps de ChatGPT y aprueba X una vez. Gratis para ${PLANS.free.accounts} cuentas, sin tarjeta.`,
      h1: ['Publica en X (Twitter) desde', 'ChatGPT', ''],
      subhead:
        `Para conectar ChatGPT con X, añade Antwork desde el directorio de apps de ChatGPT y aprueba tu cuenta de X una vez. Después ChatGPT redacta posts con tu voz, los ajusta al límite de X y los programa o publica cuando los apruebas.`,
      answer:
        'Sí. ChatGPT puede publicar en X (antes Twitter) a través de Antwork, una app sobre Model Context Protocol (MCP). Conectas Antwork desde el directorio de apps de ChatGPT, inicias sesión en Antwork y apruebas X una vez en la propia pantalla de OAuth de X. A partir de ahí ChatGPT redacta publicaciones con tu voz, las cuenta como las cuenta X y las programa o publica en tu cuenta desde la conversación, mediante la API oficial de X. Sin clave de API, sin extensión de navegador y sin copiar borradores en x.com.',
      boundary:
        `Antwork publica y programa posts e hilos en tu propia cuenta de X, lee el engagement de tus propias publicaciones (${METRICS_PLAN.es}) y responde a los comentarios en ellas cuando apruebas la respuesta. No sigue, no da me gusta ni republica en tu nombre, no lee tus mensajes directos y no busca ni extrae datos de otras cuentas.`,
      native:
        'ChatGPT no publica en X por sí solo. Su directorio de apps incluye Antwork, una app oficial pensada para publicar: haces clic en Connect, inicias sesión y sus herramientas de redactar, programar y publicar aparecen en el compositor, sin clave de API ni extensión de navegador.',
      faq: [
        {
          question: '¿Puede ChatGPT publicar en X (Twitter) automáticamente?',
          answer:
            'Publica cuando se lo pides y puede programar publicaciones para más tarde. Cada publicación se guarda antes como borrador y sale cuando tú lo pides, así que es automático en el sentido de no copiar y pegar. Publica sin supervisión solo donde tú lo configuras, con una rutina de Autopilot o una publicación que se repite.',
        },
        {
          question: '¿Hay una app de ChatGPT para X?',
          answer:
            'ChatGPT no trae una forma de publicar en X. Antwork la añade como app oficial en el directorio de apps de ChatGPT, usando la API oficial de X y un token que apruebas en la propia pantalla de consentimiento de X. Puedes revocarlo desde X cuando quieras.',
        },
        {
          question: '¿Contará bien ChatGPT los caracteres de X?',
          answer:
            'Sí, porque lo comprueba Antwork en vez de que ChatGPT lo adivine. X pondera los caracteres en lugar de contarlos: los enlaces cuentan una longitud fija sea cual sea su tamaño y los caracteres fuera del alfabeto latino cuentan doble. Antwork cuenta como el servidor de X, así que un borrador que cabe es un borrador que se publica.',
        },
        {
          question: '¿Cómo conecto ChatGPT con X?',
          answer:
            'Abre Antwork en el directorio de apps de ChatGPT y haz clic en Connect; después inicia sesión en Antwork y aprueba los permisos. Pídele a ChatGPT que conecte X: se abre la propia pantalla de autorización de X y, cuando la apruebas, ChatGPT puede publicar en esa cuenta. No hay clave de API ni cuenta de desarrollador de X que configurar.',
        },
        {
          question: '¿Hay una forma gratuita de publicar en X desde ChatGPT?',
          answer:
            `Sí. ChatGPT publica en X con el plan Free de Antwork, y no pagas tú el acceso a la API de X. Hay un ` +
            `límite que viene del precio de X: en Free se rechaza un post de X con enlace, porque X ` +
            `cobra unas 13 veces más por él, así que los enlaces en X necesitan ${PRO} o su prueba, y la biografía ` +
            `del perfil es el sitio habitual para uno. Cada post puede llegar a ${PLATFORM_TEXT_LIMITS.x} caracteres ` +
            `tal como los cuenta X.`,
        },
        {
          question: '¿Cuántos posts de X puedo publicar en cada plan?',
          answer: `${X_PLAN_LINE.es} Un hilo cuenta cada uno de sus posts.`,
        },
        {
          question: '¿Puede ChatGPT publicar un hilo en X?',
          answer:
            `Sí. Pídele a ChatGPT un hilo y Antwork lo publica como tal: el primer post y después hasta ` +
            `${THREAD_MAX_EXTRA_PARTS} respuestas en orden, cada una dentro del límite de ${PLATFORM_TEXT_LIMITS.x} ` +
            `caracteres de X y como mucho una con enlace. Funciona en todos los planes, se puede programar como ` +
            `cualquier post, y cada post del hilo cuenta como un post de X para tu plan y para el límite diario de la cuenta.`,
        },
        {
          question: '¿Puede ChatGPT leer posts de X?',
          answer:
            `Solo los tuyos, a través de Antwork. Con tu cuenta de X conectada, y ${METRICS_PLAN.es}, ChatGPT puede leer el engagement de los posts que publicaste para decirte cuáles funcionaron mejor. Antwork no busca en X, no lee posts de otras cuentas ni abre enlaces de X, y necesita tu propia cuenta conectada para hacer cualquier cosa.`,
        },
      ],
      updated: LEAF_DEC2_UPDATED,
    },
  },
  'chatgpt/facebook': {
    en: {
      // Retitled 2026-10-22: the old title ran to 78 characters and was cut in
      // the SERP.
      // 2026-11-23 (#3243): the question is how to connect ("connect facebook
      // pages to chatgpt"), so it gets the Instagram leaf's
      // 2026-11-20 shape: the connect query first, the description opening
      // with the answer and the free allowance.
      title: 'Connect ChatGPT to Facebook Pages: Post Free | Antwork',
      description:
        `Yes, ChatGPT can post to your Facebook Page. Antwork is free for ${PLANS.free.accounts} accounts with no card: connect your Facebook Pages to ChatGPT and it drafts, schedules and posts once you approve.`,
      h1: ['Post to your Facebook Page from', 'ChatGPT', ''],
      subhead:
        'ChatGPT drafts Page posts in the voice of your recent ones, attaches your images or video, and schedules or publishes them to the Pages you manage once you approve. No workflow to build.',
      answer:
        'Yes. To connect Facebook Pages to ChatGPT, you use Antwork, a Model Context Protocol (MCP) app that lets ChatGPT post to a Facebook Page directly. Setup takes three steps: connect Antwork from ChatGPT\'s app directory and sign in, connect Facebook once on Facebook\'s own login screen, and pick the Pages you manage. From then on ChatGPT reads your recent Page posts, writes new ones in that voice, and schedules or publishes them with images or a video from inside the conversation, through Meta\'s official Pages API. There is no Zapier or Make scenario to build, no copying drafts into Meta Business Suite, no API key and no browser extension.',
      boundary:
        `Antwork publishes and schedules to Facebook Pages you manage and reads the engagement on those Pages' posts (${METRICS_PLAN.en}). It does not post to personal profiles or Groups, does not use Messenger or Marketplace, and does not browse or scrape other Pages or people.`,
      native:
        'ChatGPT does not post to Facebook on its own. The usual answers are a scheduler you copy the draft into, like Meta Business Suite, or a Zapier or Make workflow you build and maintain. ChatGPT\'s app directory also lists Antwork, an official app built for publishing: you click Connect, sign in, and its drafting, scheduling and publishing tools appear in the composer, with no API key and no browser extension.',
      faq: [
        {
          question: 'Can ChatGPT post to Facebook?',
          answer:
            'Yes, to a Facebook Page, when you connect an app. With Antwork connected, ChatGPT drafts a post in the conversation, shows it to you, and schedules or publishes it to the Page you choose once you approve. ChatGPT also asks for your permission before an app writes anything.',
        },
        {
          question: 'Can ChatGPT post to my personal Facebook profile?',
          answer:
            'No. Meta only lets third-party apps publish to Facebook Pages, not to personal profiles, and that applies to every tool built on its API. If you post as a business, a creator or a brand, a Page is what you connect.',
        },
        {
          question: 'Do I need Meta Business Suite, Zapier or Make?',
          answer:
            'Not to post from ChatGPT. Meta Business Suite schedules Page posts, but you write or paste them there yourself. Zapier and Make can post to a Page from a workflow you design, which suits posts triggered by something outside the chat. With Antwork, ChatGPT itself drafts, schedules and publishes, and you approve each post in the conversation.',
        },
        {
          question: 'How do I connect Facebook Pages to ChatGPT?',
          answer:
            'Open Antwork in ChatGPT\'s app directory, click Connect, then sign in to Antwork and approve the permissions. Ask ChatGPT to connect Facebook; Facebook\'s own login opens, and you choose the Pages ChatGPT may post to. There is no API key at any point.',
        },
        {
          question: 'Is there a ChatGPT Facebook plugin?',
          answer:
            'Yes, for publishing. Antwork is an official app in ChatGPT\'s app directory that publishes to Facebook Pages: you open its listing, click Connect, sign in, and connect your Pages on Facebook\'s own login screen.',
        },
        {
          question: 'Can ChatGPT read public Facebook data?',
          answer:
            `Not through Antwork. Antwork reads the posts and engagement of the Facebook Pages you connect, so ChatGPT can write in their voice and, ${METRICS_PLAN.en}, tell you what worked. It does not read other Pages, people's profiles, Groups or any public Facebook data.`,
        },
        {
          question: 'Is it free to post to Facebook from ChatGPT?',
          answer:
            `Yes, to start. ${PLAN_LINE.en} ` +
            `There is no Zapier or Make subscription to add, because ChatGPT drafts and posts directly.`,
        },
        {
          question: 'What can ChatGPT post to a Facebook Page?',
          answer:
            'A text post, a post with up to ten images, or a post with one video, never images and a video together. A Page Story is one photo or one video of up to 60 seconds, and Facebook shows no text on it. ChatGPT writes the copy; the images and video are yours, attached in the chat or picked from your Antwork library.',
        },
        {
          question: 'Can ChatGPT reply to comments on my Facebook Page?',
          answer:
            `No. Reading and replying to Facebook comments needs a Meta permission Antwork does not have, so you answer them in Facebook or Meta Business Suite. Antwork already ${COMMENTS_LIVE.en}. It does not use Messenger.`,
        },
      ],
      updated: LEAF_NOV23_UPDATED,
    },
    es: {
      title: 'Conecta ChatGPT con tus Páginas de Facebook, gratis | Antwork',
      description:
        `Antwork es gratis para ${PLANS.free.accounts} cuentas, sin tarjeta: ChatGPT redacta, programa y publica en las Páginas de Facebook que gestionas. Sin Zapier ni clave de API.`,
      h1: ['Publica en tu Página de Facebook desde', 'ChatGPT', ''],
      subhead:
        'ChatGPT redacta posts para tu Página con la voz de los recientes, adjunta tus imágenes o tu vídeo y los programa o publica en las Páginas que gestionas cuando los apruebas. Sin flujos que montar.',
      answer:
        'Sí. ChatGPT puede publicar directamente en una Página de Facebook a través de Antwork, una app sobre Model Context Protocol (MCP). Conectas Antwork desde el directorio de apps de ChatGPT, inicias sesión en Antwork, conectas Facebook una vez en la propia pantalla de inicio de sesión de Facebook y eliges las Páginas que gestionas. A partir de ahí ChatGPT lee las publicaciones recientes de tu Página, escribe nuevas con esa voz y las programa o publica con imágenes o un vídeo desde la conversación, mediante la API oficial de Páginas de Meta. No hay que montar un escenario en Zapier o Make, ni copiar borradores en Meta Business Suite, ni pegar una clave de API, ni instalar una extensión de navegador.',
      boundary:
        `Antwork publica y programa en las Páginas de Facebook que gestionas y lee el engagement de sus publicaciones (${METRICS_PLAN.es}). No publica en perfiles personales ni en Grupos, no usa Messenger ni Marketplace, y no navega ni extrae datos de otras Páginas o personas.`,
      native:
        'ChatGPT no publica en Facebook por sí solo. Las respuestas habituales son un programador donde pegas el borrador, como Meta Business Suite, o un flujo de Zapier o Make que montas y mantienes tú. El directorio de apps de ChatGPT también incluye Antwork, una app oficial pensada para publicar: haces clic en Connect, inicias sesión y sus herramientas de redactar, programar y publicar aparecen en el compositor, sin clave de API ni extensión de navegador.',
      faq: [
        {
          question: '¿Puede ChatGPT publicar en Facebook?',
          answer:
            'Sí, en una Página de Facebook, si conectas una app. Con Antwork conectado, ChatGPT redacta el post en la conversación, te lo enseña y lo programa o publica en la Página que elijas cuando lo apruebas. Además, ChatGPT te pide permiso antes de que una app escriba nada.',
        },
        {
          question: '¿Puede ChatGPT publicar en mi perfil personal de Facebook?',
          answer:
            'No. Meta solo permite que apps de terceros publiquen en Páginas de Facebook, no en perfiles personales, y eso vale para cualquier herramienta construida sobre su API. Si publicas como negocio, creador o marca, lo que conectas es una Página.',
        },
        {
          question: '¿Necesito Meta Business Suite, Zapier o Make?',
          answer:
            'Para publicar desde ChatGPT, no. Meta Business Suite programa posts de Página, pero los escribes o pegas tú allí. Zapier y Make pueden publicar en una Página desde un flujo que diseñas, algo útil cuando la publicación la dispara algo fuera del chat. Con Antwork es el propio ChatGPT quien redacta, programa y publica, y tú decides qué sale en la conversación.',
        },
        {
          question: '¿Cómo conecto ChatGPT con Facebook?',
          answer:
            'Abre Antwork en el directorio de apps de ChatGPT y haz clic en Connect; después inicia sesión en Antwork y aprueba los permisos. Pídele a ChatGPT que conecte Facebook: se abre el propio inicio de sesión de Facebook y eliges las Páginas en las que ChatGPT puede publicar. En ningún momento hay una clave de API.',
        },
        {
          question: '¿Hay un plugin de Facebook para ChatGPT?',
          answer:
            'Sí, para publicar. Antwork es una app oficial del directorio de apps de ChatGPT que publica en Páginas de Facebook: abres su ficha, haces clic en Connect, inicias sesión y conectas tus Páginas en la propia pantalla de inicio de sesión de Facebook.',
        },
        {
          question: '¿Puede ChatGPT leer datos públicos de Facebook?',
          answer:
            `No a través de Antwork. Antwork lee las publicaciones y el engagement de las Páginas de Facebook que conectas, para que ChatGPT escriba con su voz y, ${METRICS_PLAN.es}, te diga qué funcionó. No lee otras Páginas, perfiles de personas, Grupos ni datos públicos de Facebook.`,
        },
        {
          question: '¿Es gratis publicar en Facebook desde ChatGPT?',
          answer:
            `Sí, para empezar. ${PLAN_LINE.es} ` +
            `No hace falta añadir una suscripción de Zapier o Make, porque ChatGPT redacta y publica directamente.`,
        },
        {
          question: '¿Qué puede publicar ChatGPT en una Página de Facebook?',
          answer:
            'Un post de texto, un post con hasta diez imágenes o un post con un vídeo, nunca imágenes y vídeo a la vez. Una historia de Página es una foto o un vídeo de hasta 60 segundos, y Facebook no muestra texto en ella. ChatGPT escribe el texto; las imágenes y el vídeo son tuyos, adjuntos en el chat o elegidos de tu biblioteca de Antwork.',
        },
        {
          question: '¿Puede ChatGPT responder a los comentarios de mi Página de Facebook?',
          answer:
            `No. Leer y responder comentarios de Facebook necesita un permiso de Meta que Antwork no tiene, así que los contestas en Facebook o en Meta Business Suite. Antwork ya ${COMMENTS_LIVE.es}. No usa Messenger.`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
  },
  'chatgpt/tiktok': {
    en: {
      // Written to `schedule tiktok posts` (229/mo AI search) and `chatgpt
      // tiktok` (30/mo): the title says schedule, the snippet says public and free.
      title: 'Schedule TikTok Posts From ChatGPT, Public & Free | Antwork',
      description:
        `Antwork is free for ${PLANS.free.accounts} social accounts, no card: ChatGPT writes the caption and posts or schedules your TikTok video, public included, through TikTok\'s Direct Post API.`,
      h1: ['Post to TikTok from', 'ChatGPT', ''],
      subhead:
        'ChatGPT writes the caption and the hook for your video, you choose who can see it, and it goes out now or at the time you name, publicly, through TikTok\'s Direct Post API.',
      answer:
        'Yes. ChatGPT can post and schedule TikTok videos through Antwork, a Model Context Protocol (MCP) app listed in ChatGPT\'s app directory. You connect Antwork there, sign in, and connect TikTok once on TikTok\'s own login screen. From then on ChatGPT writes the caption and the hook, then publishes your video or schedules it for the day and time you name, from inside the conversation. Antwork posts through its own TikTok app on TikTok\'s Direct Post API. That matters because TikTok restricts unaudited apps to private posts, so a tool on an unaudited app can publish a video that nobody else can see.',
      boundary:
        'Antwork publishes and schedules videos to your own TikTok account. It does not make or edit the video, post photo carousels, send drafts to your TikTok inbox, delete a video once it is live, browse the For You feed, follow, like or comment on other accounts, or send direct messages. It reads the views, likes, comments and shares on your public videos.',
      native:
        'ChatGPT does not post to TikTok on its own: without an app it writes a caption you paste into TikTok yourself. TikTok\'s own MCP server, from TikTok for Business, runs ads rather than organic posts. ChatGPT\'s app directory lists Antwork, an official app built for publishing: you click Connect, sign in, and its drafting, scheduling and publishing tools appear in the composer, with no API key, no TikTok developer account and no browser extension.',
      faq: [
        {
          question: 'Can ChatGPT post to TikTok?',
          answer:
            'Yes, with an app connected. With Antwork, ChatGPT writes the caption for a video you provide, shows you the post, and publishes or schedules it to your TikTok account once you approve. A post goes out when you ask, or on a schedule you set up, and ChatGPT asks for your permission before an app writes anything.',
        },
        {
          question: 'How do I schedule TikTok posts from ChatGPT?',
          answer:
            `Attach the video, ask for a caption, and give a day and time, such as "schedule it for Friday at 6pm". ` +
            `ChatGPT saves the post as a draft in Antwork, asks you who can see it and TikTok's other settings, ` +
            `and it is scheduled once you answer and confirm. Antwork schedules up to ${MAX_SCHEDULE_DAYS} days ahead and ` +
            `publishes at that time whether or not the chat is still open; you can move or cancel a scheduled post ` +
            `from the chat or the web app. TikTok's own scheduler, by comparison, reaches 10 days ahead.`,
        },
        {
          question: 'Will my TikTok posts be public?',
          answer:
            'They can be. Antwork posts through TikTok\'s Direct Post API, so TikTok offers the same audience options it shows you in the app, including everyone, rather than only private. TikTok requires you to choose the audience yourself for each post, so before it goes out ChatGPT asks you, with the options TikTok offers your account, and never picks for you.',
        },
        {
          question: 'Can I attach the video in ChatGPT?',
          answer:
            `Yes. A video you attach in the ChatGPT conversation, up to ${CHATGPT_FILE_CAP}, goes onto the post. ` +
            `ChatGPT's mobile apps do not pass the file on, so from a phone the video goes in through the media ` +
            `link ChatGPT gives you with the draft, which opens the post in Antwork with the media picker open.`,
        },
        {
          question: 'What can I set on a TikTok post?',
          answer:
            'The settings TikTok asks the creator to choose: who can see the video, from the options TikTok offers your account; whether comments, Duets and Stitches are allowed, all off until you turn them on, as TikTok requires; and whether the video promotes your own brand or a paid partnership. ChatGPT asks you each one in the chat every time you post, and shows TikTok\'s music usage declaration for you to agree to; it cannot choose them for you. After your first TikTok it can offer the settings you used last time in one question, and still waits for your yes. You can also set them in Antwork.',
        },
        {
          question: 'How long can a TikTok video be?',
          answer:
            `Up to ${TIKTOK_MAX_MINUTES} minutes, or less if TikTok allows your account less: Antwork asks TikTok ` +
            `for your account's own maximum before it posts. The file can be up to ${UPLOAD_CAP}, Antwork's upload ` +
            `limit, in ${TIKTOK_FORMATS.join(', ')}, at ${TIKTOK_RATIOS}. The caption can run to ` +
            `${PLATFORM_TEXT_LIMITS.tiktok.toLocaleString('en-US')} characters.`,
        },
        {
          question: 'How many TikToks can ChatGPT post a day?',
          answer:
            `On the Free plan, ${PLANS.free.postsPerMonth} posts a month across all your accounts. ${PRO}, its ` +
            `trial and the plans above have no monthly limit, with up to ${QUEUED_POST_CAPS.paid} posts waiting on ` +
            `the calendar per account. On every plan, each TikTok account can publish up to ` +
            `${DAILY_POST_CAPS.paid.tiktok} posts in any 24 hours through Antwork: TikTok itself limits each ` +
            `creator to about ${DAILY_POST_CAPS.paid.tiktok} a day, counted across every app that posts for them.`,
        },
        {
          question: 'Can ChatGPT see how my TikToks performed?',
          answer:
            `Yes, for your public videos, ${METRICS_PLAN.en}. Antwork reads their views, likes, comments and shares every few hours, so ChatGPT can tell you which ones did best, and it reads your recent captions before drafting so new ones sound like you. TikTok only shares public videos with apps, so a video posted to followers or friends only has no numbers. If you connected TikTok before November 4, 2026, reconnect it once to allow the new permissions.`,
        },
        {
          question: 'Can ChatGPT delete a TikTok after it is posted?',
          answer:
            'No. TikTok\'s API gives apps no way to delete a video, so a live TikTok is removed in the TikTok app. A draft or a scheduled post that has not gone out yet can be deleted from the chat.',
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      title: 'Programa TikToks desde ChatGPT, en público y gratis | Antwork',
      description:
        `Antwork es gratis para ${PLANS.free.accounts} cuentas, sin tarjeta: ChatGPT escribe el texto y publica o programa tu vídeo de TikTok, también en público, con la API Direct Post de TikTok.`,
      h1: ['Publica en TikTok desde', 'ChatGPT', ''],
      subhead:
        'ChatGPT escribe el texto y el gancho de tu vídeo, tú eliges quién puede verlo, y sale ahora o a la hora que digas, en público, a través de la API Direct Post de TikTok.',
      answer:
        'Sí. ChatGPT puede publicar y programar vídeos de TikTok a través de Antwork, una app sobre Model Context Protocol (MCP) que está en el directorio de apps de ChatGPT. Conectas Antwork allí, inicias sesión y conectas TikTok una vez en la propia pantalla de inicio de sesión de TikTok. A partir de ahí ChatGPT escribe el texto y el gancho, y publica tu vídeo o lo programa para el día y la hora que digas, desde la conversación. Antwork publica con su propia app de TikTok sobre la API Direct Post de TikTok. Eso importa porque TikTok limita a publicaciones privadas a las apps sin auditar, así que una herramienta con una app sin auditar puede publicar un vídeo que no ve nadie más.',
      boundary:
        'Antwork publica y programa vídeos en tu propia cuenta de TikTok. No crea ni edita el vídeo, no publica carruseles de fotos, no envía borradores a tu bandeja de TikTok, no borra un vídeo ya publicado, no navega por el feed Para ti, no sigue, da me gusta ni comenta en otras cuentas, y no envía mensajes directos. Lee las visualizaciones, los me gusta, los comentarios y las veces compartidas de tus vídeos públicos.',
      native:
        'ChatGPT no publica en TikTok por sí solo: sin una app escribe un texto que pegas tú en TikTok. El servidor MCP propio de TikTok, de TikTok for Business, gestiona anuncios, no publicaciones orgánicas. El directorio de apps de ChatGPT incluye Antwork, una app oficial pensada para publicar: haces clic en Connect, inicias sesión y sus herramientas de redactar, programar y publicar aparecen en el compositor, sin clave de API, sin cuenta de desarrollador de TikTok y sin extensión de navegador.',
      faq: [
        {
          question: '¿Puede ChatGPT publicar en TikTok?',
          answer:
            'Sí, con una app conectada. Con Antwork, ChatGPT escribe el texto de un vídeo que tú aportas, te enseña la publicación y la publica o programa en tu cuenta de TikTok cuando la apruebas. Una publicación sale cuando tú lo pides, o según lo que dejes programado, y ChatGPT te pide permiso antes de que una app escriba nada.',
        },
        {
          question: '¿Cómo programo publicaciones de TikTok desde ChatGPT?',
          answer:
            `Adjunta el vídeo, pide un texto y di el día y la hora, por ejemplo "prográmalo para el viernes a las ` +
            `18:00". ChatGPT guarda la publicación como borrador en Antwork, te pregunta quién puede verla y los demás ` +
            `ajustes de TikTok, y se programa cuando respondes y lo confirmas. Antwork programa hasta con ${MAX_SCHEDULE_DAYS} ` +
            `días de antelación y publica a esa hora aunque el chat ya no esté abierto; puedes mover o cancelar una ` +
            `publicación programada desde el chat o la web. El programador de TikTok, en comparación, llega a 10 días.`,
        },
        {
          question: '¿Serán públicas mis publicaciones de TikTok?',
          answer:
            'Pueden serlo. Antwork publica con la API Direct Post de TikTok, así que TikTok ofrece las mismas opciones de audiencia que te muestra en la app, incluida todo el mundo, y no solo privada. TikTok exige que elijas tú la audiencia en cada publicación, así que antes de que salga ChatGPT te pregunta, con las opciones que TikTok ofrece a tu cuenta, y nunca la elige por ti.',
        },
        {
          question: '¿Puedo adjuntar el vídeo en ChatGPT?',
          answer:
            `Sí. Un vídeo que adjuntas en la conversación de ChatGPT, de hasta ${CHATGPT_FILE_CAP}, va a la ` +
            `publicación. Las apps móviles de ChatGPT no pasan el archivo, así que desde el móvil el vídeo se ` +
            `añade desde el enlace de medios que te da ChatGPT con el borrador, que abre la publicación en ` +
            `Antwork con el selector de medios abierto.`,
        },
        {
          question: '¿Qué puedo ajustar en una publicación de TikTok?',
          answer:
            'Los ajustes que TikTok pide elegir al creador: quién puede ver el vídeo, entre las opciones que TikTok ofrece a tu cuenta; si se permiten comentarios, Dúos y Stitch, todos desactivados hasta que los actives, como exige TikTok; y si el vídeo promociona tu propia marca o una colaboración pagada. ChatGPT te pregunta cada uno en el chat cada vez que publicas, y te muestra la declaración de uso de música de TikTok para que la aceptes; no puede elegirlos por ti. Después de tu primer TikTok puede ofrecerte en una sola pregunta los ajustes que usaste la última vez, y aun así espera tu sí. También puedes ajustarlos en Antwork.',
        },
        {
          question: '¿Cuánto puede durar un vídeo de TikTok?',
          answer:
            `Hasta ${TIKTOK_MAX_MINUTES} minutos, o menos si TikTok permite menos a tu cuenta: Antwork le pregunta a ` +
            `TikTok el máximo de tu cuenta antes de publicar. El archivo puede pesar hasta ${UPLOAD_CAP}, el límite ` +
            `de subida de Antwork, en ${TIKTOK_FORMATS.join(', ')}, con formato ${TIKTOK_RATIOS}. El texto puede ` +
            `llegar a ${PLATFORM_TEXT_LIMITS.tiktok.toLocaleString('es-ES')} caracteres.`,
        },
        {
          question: '¿Cuántos TikToks puede publicar ChatGPT al día?',
          answer:
            `En el plan Free, ${PLANS.free.postsPerMonth} publicaciones al mes entre todas tus cuentas. ${PRO}, ` +
            `su prueba y los planes superiores no tienen límite mensual, con hasta ${QUEUED_POST_CAPS.paid} ` +
            `publicaciones esperando en el calendario por cuenta. En todos los planes, cada cuenta de TikTok puede ` +
            `publicar hasta ${DAILY_POST_CAPS.paid.tiktok} publicaciones en cualquier periodo de 24 horas con ` +
            `Antwork: el propio TikTok limita a cada creador a unas ${DAILY_POST_CAPS.paid.tiktok} al día, ` +
            `contando todas las apps que publican por él.`,
        },
        {
          question: '¿Puede ChatGPT ver qué tal han ido mis TikToks?',
          answer:
            `Sí, de tus vídeos públicos, ${METRICS_PLAN.es}. Antwork lee sus visualizaciones, me gusta, comentarios y veces compartidas cada pocas horas, así que ChatGPT puede decirte cuáles funcionaron mejor, y lee tus textos recientes antes de redactar para que los nuevos suenen a ti. TikTok solo comparte con las apps los vídeos públicos, así que uno publicado solo para seguidores o amigos no tiene cifras. Si conectaste TikTok antes del 4 de noviembre de 2026, vuelve a conectarlo una vez para permitir los nuevos permisos.`,
        },
        {
          question: '¿Puede ChatGPT borrar un TikTok ya publicado?',
          answer:
            'No. La API de TikTok no deja que las apps borren vídeos, así que un TikTok publicado se borra desde la app de TikTok. Un borrador o una publicación programada que aún no ha salido sí se puede borrar desde el chat.',
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
  },
  // Claude Code x LinkedIn and x Instagram, 2026-10-23. `claude code linkedin`
  // 40/mo and `claude code instagram` 30/mo (US, Google Ads via DataForSEO,
  // both LOW competition, peaked at 90 and 70 in March). Asked "How do I post
  // to LinkedIn/Instagram from Claude Code?", ChatGPT answers with a setup and
  // cites postiz.com/claude-code/<platform> first, then Lemonpost, Blotato and
  // Digital Javelina: the page shape it cites exists, and every alternative it
  // offers to Postiz is "register your own developer app". What it does not
  // say, and these pages do: no API key or developer app at any point, drafts
  // in the voice of the account's recent posts, files attached straight from
  // the repo, and (Instagram) the professional-account rule up front.
  'claude-code/linkedin': {
    en: {
      title: 'Post to LinkedIn From Claude Code: MCP Setup, No API Key | Antwork',
      description:
        `Yes, Claude Code can post to LinkedIn. Add Antwork with one command, approve LinkedIn once, and Claude Code drafts, schedules and publishes to your profile or Company Page. Free for ${PLANS.free.accounts} accounts.`,
      h1: ['Post to LinkedIn from', 'Claude Code', ''],
      subhead:
        'Claude Code turns what you shipped (the README, the commits, the release notes) into a LinkedIn post in the voice of your recent ones, shows it to you in the terminal, and schedules or publishes it once you approve.',
      answer:
        `Yes. Claude Code can post to LinkedIn through Antwork, a hosted Model Context Protocol (MCP) server. ` +
        `Run claude mcp add antwork --transport http https://api.antwork.io/mcp, type /mcp in Claude Code to approve ` +
        `Antwork in the browser, then ask Claude Code to connect LinkedIn and approve it once on LinkedIn's own consent ` +
        `screen. From then on Claude Code drafts, schedules and publishes posts to your personal profile or a Company ` +
        `Page you manage, from the terminal. Antwork calls LinkedIn's official API with the scopes you granted, so there ` +
        `is no API key, no LinkedIn developer app to register and no session cookie to hand over.`,
      boundary:
        `Antwork publishes, schedules and reads the engagement on your own LinkedIn posts (${METRICS_PLAN.en}), and replies to comments on a ` +
        `Company Page's posts once you approve the reply. It does not comment on other people's posts, read comments on ` +
        `a personal profile, search or scrape profiles, enrich leads, send connection requests or send direct messages.`,
      native:
        `Claude Code has no LinkedIn access of its own, and neither Anthropic nor LinkedIn ships a LinkedIn MCP server for ` +
        `it. The open-source servers on GitHub ask you to register your own LinkedIn developer app and manage its token, ` +
        `or drive your logged-in browser session, which LinkedIn's User Agreement prohibits. Antwork is hosted on ` +
        `LinkedIn's official API instead: one command, one browser approval, and its tools appear in Claude Code like any other.`,
      faq: [
        {
          question: 'How do I connect LinkedIn to Claude Code?',
          answer:
            'Run claude mcp add antwork --transport http https://api.antwork.io/mcp in your terminal, start Claude Code and type /mcp, then pick antwork and approve it in the browser. Ask Claude Code to connect LinkedIn: it returns a link to LinkedIn\'s own consent screen, and once you approve it Claude Code can post to your profile or Company Page. Or install the Antwork plugin with /plugin marketplace add polynode-co/antwork-skills and /plugin install antwork@antwork, which connects the server and adds the posting skills in one step.',
        },
        {
          question: 'Can Claude Code write a LinkedIn post from my repository?',
          answer:
            'Yes. Claude Code already reads your README, commits and release notes; with Antwork connected it also reads your recent posts (a Company Page\'s from LinkedIn; for a personal profile, the ones you published through Antwork), so the draft sounds like you rather than like a changelog. It shows you the draft first and publishes or schedules it only when you ask, as a separate step.',
        },
        {
          question: 'Do I need a LinkedIn API key or developer app?',
          answer:
            'No. Antwork is the LinkedIn app: you approve it on LinkedIn\'s consent screen and it posts with the w_member_social scope for your profile and w_organization_social for Company Pages. There is no client ID, secret or token for you to create, paste or rotate.',
        },
        {
          question: 'What do I need to run Claude Code with Antwork?',
          answer:
            `Claude Code itself, on a Claude Pro, Max or Team plan or with an Anthropic API key. Antwork\'s Free plan covers ${PLANS.free.accounts} social accounts and ${PLANS.free.postsPerMonth} posts a month with no card, so a LinkedIn profile and one more account cost nothing.`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      title: 'Publica en LinkedIn desde Claude Code: configuración MCP sin clave de API | Antwork',
      description:
        `Sí, Claude Code puede publicar en LinkedIn. Añade Antwork con un comando, aprueba LinkedIn una vez y Claude Code redacta, programa y publica en tu perfil o tu página de empresa. Gratis para ${PLANS.free.accounts} cuentas.`,
      h1: ['Publica en LinkedIn desde', 'Claude Code', ''],
      subhead:
        'Claude Code convierte lo que lanzaste (el README, los commits, las notas de versión) en una publicación de LinkedIn con la voz de tus publicaciones recientes, te la muestra en la terminal y la programa o publica cuando la apruebas.',
      answer:
        `Sí. Claude Code puede publicar en LinkedIn a través de Antwork, un servidor de Model Context Protocol (MCP) alojado. ` +
        `Ejecuta claude mcp add antwork --transport http https://api.antwork.io/mcp, escribe /mcp en Claude Code para aprobar ` +
        `Antwork en el navegador y después pide a Claude Code que conecte LinkedIn y apruébalo una vez en la propia pantalla de ` +
        `consentimiento de LinkedIn. A partir de ahí Claude Code redacta, programa y publica en tu perfil personal o en una ` +
        `página de empresa que gestionas, desde la terminal. Antwork usa la API oficial de LinkedIn con los permisos que concediste, ` +
        `así que no hay clave de API, ni app de desarrollador de LinkedIn que registrar, ni cookie de sesión que entregar.`,
      boundary:
        `Antwork publica, programa y lee el engagement de tus propias publicaciones de LinkedIn (${METRICS_PLAN.es}), y responde a comentarios en las ` +
        `publicaciones de una página de empresa cuando apruebas la respuesta. No comenta en publicaciones de otras personas, no lee ` +
        `comentarios de un perfil personal, no busca ni extrae perfiles, no enriquece leads, no envía solicitudes de conexión ni mensajes directos.`,
      native:
        `Claude Code no tiene acceso propio a LinkedIn, y ni Anthropic ni LinkedIn ofrecen un servidor MCP de LinkedIn para él. ` +
        `Los servidores de código abierto de GitHub te piden registrar tu propia app de desarrollador de LinkedIn y gestionar su ` +
        `token, o manejan tu sesión iniciada en el navegador, algo que el Acuerdo de usuario de LinkedIn prohíbe. Antwork está ` +
        `alojado sobre la API oficial de LinkedIn: un comando, una aprobación en el navegador, y sus herramientas aparecen en Claude Code como las demás.`,
      faq: [
        {
          question: '¿Cómo conecto LinkedIn a Claude Code?',
          answer:
            'Ejecuta claude mcp add antwork --transport http https://api.antwork.io/mcp en la terminal, abre Claude Code y escribe /mcp, elige antwork y apruébalo en el navegador. Pide a Claude Code que conecte LinkedIn: te devuelve un enlace a la propia pantalla de consentimiento de LinkedIn y, al aprobarla, Claude Code puede publicar en tu perfil o tu página de empresa. También puedes instalar el plugin de Antwork con /plugin marketplace add polynode-co/antwork-skills y /plugin install antwork@antwork, que conecta el servidor y añade las skills de publicación en un solo paso.',
        },
        {
          question: '¿Puede Claude Code escribir una publicación de LinkedIn a partir de mi repositorio?',
          answer:
            'Sí. Claude Code ya lee tu README, tus commits y tus notas de versión; con Antwork conectado también lee tus publicaciones recientes (las de una página de empresa desde LinkedIn; en un perfil personal, las que publicaste con Antwork), así que el borrador suena a ti y no a un changelog. Primero te enseña el borrador y solo lo publica o programa cuando se lo pides, como un paso aparte.',
        },
        {
          question: '¿Necesito una clave de API o una app de desarrollador de LinkedIn?',
          answer:
            'No. Antwork es la app de LinkedIn: la apruebas en la pantalla de consentimiento de LinkedIn y publica con el permiso w_member_social para tu perfil y w_organization_social para páginas de empresa. No hay client ID, secreto ni token que crear, pegar o renovar.',
        },
        {
          question: '¿Qué necesito para usar Claude Code con Antwork?',
          answer:
            `Claude Code, con un plan Claude Pro, Max o Team o con una clave de API de Anthropic. El plan Free de Antwork incluye ${PLANS.free.accounts} cuentas sociales y ${PLANS.free.postsPerMonth} publicaciones al mes sin tarjeta, así que un perfil de LinkedIn y otra cuenta no cuestan nada.`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
  },
  'claude-code/instagram': {
    en: {
      title: 'Post to Instagram From Claude Code: MCP Setup, No Meta App | Antwork',
      description:
        'Yes, Claude Code can post to Instagram. Add Antwork with one command, connect your Business or Creator account once, and Claude Code captions, schedules and publishes photos, carousels, Reels and Stories from the terminal.',
      h1: ['Post to Instagram from', 'Claude Code', ''],
      subhead:
        'Point Claude Code at an image or video in your project. It writes the caption in the voice of your recent posts, attaches the file, and schedules or publishes to your Business or Creator account once you approve.',
      answer:
        `Yes. Claude Code can post to Instagram through Antwork, a hosted Model Context Protocol (MCP) server. Run ` +
        `claude mcp add antwork --transport http https://api.antwork.io/mcp, type /mcp in Claude Code to approve Antwork in ` +
        `the browser, then ask Claude Code to connect Instagram and approve it once on Instagram's own login screen with a ` +
        `professional account (Business or Creator). From then on Claude Code captions, schedules and publishes posts, ` +
        `carousels, Reels and Stories, attaching images or video straight from files on your disk. Antwork uses Instagram's official ` +
        `publishing API, so there is no Meta developer app to create, no access token to generate and no public URL to host your media on.`,
      boundary:
        `Antwork publishes and schedules to your own Instagram professional account and reads the engagement on your own posts (${METRICS_PLAN.en}). It does not browse or scrape other accounts, send or read direct messages, follow or like on your behalf, delete a live post, or read and reply to comments.`,
      native:
        'Claude Code cannot publish to Instagram by itself, and neither Anthropic nor Meta ships an Instagram MCP server for it. Doing it yourself means a Meta developer app, an access token you refresh, and hosting every image at a public URL before Instagram will take it. Antwork does that part: one command, one approval on Instagram\'s screen, and the files you point Claude Code at go up as they are.',
      faq: [
        {
          question: 'How do I connect Instagram to Claude Code?',
          answer:
            'Run claude mcp add antwork --transport http https://api.antwork.io/mcp, start Claude Code and type /mcp, then pick antwork and approve it in the browser. Ask Claude Code to connect Instagram: it returns a link to Instagram\'s own login screen, where you approve your Business or Creator account. Or install the Antwork plugin with /plugin marketplace add polynode-co/antwork-skills and /plugin install antwork@antwork, which connects the server and adds the posting skills in one step.',
        },
        {
          question: 'Can Claude Code post an image from my project folder?',
          answer:
            'Yes. Name the file (for example ./assets/launch.jpg) and Claude Code uploads it to Antwork and attaches it to the draft; videos work the same way for Reels. You do not need to host the file anywhere first. Claude Code shows you the caption and the media before anything is published.',
        },
        {
          question: 'Can I connect a personal Instagram account?',
          answer:
            'No. Instagram only lets third-party apps publish to professional accounts, Business or Creator. Switching an account to Creator is free and done in Instagram\'s own settings, and it keeps your followers and posts.',
        },
        {
          question: 'Do I need a Meta developer app or an access token?',
          answer:
            'No. Antwork is the app: you approve it on Instagram\'s login screen and it publishes with the permissions you granted. There is no Meta app review, client secret or long-lived token for you to create or refresh, and no Facebook Page to link.',
        },
        {
          question: 'What can Claude Code post to Instagram?',
          answer:
            'Single photo or video posts, carousels of up to ten items that can mix images and video, Reels, and Stories. Instagram takes only JPEG images, but a PNG screenshot is fine: Antwork converts it to JPEG at publish. Claude Code saves each post as a draft first and publishes or schedules it only when you ask.',
        },
        {
          question: 'Can Claude Code reply to Instagram comments?',
          answer:
            `No. Reading and replying to Instagram comments needs a Meta permission Antwork does not have. Antwork already ${COMMENTS_LIVE.en}.`,
        },
        {
          question: 'What do I need to run Claude Code with Antwork?',
          answer:
            `Claude Code itself, on a Claude Pro, Max or Team plan or with an Anthropic API key. ${PLAN_LINE.en}`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
    es: {
      title: 'Publica en Instagram desde Claude Code: configuración MCP sin app de Meta | Antwork',
      description:
        'Sí, Claude Code puede publicar en Instagram. Añade Antwork con un comando, conecta tu cuenta de Empresa o Creador una vez y Claude Code escribe pies de foto, programa y publica fotos, carruseles, Reels e historias desde la terminal.',
      h1: ['Publica en Instagram desde', 'Claude Code', ''],
      subhead:
        'Indica a Claude Code una imagen o un vídeo de tu proyecto. Escribe el pie de foto con la voz de tus publicaciones recientes, adjunta el archivo y programa o publica en tu cuenta de Empresa o Creador cuando lo apruebas.',
      answer:
        `Sí. Claude Code puede publicar en Instagram a través de Antwork, un servidor de Model Context Protocol (MCP) alojado. ` +
        `Ejecuta claude mcp add antwork --transport http https://api.antwork.io/mcp, escribe /mcp en Claude Code para aprobar ` +
        `Antwork en el navegador y después pide a Claude Code que conecte Instagram y apruébalo una vez en la propia pantalla de ` +
        `inicio de sesión de Instagram con una cuenta profesional (Empresa o Creador). A partir de ahí Claude Code escribe pies de ` +
        `foto, programa y publica posts, carruseles, Reels e historias, adjuntando imágenes o vídeos directamente desde archivos de tu disco. ` +
        `Antwork usa la API oficial de publicación de Instagram, así que no hay app de desarrollador de Meta que crear, ni token de ` +
        `acceso que generar, ni URL pública donde alojar tus archivos.`,
      boundary:
        `Antwork publica y programa en tu propia cuenta profesional de Instagram y lee el engagement de tus propias publicaciones (${METRICS_PLAN.es}). No navega ni extrae datos de otras cuentas, no lee ni envía mensajes directos, no sigue ni da me gusta en tu nombre, no borra una publicación ya publicada y no lee ni responde comentarios.`,
      native:
        'Claude Code no puede publicar en Instagram por sí solo, y ni Anthropic ni Meta ofrecen un servidor MCP de Instagram para él. Hacerlo tú mismo implica una app de desarrollador de Meta, un token de acceso que renovar y alojar cada imagen en una URL pública antes de que Instagram la acepte. Antwork se encarga de eso: un comando, una aprobación en la pantalla de Instagram, y los archivos que indicas a Claude Code se suben tal cual.',
      faq: [
        {
          question: '¿Cómo conecto Instagram a Claude Code?',
          answer:
            'Ejecuta claude mcp add antwork --transport http https://api.antwork.io/mcp, abre Claude Code y escribe /mcp, elige antwork y apruébalo en el navegador. Pide a Claude Code que conecte Instagram: te devuelve un enlace a la propia pantalla de inicio de sesión de Instagram, donde apruebas tu cuenta de Empresa o Creador. También puedes instalar el plugin de Antwork con /plugin marketplace add polynode-co/antwork-skills y /plugin install antwork@antwork, que conecta el servidor y añade las skills de publicación en un solo paso.',
        },
        {
          question: '¿Puede Claude Code publicar una imagen de la carpeta de mi proyecto?',
          answer:
            'Sí. Indica el archivo (por ejemplo ./assets/launch.jpg) y Claude Code lo sube a Antwork y lo adjunta al borrador; los vídeos funcionan igual para Reels. No necesitas alojar el archivo en ningún sitio antes. Claude Code te muestra el pie de foto y el archivo antes de publicar nada.',
        },
        {
          question: '¿Puedo conectar una cuenta personal de Instagram?',
          answer:
            'No. Instagram solo permite que apps de terceros publiquen en cuentas profesionales, de Empresa o de Creador. Pasar una cuenta a Creador es gratis, se hace en los propios ajustes de Instagram y conserva tus seguidores y publicaciones.',
        },
        {
          question: '¿Necesito una app de desarrollador de Meta o un token de acceso?',
          answer:
            'No. Antwork es la app: la apruebas en la pantalla de inicio de sesión de Instagram y publica con los permisos que concediste. No hay revisión de app de Meta, secreto de cliente ni token de larga duración que crear o renovar, ni Página de Facebook que vincular.',
        },
        {
          question: '¿Qué puede publicar Claude Code en Instagram?',
          answer:
            'Publicaciones de una foto o un vídeo, carruseles de hasta diez elementos que pueden mezclar imágenes y vídeo, Reels e historias. Instagram solo acepta imágenes JPEG, pero una captura PNG sirve: Antwork la convierte a JPEG al publicar. Claude Code guarda cada publicación como borrador y solo la publica o programa cuando se lo pides.',
        },
        {
          question: '¿Puede Claude Code responder a comentarios de Instagram?',
          answer:
            `No. Leer y responder comentarios de Instagram necesita un permiso de Meta que Antwork no tiene. Antwork ya ${COMMENTS_LIVE.es}.`,
        },
        {
          question: '¿Qué necesito para usar Claude Code con Antwork?',
          answer:
            `Claude Code, con un plan Claude Pro, Max o Team o con una clave de API de Anthropic. ${PLAN_LINE.es}`,
        },
      ],
      updated: LEAF_NOV4_UPDATED,
    },
  },
  'claude-code/x': {
    en: {
      title: 'Post to X (Twitter) From Claude Code: MCP Setup, No API Key | Antwork',
      description:
        `Yes, Claude Code can post to X. Add Antwork with one command, approve X once, and Claude Code drafts, schedules and publishes posts from the terminal, counted the way X counts. Free for ${PLANS.free.accounts} accounts, no X developer account.`,
      h1: ['Post to X (Twitter) from', 'Claude Code', ''],
      subhead:
        'Claude Code turns what you shipped (the commits, the merged pull requests, the release notes) into an X post in the voice of your recent ones, shows it to you in the terminal, and schedules or publishes it once you approve.',
      answer:
        `Yes. Claude Code can post to X (formerly Twitter) through Antwork, a hosted Model Context Protocol (MCP) server. ` +
        `Run claude mcp add antwork --transport http https://api.antwork.io/mcp, type /mcp in Claude Code to approve ` +
        `Antwork in the browser, then ask Claude Code to connect X and approve it once on X's own authorization screen. ` +
        `From then on Claude Code reads your recent posts on X, drafts new ones in that voice, counts them the way X does ` +
        `(up to ${PLATFORM_TEXT_LIMITS.x} characters) and schedules or publishes them to your account from the terminal, ` +
        `through X's official API. There is no X developer account to apply for, no API key or bearer token to manage ` +
        `and no pay-per-use X API bill of your own.`,
      boundary:
        `Antwork publishes and schedules posts and threads to your own X account, reads the engagement on your own posts (${METRICS_PLAN.en}), ` +
        `and replies to comments on them once you approve the reply. It does not follow, like or repost on your ` +
        `behalf, read your direct messages, or search and scrape other accounts.`,
      native:
        `Claude Code has no X access of its own, and neither Anthropic nor X ships an X MCP server for it. The open-source ` +
        `servers and skills ask you to create an X developer app, pay for X API access and keep its keys in your environment. ` +
        `Antwork is hosted on X's official API instead: one command, one browser approval, and its tools appear in Claude Code like any other.`,
      faq: [
        {
          question: 'How do I connect X to Claude Code?',
          answer:
            'Run claude mcp add antwork --transport http https://api.antwork.io/mcp in your terminal, start Claude Code and type /mcp, then pick antwork and approve it in the browser. Ask Claude Code to connect X: it returns a link to X\'s own authorization screen, and once you approve it Claude Code can post to that account. Or install the Antwork plugin with /plugin marketplace add polynode-co/antwork-skills and /plugin install antwork@antwork, which connects the server and adds the posting skills in one step.',
        },
        {
          question: 'Can Claude Code tweet what I shipped?',
          answer:
            'Yes. Claude Code already reads your commits, pull requests and release notes; with Antwork connected it also reads your recent posts on X, so the draft sounds like you rather than like a changelog. The Antwork plugin\'s /antwork ship command does this in one step. Claude Code shows you the draft first and publishes or schedules it only when you ask, as a separate step.',
        },
        {
          question: 'Do I need an X API key or developer account?',
          answer:
            `No. Antwork is the X app: you approve it on X's consent screen, and Antwork pays for the X API. ${PLAN_LINE.en} On the Free plan an X post with a link is refused, because X charges about 13 times more for one: links on X need ${PRO} or its trial.`,
        },
        {
          question: 'Can Claude Code post a thread on X?',
          answer:
            `Yes. Ask Claude Code for a thread and Antwork publishes it as one: the first post, then up to ` +
            `${THREAD_MAX_EXTRA_PARTS} replies in order, each within X's ${PLATFORM_TEXT_LIMITS.x}-character limit and ` +
            `at most one of them with a link. It works on every plan, can be scheduled like any post, and each post in ` +
            `the thread counts as one X post toward your plan and the account's daily limit.`,
        },
      ],
      updated: LEAF_DEC2_UPDATED,
    },
    es: {
      title: 'Publica en X (Twitter) desde Claude Code: configuración MCP sin clave de API | Antwork',
      description:
        `Sí, Claude Code puede publicar en X. Añade Antwork con un comando, aprueba X una vez y Claude Code redacta, programa y publica desde la terminal, contando como cuenta X. Gratis para ${PLANS.free.accounts} cuentas, sin cuenta de desarrollador de X.`,
      h1: ['Publica en X (Twitter) desde', 'Claude Code', ''],
      subhead:
        'Claude Code convierte lo que lanzaste (los commits, los pull requests fusionados, las notas de versión) en un post de X con la voz de tus posts recientes, te lo muestra en la terminal y lo programa o publica cuando lo apruebas.',
      answer:
        `Sí. Claude Code puede publicar en X (antes Twitter) a través de Antwork, un servidor de Model Context Protocol (MCP) alojado. ` +
        `Ejecuta claude mcp add antwork --transport http https://api.antwork.io/mcp, escribe /mcp en Claude Code para aprobar ` +
        `Antwork en el navegador y después pide a Claude Code que conecte X y apruébalo una vez en la propia pantalla de autorización de X. ` +
        `A partir de ahí Claude Code lee tus posts recientes en X, redacta nuevos con esa voz, los cuenta como los cuenta X ` +
        `(hasta ${PLATFORM_TEXT_LIMITS.x} caracteres) y los programa o publica en tu cuenta desde la terminal, mediante la API oficial de X. ` +
        `No hay que pedir una cuenta de desarrollador de X, ni gestionar una clave de API o un bearer token, ni pagar tú la API de X por uso.`,
      boundary:
        `Antwork publica y programa posts e hilos en tu propia cuenta de X, lee el engagement de tus propias publicaciones (${METRICS_PLAN.es}) ` +
        `y responde a los comentarios en ellas cuando apruebas la respuesta. No sigue, no da me gusta ni republica en tu nombre, ` +
        `no lee tus mensajes directos y no busca ni extrae datos de otras cuentas.`,
      native:
        `Claude Code no tiene acceso propio a X, y ni Anthropic ni X ofrecen un servidor MCP de X para él. Los servidores y skills de ` +
        `código abierto te piden crear una app de desarrollador de X, pagar el acceso a su API y guardar sus claves en tu entorno. ` +
        `Antwork está alojado sobre la API oficial de X: un comando, una aprobación en el navegador, y sus herramientas aparecen en Claude Code como las demás.`,
      faq: [
        {
          question: '¿Cómo conecto X a Claude Code?',
          answer:
            'Ejecuta claude mcp add antwork --transport http https://api.antwork.io/mcp en la terminal, abre Claude Code y escribe /mcp, elige antwork y apruébalo en el navegador. Pide a Claude Code que conecte X: te devuelve un enlace a la propia pantalla de autorización de X y, al aprobarla, Claude Code puede publicar en esa cuenta. También puedes instalar el plugin de Antwork con /plugin marketplace add polynode-co/antwork-skills y /plugin install antwork@antwork, que conecta el servidor y añade las skills de publicación en un solo paso.',
        },
        {
          question: '¿Puede Claude Code publicar en X lo que lancé?',
          answer:
            'Sí. Claude Code ya lee tus commits, tus pull requests y tus notas de versión; con Antwork conectado también lee tus posts recientes en X, así que el borrador suena a ti y no a un changelog. El comando /antwork ship del plugin de Antwork lo hace en un paso. Claude Code te enseña primero el borrador y solo lo publica o programa cuando se lo pides, como un paso aparte.',
        },
        {
          question: '¿Necesito una clave de API o una cuenta de desarrollador de X?',
          answer:
            `No. Antwork es la app de X: la apruebas en la pantalla de consentimiento de X y Antwork paga la API de X. ${PLAN_LINE.es} En el plan Free se rechaza un post de X con enlace, porque X cobra unas 13 veces más por él: los enlaces en X necesitan ${PRO} o su prueba.`,
        },
        {
          question: '¿Puede Claude Code publicar un hilo en X?',
          answer:
            `Sí. Pídele a Claude Code un hilo y Antwork lo publica como tal: el primer post y después hasta ` +
            `${THREAD_MAX_EXTRA_PARTS} respuestas en orden, cada una dentro del límite de ${PLATFORM_TEXT_LIMITS.x} ` +
            `caracteres de X y como mucho una con enlace. Funciona en todos los planes, se puede programar como ` +
            `cualquier post, y cada post del hilo cuenta como un post de X para tu plan y para el límite diario de la cuenta.`,
        },
      ],
      updated: LEAF_DEC2_UPDATED,
    },
  },
}

/** The leaf copy for a pair, or undefined when the pair has no page. */
export function leafAngle(client: string, platform: string, locale: AutomationLocale): LeafAngle | undefined {
  return LEAF_ANGLE[`${client}/${platform}`]?.[locale]
}

/* -------------------------------------------------------------------------- */
/* Link helpers                                                                */
/* -------------------------------------------------------------------------- */

/*
 * Deliberately at the end of the file. `next-sitemap.config.js` slices this
 * source between the literals `AUTOMATION_MATRIX` and
 * `export function isAutomationPair` to parse the pairs, so anything added
 * between those two changes what its regex sees. Everything down here is
 * outside that window.
 *
 * These exist so the hub route, the two parent pages, the sitemap and the tests
 * all derive their links from the matrix rather than each keeping their own
 * copy of it — an orphan is what happens when one of those copies is forgotten.
 */

/** Distinct clients that have at least one pair, in MCP_CLIENTS order. */
export function automationClients(): McpClientId[] {
  return MCP_CLIENTS.map((c) => c.id).filter((id) =>
    AUTOMATION_MATRIX.some((pair) => pair.client === id)
  )
}

/**
 * The `/automate` hub a blog post is about, from its tags (#3242): the first
 * tag that is exactly a hub client's name ("ChatGPT", "Claude Code"), case
 * ignored. Exact, so "ChatGPT plugins" or "AI Agents" never match by accident.
 * Null when no tag names one, and the post's CTA is the general start link.
 */
export function automationTopicForTags(tags: readonly string[]): { name: string; href: string } | null {
  const hubs = automationClients()
  for (const tag of tags) {
    const meta = MCP_CLIENTS.find((c) => hubs.includes(c.id) && c.name.toLowerCase() === tag.trim().toLowerCase())
    if (meta) return { name: meta.name, href: `/automate/${automationSlug(meta.id)}` }
  }
  return null
}

export function hasAutomationClient(client: string): boolean {
  return AUTOMATION_MATRIX.some((pair) => pair.client === client)
}

export interface AutomationPlatformLink {
  platform: Platform
  /** Display name from the rules file, e.g. "X (Twitter)". */
  displayName: string
  href: string
}

/**
 * The platforms a given client can drive, for the hub grid and the docs page.
 *
 * A card links to the pair's own page where one exists, and otherwise to
 * `/socials/<platform>`, which answers the platform half properly. Before the
 * leaves were cut this always pointed at `/automate/<client>/<platform>`;
 * leaving it that way would have sent all eight cards on every hub through a
 * 301 back to the hub they were on.
 */
export function automationPlatformsForClient(client: string): AutomationPlatformLink[] {
  return AUTOMATION_MATRIX.filter((pair) => pair.client === client).map((pair) => ({
    platform: pair.platform,
    displayName: getPlatformFacts(pair.platform).displayName,
    href: hasAutomationLeafPage(client, pair.platform)
      ? `/automate/${automationSlug(client)}/${pair.platform}`
      : hasSocialsPage(pair.platform)
        ? socialsPath(pair.platform)
        : // A platform with no /socials page: its rules section on /docs/platforms.
          `/docs/platforms#${pair.platform}`,
  }))
}

export interface AutomationClientLink {
  client: McpClientId
  name: string
  href: string
  logo?: string
}

/**
 * The clients that can drive a given platform, for `/socials/<platform>`.
 *
 * Returns [] for a platform with no pair, and the socials template renders
 * nothing rather than an empty heading.
 *
 * Links to the pair's own page where one exists, and otherwise to the client
 * hub, which carries that client's install steps — the half of the answer this
 * button is actually promising.
 */
export function automationClientsForPlatform(platform: string): AutomationClientLink[] {
  return AUTOMATION_MATRIX.filter((pair) => pair.platform === platform).map((pair) => {
    const meta = MCP_CLIENTS.find((c) => c.id === pair.client)
    if (!meta) {
      throw new Error(`automation-pages: unknown MCP client "${pair.client}"`)
    }
    return {
      client: pair.client,
      name: meta.name,
      logo: meta.logo,
      href: hasAutomationLeafPage(pair.client, platform)
        ? `/automate/${automationSlug(pair.client)}/${platform}`
        : `/automate/${automationSlug(pair.client)}`,
    }
  })
}

/* -------------------------------------------------------------------------- */
/* Marks                                                                       */
/* -------------------------------------------------------------------------- */

export interface Mark {
  src: string
  /**
   * True for a mark that is white-on-transparent and would be invisible on the
   * cream ground, so it needs flattening to ink. Everything else keeps its own
   * colour: flattening all of them turned filled marks into black squares.
   */
  invert: boolean
}

/**
 * Platform marks that do not survive `brightness-0`.
 *
 * `platform-data.ts` points Instagram at the full-colour 2022 tile, which
 * flattens to a solid black square. The footer already sidesteps this with the
 * outline SVG; this is the same substitution, in one place, for every page in
 * the cluster that draws a platform mark.
 */
const PLATFORM_MARK_OVERRIDE: Record<string, string> = {
  instagram: '/instagram-logo.svg',
}

/** The mark for a platform, or null when there is no asset for it. */
export function getPlatformMark(platform: string): Mark | null {
  // The four platforms added after platform-data.ts have no config there; the app's own logo map has them.
  const src = PLATFORM_MARK_OVERRIDE[platform] ?? getPlatformConfig(platform)?.logo ?? getPlatformLogo(platform)
  if (!src) return null
  // Threads ships as a white glyph; everything else here is full colour.
  return { src, invert: platform === 'threads' }
}

/** The mark for an MCP client, or null when there is no asset for it. */
export function getClientMark(client: string): Mark | null {
  const meta = MCP_CLIENTS.find((c) => c.id === client)
  if (!meta?.logo) return null
  return { src: meta.logo, invert: meta.invert ?? false }
}

/* -------------------------------------------------------------------------- */
/* Sources: every place you post from                                          */
/* -------------------------------------------------------------------------- */

/*
 * `/automate/<source>` is the hub for each place you post FROM, and
 * `/socials/<platform>` the hub for each place Antwork posts TO. Most sources
 * are MCP clients and get their hub from the matrix above. The rest are not
 * clients at all and have a page of their own under `/automate/`: Zapier (the
 * REST API with a key), and the chat apps that reach Antwork through an agent
 * (Telegram, WhatsApp). `automation-pages.test.ts` holds this list to the route
 * directories, so a new standalone page cannot ship without its entry.
 */

/** The groups, in the order the index pages show them. */
export const SOURCE_KINDS: readonly SourceKind[] = ['chat', 'coding', 'agent', 'automation', 'messaging']

export const SOURCE_KIND_LABELS: Record<SourceKind, Record<AutomationLocale, { title: string; blurb: string }>> = {
  chat: {
    en: { title: 'AI chat apps', blurb: 'Ask in the chat you already use; Antwork connects as a connector or app.' },
    es: { title: 'Apps de chat con IA', blurb: 'Pídelo en el chat que ya usas; Antwork se conecta como conector o app.' },
  },
  coding: {
    en: { title: 'Coding agents and CLIs', blurb: 'Draft and schedule from the editor or terminal, with one command or one click.' },
    es: { title: 'Agentes de código y CLI', blurb: 'Redacta y programa desde el editor o la terminal, con un comando o un clic.' },
  },
  agent: {
    en: { title: 'Agents and bots', blurb: 'Agents that run on their own and post through Antwork when you ask them.' },
    es: { title: 'Agentes y bots', blurb: 'Agentes que funcionan solos y publican a través de Antwork cuando se lo pides.' },
  },
  automation: {
    en: { title: 'Automation tools', blurb: 'Workflows that turn a trigger into a draft. Publishing stays a separate step.' },
    es: { title: 'Herramientas de automatización', blurb: 'Flujos que convierten un disparador en un borrador. Publicar sigue siendo otro paso.' },
  },
  messaging: {
    en: { title: 'Messaging apps', blurb: 'Message your own agent from your phone, and it drafts and posts through Antwork.' },
    es: { title: 'Apps de mensajería', blurb: 'Escribe a tu propio agente desde el móvil, y redacta y publica a través de Antwork.' },
  },
}

/** A source with a page of its own under `/automate/`, outside the MCP matrix. */
export interface StandaloneSource {
  /** The URL segment, and the route directory name under `automate/`. */
  slug: string
  name: string
  logo: string
  kind: SourceKind
  /**
   * Platforms this source cannot post to, though Antwork can. Everything else
   * in the rules file it reaches, so a new platform is listed by default.
   */
  cannotPostTo?: readonly Platform[]
}

export const AUTOMATE_STANDALONE_SOURCES: readonly StandaloneSource[] = [
  // Zapier's own app icon (zapier.com/favicon.ico, 192px frame), 2026-10-26.
  // It reaches every platform through the REST API (integrations/zapier), but
  // a TikTok post only drafts there: its audience and disclosure are the
  // owner's choices, per post, so publish/schedule answers
  // `tiktok_choices_needed` and the post is sent from Antwork.
  { slug: 'zapier', name: 'Zapier', logo: '/zapier-logo.png', kind: 'automation', cannotPostTo: ['tiktok'] },
  // Telegram and WhatsApp drive an agent (OpenClaw, Hermes, Muse) that calls
  // the MCP server, so they reach every platform the MCP clients do.
  { slug: 'telegram', name: 'Telegram', logo: '/telegram-logo.svg', kind: 'messaging' },
  { slug: 'whatsapp', name: 'WhatsApp', logo: '/whatsapp-logo.svg', kind: 'messaging' },
]

/**
 * The standalone sources that can post to `platform`, for the "Also works
 * with" tiles on `/socials/<platform>`, each linking to its own page. A source
 * is never listed on its own platform's page: `/socials/telegram` is about
 * posting to a channel, and its hero already points to `/automate/telegram`.
 */
export function standaloneSourcesForPlatform(platform: string): { client: string; name: string; href: string; logo: string }[] {
  if (!(platform in PLATFORM_TEXT_LIMITS)) return []
  return AUTOMATE_STANDALONE_SOURCES.filter(
    (s) => s.slug !== platform && !(s.cannotPostTo ?? []).includes(platform as Platform)
  ).map((s) => ({ client: s.slug, name: s.name, href: `/automate/${s.slug}`, logo: s.logo }))
}

export interface AutomateSource {
  /** The MCP client id, or the standalone slug. */
  id: string
  name: string
  kind: SourceKind
  href: string
  mark: Mark | null
}

/** Every `/automate` hub, MCP clients first (in MCP_CLIENTS order), then the standalone pages. */
export function automateSources(): AutomateSource[] {
  const clients = automationClients().map((id): AutomateSource => {
    const meta = MCP_CLIENTS.find((c) => c.id === id)!
    return { id, name: meta.name, kind: meta.sourceKind, href: `/automate/${automationSlug(id)}`, mark: getClientMark(id) }
  })
  const standalone = AUTOMATE_STANDALONE_SOURCES.map(
    (s): AutomateSource => ({ id: s.slug, name: s.name, kind: s.kind, href: `/automate/${s.slug}`, mark: { src: s.logo, invert: false } })
  )
  return [...clients, ...standalone]
}

/** `automateSources()` grouped by kind, in `SOURCE_KINDS` order, empty groups dropped. */
export function automateSourcesByKind(): { kind: SourceKind; sources: AutomateSource[] }[] {
  const all = automateSources()
  return SOURCE_KINDS.map((kind) => ({ kind, sources: all.filter((s) => s.kind === kind) })).filter(
    (g) => g.sources.length > 0
  )
}
