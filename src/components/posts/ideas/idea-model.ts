import type { PublicIdea } from '@/lib/ideas/ideas'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { detectMediaTypeFromPath, isMediaRequired } from '@/lib/platforms/common/media-specs'
import { getPlatformDisplayName, getPostOverallStatus } from '../shared/table-utils'

/**
 * The Ideas tab's and the idea page's reading of an idea (Pencil yCUzr, cGSeU,
 * K6Agla, ZWTHe): who saved it, when, what is attached, and what became of it.
 * Pure, so the list, the page and their tests agree.
 */

const DAY = 86_400_000

/** The AI clients an MCP-saved idea names in `source` (`_IDEA_SOURCE` in server.py), with their real marks. */
const SOURCE_LOGOS: Record<string, string> = {
  ChatGPT: '/mcp-clients/chatgpt-logo.png',
  Claude: '/mcp-clients/claude-logo.svg',
  'Claude Code': '/mcp-clients/claude-code-logo.svg',
  Cursor: '/mcp-clients/cursor-logo.svg',
  Grok: '/mcp-clients/grok-logo.png',
  Codex: '/mcp-clients/codex-logo.png',
  Perplexity: '/mcp-clients/perplexity-logo.png',
  Mistral: '/mcp-clients/mistral-logo.png',
  Make: '/mcp-clients/make-logo.png',
  n8n: '/mcp-clients/n8n-logo.png',
}

export type SavedBy =
  | { kind: 'you' }
  | { kind: 'teammate' }
  | { kind: 'ai'; name: string | null; logo: string | null }

/** "Saved by": the AI client for an idea saved over MCP, else you or a teammate. */
export function savedBy(idea: Pick<PublicIdea, 'surface' | 'source' | 'createdBy'>, uid: string | null | undefined): SavedBy {
  if (idea.surface === 'mcp') {
    const name = idea.source ?? null
    return { kind: 'ai', name, logo: name ? (SOURCE_LOGOS[name] ?? null) : null }
  }
  return uid && idea.createdBy && idea.createdBy !== uid ? { kind: 'teammate' } : { kind: 'you' }
}

/** A stable key for the "Saved by" filter. */
export function savedByKey(s: SavedBy): string {
  return s.kind === 'ai' ? `ai:${s.name ?? ''}` : s.kind
}

export type Added =
  | { kind: 'minutes'; count: number }
  | { kind: 'today' }
  | { kind: 'yesterday' }
  | { kind: 'date'; text: string }

/** The Added column: "12 min ago", "Yesterday", "Fri 6", "Oct 20". */
export function addedLabel(iso: string | null, now: Date, locale: string): Added {
  const at = iso ? new Date(iso) : null
  if (!at || Number.isNaN(at.getTime())) return { kind: 'date', text: '' }
  const ms = now.getTime() - at.getTime()
  if (ms >= 0 && ms < 3_600_000) return { kind: 'minutes', count: Math.max(1, Math.floor(ms / 60_000)) }
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (at.getTime() >= startOfToday) return { kind: 'today' }
  if (at.getTime() >= startOfToday - DAY) return { kind: 'yesterday' }
  if (at.getTime() >= startOfToday - 13 * DAY) {
    const weekday = at.toLocaleDateString(locale, { weekday: 'short' }).replace(/\.$/, '')
    return { kind: 'date', text: `${weekday} ${at.getDate()}` }
  }
  const opts: Intl.DateTimeFormatOptions =
    at.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }
  return { kind: 'date', text: at.toLocaleDateString(locale, opts).replace(/\./g, '') }
}

/** Whole days since `iso`, never negative. */
export function daysSince(iso: string | null, now: Date): number {
  const at = iso ? Date.parse(iso) : NaN
  if (Number.isNaN(at)) return 0
  return Math.max(0, Math.floor((now.getTime() - at) / DAY))
}

/** "Sun 8 Nov", optionally with the time: the idea page's dates. */
export function longDate(iso: string | null, locale: string, withTime = false): string {
  const at = iso ? new Date(iso) : null
  if (!at || Number.isNaN(at.getTime())) return ''
  const date = at.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/,/g, '')
  if (!withTime) return date
  return `${date}, ${at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })}`
}

/** The open ideas and the ones turned into posts this calendar month. */
export function splitIdeas(ideas: PublicIdea[], now: Date) {
  const open = ideas.filter((i) => !i.convertedAt)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const draftedThisMonth = ideas
    .filter((i) => i.convertedAt && Date.parse(i.convertedAt) >= monthStart)
    .sort((a, b) => (b.convertedAt ?? '').localeCompare(a.convertedAt ?? ''))
  return { open, draftedThisMonth }
}

export type DraftState = 'scheduled' | 'published' | 'draft' | 'failed' | 'pending' | 'inTikTok'

export function draftState(post: ScheduledPost): DraftState {
  switch (getPostOverallStatus(post)) {
    case 'scheduled':
      return 'scheduled'
    case 'success':
      return 'published'
    case 'failed':
      return 'failed'
    case 'pending_approval':
      return 'pending'
    case 'waiting_in_app':
      return 'inTikTok'
    default:
      return 'draft'
  }
}

/** The posts an idea became that still exist, in the order they were made. */
export function draftsOf(idea: Pick<PublicIdea, 'convertedPostIds'>, posts: ScheduledPost[]): ScheduledPost[] {
  const byId = new Map(posts.map((p) => [p.id, p]))
  return idea.convertedPostIds.map((id) => byId.get(id)).filter((p): p is ScheduledPost => Boolean(p))
}

/** "Where it went": scheduled, waiting for you (drafts, failures, approvals) and published. */
export function draftSummary(drafts: ScheduledPost[]) {
  let scheduled = 0
  let published = 0
  for (const p of drafts) {
    const s = draftState(p)
    if (s === 'scheduled') scheduled++
    else if (s === 'published') published++
  }
  return { total: drafts.length, scheduled, published, waiting: drafts.length - scheduled - published }
}

/** A media URL's file name, for the caption under its thumbnail. */
export function fileName(url: string): string {
  try {
    const path = new URL(url).pathname
    const last = decodeURIComponent(path.split('/').filter(Boolean).pop() ?? '')
    // Firebase Storage paths arrive encoded as one segment: "users/u/x/name.jpg".
    return last.split('/').pop() || url
  } catch {
    // error-reporting: log-only — a URL that will not parse is shown as it is.
    return url
  }
}

export function isVideoUrl(url: string): boolean {
  try {
    return detectMediaTypeFromPath(decodeURIComponent(new URL(url).pathname)) === 'video'
  } catch {
    // error-reporting: log-only — a URL that will not parse is treated as an image.
    return false
  }
}

/** An account as the picker names it: "@handle" where the network has handles, else its name. */
const HANDLE_PLATFORMS = new Set(['x', 'instagram', 'threads', 'tiktok', 'bluesky', 'mastodon', 'youtube'])
export function accountLabel(a: Pick<SocialAccount, 'accountHandle' | 'accountName' | 'platform'>): string {
  const handle = (a.accountHandle ?? '').replace(/^@/, '')
  if (handle && HANDLE_PLATFORMS.has(a.platform)) return `@${handle}`
  return a.accountName || handle || getPlatformDisplayName(a.platform)
}

/** Whether the account's network refuses a post with no media (Instagram, TikTok, YouTube, Pinterest). */
export function needsMedia(platform: string): boolean {
  return isMediaRequired(platform)
}

/** The networks a prompt names: "Instagram and Facebook" (`and` is the locale's word). */
export function networksList(platforms: string[], and: string): string {
  const names = Array.from(new Set(platforms.map(getPlatformDisplayName)))
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`
}
