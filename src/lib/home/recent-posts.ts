/**
 * Home's "Your recent posts": what a connected account already published,
 * ranked, each with a way to draft another like it.
 *
 * A new user's Home is empty until they post through Antwork, even when the
 * account they just connected has years of content. Between connecting an
 * account and making a first post, their own posts and numbers are the thing
 * worth showing. So the import is not a reporting feature: it is a short list
 * whose every row ends in a draft.
 *
 * Pure and client-safe. The fetch and the cache live in
 * `lib/platforms/recent-posts-store.ts`.
 */

/** How far back "recent" reaches. */
export const RECENT_POSTS_WINDOW_DAYS = 90
/** Kept even when they are older than the window, so a lapsed account still has a voice to show. */
export const RECENT_POSTS_MIN = 15
/** Per account. Also what is asked of the platform: one page on most of them. */
export const RECENT_POSTS_MAX = 50
/** How many Home shows. */
export const RECENT_POSTS_SHOWN = 3
/** Characters of each post kept. Enough for an excerpt and a prompt. */
export const RECENT_POST_TEXT_CHARS = 600

const DAY_MS = 24 * 60 * 60 * 1000

/** One imported post as stored and as the API returns it. */
export interface RecentPost {
  platformPostId: string
  text: string
  /** ISO 8601. */
  publishedAt: string
  mediaType?: string
  permalink?: string
  likes?: number
  comments?: number
  shares?: number
  views?: number
}

/** A ranked post with the account it came from, as Home renders it. */
export interface RankedRecentPost extends RecentPost {
  accountId: string
  platform: string
  accountName: string
}

/**
 * The posts worth keeping from a platform fetch: the last 90 days, but never
 * fewer than the 15 most recent and never more than 50. Newest first.
 */
export function selectRecentPosts<T extends { publishedAt: string }>(posts: T[], now: number): T[] {
  const dated = posts
    .filter(p => Number.isFinite(Date.parse(p.publishedAt)))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  const cutoff = now - RECENT_POSTS_WINDOW_DAYS * DAY_MS
  const inWindow = dated.filter(p => Date.parse(p.publishedAt) >= cutoff)
  const keep = Math.max(inWindow.length, Math.min(RECENT_POSTS_MIN, dated.length))
  return dated.slice(0, Math.min(keep, RECENT_POSTS_MAX))
}

/**
 * One number to rank by. Interactions weigh by effort (a share costs more than
 * a like); views count for little, but they are all YouTube and some Threads
 * posts report, so they still order those.
 */
export function engagementScore(p: Pick<RecentPost, 'likes' | 'comments' | 'shares' | 'views'>): number {
  return (p.likes ?? 0) + 2 * (p.comments ?? 0) + 3 * (p.shares ?? 0) + (p.views ?? 0) / 100
}

/** Best first; equal scores go to the newer post. */
export function rankRecentPosts<T extends RecentPost>(posts: T[], limit = RECENT_POSTS_SHOWN): T[] {
  return [...posts]
    .sort((a, b) => engagementScore(b) - engagementScore(a) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, limit)
}

export type DraftTarget = 'claude' | 'chatgpt' | 'compose'

/**
 * Where "Draft one like this" opens. Claude and ChatGPT both take a prompt in
 * the URL (`?q=`, as the changelog email uses); the other clients are desktop
 * apps or terminals with no such entry point, so they get Compose. The most
 * recently active client wins when there are several.
 */
export function pickDraftTarget(
  clients: ReadonlyArray<{ clientName: string; lastActiveAt: string | null; createdAt?: string | null }> | null | undefined
): DraftTarget {
  if (!clients?.length) return 'compose'
  const seen = (c: { lastActiveAt: string | null; createdAt?: string | null }) =>
    Date.parse(c.lastActiveAt ?? c.createdAt ?? '') || 0
  for (const c of [...clients].sort((a, b) => seen(b) - seen(a))) {
    const name = c.clientName.toLowerCase()
    if (name.includes('chatgpt') || name.includes('openai')) return 'chatgpt'
    // "Claude Code" runs in a terminal; only claude.ai and the desktop app read ?q=.
    if (name.includes('claude') && !name.includes('code')) return 'claude'
  }
  return 'compose'
}

/** The URL a prompt opens in. `null` for Compose, which the caller links itself. */
export function draftPromptUrl(target: DraftTarget, prompt: string): string | null {
  const q = encodeURIComponent(prompt)
  if (target === 'claude') return `https://claude.ai/new?q=${q}`
  if (target === 'chatgpt') return `https://chatgpt.com/?q=${q}`
  return null
}

/** A one-line excerpt for the prompt: whitespace collapsed, cut on a code point. */
export function promptExcerpt(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length <= max ? flat : `${chars.slice(0, max - 1).join('').trimEnd()}…`
}
