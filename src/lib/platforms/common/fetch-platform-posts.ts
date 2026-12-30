import { getAdminDb } from '@/lib/firebase-admin'
import { isDocumentId } from '@/lib/firestore-ids'
import type { PlatformPost, SocialAccount } from '@/types/database'
import { previewUrlFor } from '@/lib/media/preview-url'
import { getFetcher, getRefreshFn } from '@/lib/platforms/common/post-fetchers'
import { ensureValidToken } from '@/lib/platforms/common/token-utils'
import { isPlatformReadError } from '@/lib/platforms/common/platform-read-error'
import { facebookPostRef, findOwnFacebookReel, findPublishedFacebookPost, isFacebookRow } from '@/lib/platforms/facebook/own-post'
import { getPlatformDisplayName } from '@/lib/platform-utils'

/**
 * An account's recent posts, read back from the platform itself (not only the
 * ones Antwork published), with metrics and permalinks.
 *
 * One function for every door: MCP `fetch_platform_posts`
 * (`fetchWorkspacePlatformPosts`, the internal `platform-posts` route),
 * `get_post_context`'s voice samples and
 * `POST /api/v1/accounts/{id}/platform-posts:fetch`.
 *
 * Each call spends the account owner's platform API quota. X also bills
 * Antwork per post a read returns ($0.005 each, deduplicated within a UTC
 * day), so X reads are kept a week in Firestore, the same as Home's
 * (`recent-posts-store.ts`). Its own collection rather than Home's document:
 * Home stores a truncated, filtered selection, and drafting needs the posts as
 * the platform returned them.
 *
 * Only a read that returned posts is kept. An empty one is never cached: it
 * costs nothing to repeat (X bills per post returned), and an X failure on
 * our side (the spend cap) must not be kept a week as "this account has no
 * posts". And a publish
 * through Antwork drops the account's copy (`dropDraftPostsCache`), so a read
 * after it includes the new post.
 */

const DRAFT_POSTS_COLLECTION = 'account_draft_posts'
/** How long a read is kept, per platform. Absent: always read the platform. */
export const PLATFORM_POSTS_CACHE_MS: Readonly<Record<string, number>> = { x: 7 * 24 * 60 * 60 * 1000 }

export interface PlatformPostRow {
  /**
   * The network's own id for the post. get_post(account_id=…) and
   * reply_to_comment(account_id=…) take it back to read and answer its
   * comments (`findOwnPlatformPost`, #3367). Empty before 2026-11-25.
   */
  id: string
  text: string
  /** When it was published; null for a scheduled post, which is not published yet. */
  publishedAt: string | unknown
  /**
   * A post the network holds but has not published yet, with the time it
   * will: YouTube videos scheduled in Studio. Absent on every published post.
   */
  scheduled?: true
  scheduledFor?: string
  engagementMetrics: unknown
  mediaType: unknown
  permalink: unknown
  /** The post's files, where the platform's read gives them: `add_media(url=…)` takes one. */
  mediaUrls?: string[]
  /**
   * A small JPEG of the post (a video's cover or thumbnail, else its first
   * image) on `api.antwork.io`, opening for 24 hours (`media/preview-url.ts`).
   * Instagram, Facebook, Threads, YouTube, TikTok, Pinterest and Bluesky.
   */
  previewUrl?: string
  /** A video's length in seconds: YouTube, TikTok and Mastodon. */
  durationSeconds?: number
}

/**
 * A read post's `previewUrl` and `durationSeconds`. The network's own image
 * URL stays inside: only the signed link goes out. Signed at the read, never
 * kept: a cached X read has no preview to sign.
 */
export function previewFields(
  workspaceId: string,
  post: Pick<PlatformPost, 'previewImageUrl' | 'durationSeconds'>,
): Pick<PlatformPostRow, 'previewUrl' | 'durationSeconds'> {
  const previewUrl = previewUrlFor(workspaceId, post.previewImageUrl)
  return {
    ...(previewUrl ? { previewUrl } : {}),
    ...(post.durationSeconds ? { durationSeconds: post.durationSeconds } : {}),
  }
}

/** Whether a row is a scheduled post rather than a published one. */
export function isScheduledRow(post: unknown): boolean {
  return (post as Partial<PlatformPostRow> | null)?.scheduled === true
}

/** How many of a read's rows are published posts: a scheduled one is listed, not counted. */
export function publishedRowCount(posts: unknown[]): number {
  return posts.filter((post) => !isScheduledRow(post)).length
}

type DraftCache ={ posts?: unknown[]; requested?: number; fetchedAt?: number }

/**
 * The networks whose own-post reads page back past the newest posts (#3366).
 * X is left out on purpose: it bills per post read. Every other network
 * answers its newest posts with no `nextCursor`.
 */
export const PAGED_PLATFORMS: ReadonlySet<string> = new Set(['instagram', 'tiktok'])

/**
 * A page cursor as callers see it: opaque, and bound to one account, so a
 * cursor names the account it continues and cannot be replayed on another.
 * Inside is the network's own cursor (`c`).
 */
export function encodePostsCursor(accountId: string, platform: string, cursor: string): string {
  return Buffer.from(JSON.stringify({ a: accountId, p: platform, c: cursor })).toString('base64url')
}

/** The account, network and network cursor a `nextCursor` holds, or null for anything else. */
export function decodePostsCursor(value: string): { accountId: string; platform: string; cursor: string } | null {
  if (!value || value.length > 2000) return null
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Record<string, unknown>
    const { a, p, c } = parsed ?? {}
    if (typeof a !== 'string' || typeof p !== 'string' || typeof c !== 'string' || !a || !c || !PAGED_PLATFORMS.has(p)) return null
    return { accountId: a, platform: p, cursor: c }
  } catch {
    // error-reporting: log-only — a caller's malformed cursor, refused as invalid_cursor.
    return null
  }
}

export const INVALID_CURSOR_MESSAGE =
  "cursor is not one this account's read returned: pass an account entry's nextCursor unchanged, with that entry's account."

/**
 * A read that died on the account's sign-in: a token refresh the platform
 * refused for good. Every platform's token code throws a sentence asking to
 * reconnect (`X account needs to be reconnected…`, `…Please reconnect your
 * account.`), and X's also marks the account `needs_reconnection`; a refresh
 * that failed for another reason (`Failed to refresh X token: …`) does not
 * say it, and still throws. The same test as discovery's and X comments'.
 * prd 2026-11-26 (#3433): a revoked X sign-in answered "failed on our side,
 * try again later" and filed an `$exception`, when only a reconnect fixes it.
 */
function reconnectRequired(error: unknown, platform: string): FetchPlatformPostsOutcome | null {
  if (!(error instanceof Error) || !/reconnect/i.test(error.message)) return null
  return {
    ok: false,
    reason: 'reconnect_required',
    message: `Not read: ${getPlatformDisplayName(platform)} no longer accepts this account's sign-in. This is not an empty account; reconnect it in Antwork, then read its posts again.`,
  }
}

/**
 * The account's kept read while it is fresh, whatever it holds. A read kept
 * before rows carried the network's id (2026-11-25) is a miss: a post in it
 * could not be addressed for its comments.
 */
async function keptRead(
  accountId: string,
  platform: string
): Promise<{ posts: unknown[]; requested: number; fetchedAt: number } | null> {
  const ttl = PLATFORM_POSTS_CACHE_MS[platform]
  if (!ttl) return null
  try {
    const data = (await getAdminDb().collection(DRAFT_POSTS_COLLECTION).doc(accountId).get()).data() as DraftCache | undefined
    if (!data?.posts?.length || typeof data.fetchedAt !== 'number' || Date.now() - data.fetchedAt > ttl) return null
    if (!data.posts.every((p) => typeof (p as { id?: unknown })?.id === 'string' && (p as { id: string }).id)) return null
    return { posts: data.posts, requested: data.requested ?? 0, fetchedAt: data.fetchedAt }
  } catch {
    // error-reporting: log-only — a cache read; on failure the platform is asked directly.
    return null
  }
}

async function cachedPosts(
  accountId: string,
  platform: string,
  maxPosts: number
): Promise<{ posts: unknown[]; fetchedAt: number } | null> {
  const kept = await keptRead(accountId, platform)
  if (!kept) return null
  const { posts, fetchedAt } = kept
  if (posts.length >= maxPosts) return { posts: posts.slice(0, maxPosts), fetchedAt }
  // Fewer than asked for is still a hit when the account had no more to give.
  return kept.requested >= maxPosts ? { posts, fetchedAt } : null
}

/**
 * Drop an account's kept drafting read, so the next one asks the platform.
 * Called when Antwork publishes to the account: the kept read predates the
 * post. Best-effort.
 */
export async function dropDraftPostsCache(accountId: string, platform: string): Promise<void> {
  if (!PLATFORM_POSTS_CACHE_MS[platform] || !isDocumentId(accountId)) return
  try {
    await getAdminDb().collection(DRAFT_POSTS_COLLECTION).doc(accountId).delete()
  } catch (error) {
    // error-reporting: log-only — a kept read that outlives a publish is stale for at most a week.
    console.warn('[platform-posts] could not drop the drafting cache', { platform, error })
  }
}

export type FetchPlatformPostsOutcome =
  | {
      ok: true
      posts: unknown[]
      cached: boolean
      /** When the kept read was made, ISO, for a cached answer. */
      fetchedAt?: string
      /** Instagram and TikTok: older posts exist, and this cursor reads the next page. */
      nextCursor?: string
    }
  | {
      ok: false
      /** `reconnect_required`: the platform refused the account's sign-in for good (`reconnectRequired`). */
      reason: 'account_not_found' | 'wrong_workspace' | 'inactive' | 'unsupported_platform' | 'invalid_cursor' | 'reconnect_required'
      message: string
    }
  | {
      ok: false
      /** The platform refused or failed the read: not "no posts". */
      reason: 'platform_error'
      status: number
      message: string
    }

/**
 * Up to `maxPosts` of the account's posts, newest first. `platform` is the
 * platform to read (the caller's, as the agent's route always took it).
 * On `PAGED_PLATFORMS` the answer carries `nextCursor` while older posts
 * exist, and `cursor` (a `nextCursor` this account's read returned) starts
 * the read after it.
 *
 * The order of checks is the route's: the account, its workspace, the X
 * cache (a cached read needs no live token), the token, then the platform.
 * A sign-in the platform refused for good answers `reconnect_required`; any
 * other platform or token failure throws, for the caller to report.
 */
export async function fetchPlatformPosts(input: {
  workspaceId: string
  accountId: string
  platform: string
  maxPosts: number
  cursor?: string
  /** Facebook: posts with no caption too, for finding a post rather than reading its text. */
  includeCaptionless?: boolean
}): Promise<FetchPlatformPostsOutcome> {
  const { workspaceId, accountId, platform, maxPosts } = input
  const db = getAdminDb()

  let networkCursor: string | undefined
  if (input.cursor !== undefined) {
    const decoded = decodePostsCursor(input.cursor)
    if (!decoded || decoded.accountId !== accountId || decoded.platform !== platform) {
      return { ok: false, reason: 'invalid_cursor', message: INVALID_CURSOR_MESSAGE }
    }
    networkCursor = decoded.cursor
  }

  if (!isDocumentId(accountId)) return { ok: false, reason: 'account_not_found', message: 'Social account not found' }
  const accountDoc = await db.collection('social_accounts').doc(accountId).get()
  if (!accountDoc.exists) return { ok: false, reason: 'account_not_found', message: 'Social account not found' }
  const account = { id: accountDoc.id, ...accountDoc.data() } as SocialAccount
  if (account.workspaceId !== workspaceId) {
    return { ok: false, reason: 'wrong_workspace', message: 'Account does not belong to workspace' }
  }

  const cached = await cachedPosts(accountId, platform, maxPosts)
  if (cached) return { ok: true, posts: cached.posts, cached: true, fetchedAt: new Date(cached.fetchedAt).toISOString() }

  if (!account.isActive || !account.accessToken) {
    return { ok: false, reason: 'inactive', message: 'Account is inactive or has no token' }
  }

  const refreshFn = await getRefreshFn(platform)
  try {
    await ensureValidToken(account, platform, refreshFn)
  } catch (error) {
    // error-reporting: log-only — an expired token with no refresh token is a
    // reconnect, answered as one; anything else is rethrown for the caller.
    const reconnect = reconnectRequired(error, platform)
    if (reconnect) return reconnect
    throw error
  }

  // Re-read: the refresh may have written a new token.
  const refreshedDoc = await db.collection('social_accounts').doc(accountId).get()
  const refreshedAccount = { id: refreshedDoc.id, ...refreshedDoc.data() } as SocialAccount

  const fetcher = await getFetcher(platform)
  if (!fetcher) return { ok: false, reason: 'unsupported_platform', message: `Unsupported platform: ${platform}` }

  let posts: Awaited<ReturnType<typeof fetcher.fetchHistoricalPosts>>
  let nextCursor: string | undefined
  try {
    if (PAGED_PLATFORMS.has(platform) && fetcher.fetchPostsPage) {
      const page = await fetcher.fetchPostsPage(refreshedAccount, { maxPosts, cursor: networkCursor })
      posts = page.posts
      if (page.nextCursor) nextCursor = encodePostsCursor(accountId, platform, page.nextCursor)
    } else {
      posts = await fetcher.fetchHistoricalPosts(refreshedAccount, { maxPosts, ...(input.includeCaptionless ? { includeCaptionless: true } : {}) })
    }
  } catch (error) {
    // error-reporting: log-only — the platform said no (a lock, a limit, its
    // outage) or refused the account's sign-in; the caller tells the user it
    // could not read, rather than "no posts". Anything else is rethrown for
    // the caller to report.
    if (!isPlatformReadError(error)) {
      const reconnect = reconnectRequired(error, platform)
      if (reconnect) return reconnect
      throw error
    }
    return {
      ok: false,
      reason: 'platform_error',
      status: error.status,
      message: `${platform} did not return the account's posts (HTTP ${error.status}). This is not an empty account; try again later.`,
    }
  }
  const rows: PlatformPostRow[] = posts.map((post) => ({
    // Fetchers leave `id` (an Antwork document id) empty; the network's is what comments are read by.
    id: post.platformPostId || post.id,
    text: post.text,
    ...(post.scheduledFor
      ? { publishedAt: null, scheduled: true as const, scheduledFor: post.scheduledFor.toISOString() }
      : { publishedAt: post.publishedAt?.toISOString?.() ?? post.publishedAt }),
    engagementMetrics: post.engagementMetrics || null,
    mediaType: post.mediaType,
    permalink: post.permalink,
    ...(post.mediaUrls?.length ? { mediaUrls: post.mediaUrls } : {}),
    ...previewFields(workspaceId, post),
  }))

  if (PLATFORM_POSTS_CACHE_MS[platform] && rows.length > 0) {
    await db
      .collection(DRAFT_POSTS_COLLECTION)
      .doc(accountId)
      .set({ workspaceId, platform, posts: rows, requested: maxPosts, fetchedAt: Date.now() })
      .catch(() => {
        // error-reporting: log-only — best-effort cache write; the next read refetches.
      })
  }

  return { ok: true, posts: rows, cached: false, ...(nextCursor ? { nextCursor } : {}) }
}

/** Posts per read `findOwnPlatformPost` makes: fetch_platform_posts' own maximum. */
const OWN_POST_LOOKUP_PAGE = 25
/** Reads it makes at most on `PAGED_PLATFORMS`, following `nextCursor` (#3366). */
const OWN_POST_LOOKUP_PAGES = 4

/**
 * How many of the account's newest posts `findOwnPlatformPost` looks through
 * on `platform`: 100 where reads page back (Instagram, TikTok), 25 elsewhere.
 */
export function ownPostLookupMax(platform: string): number {
  return PAGED_PLATFORMS.has(platform) ? OWN_POST_LOOKUP_PAGE * OWN_POST_LOOKUP_PAGES : OWN_POST_LOOKUP_PAGE
}

export type OwnPlatformPostLookup =
  /** `id`: the network's id, as the comment adapters take it (a permalink resolves to it). */
  | { ok: true; id: string }
  | { ok: false; reason: 'not_own_post' }
  /** The account could not be read: `fetchPlatformPosts`'s refusal, as it gave it. */
  | { ok: false; reason: 'unreadable'; outcome: Extract<FetchPlatformPostsOutcome, { ok: false }> }

/** The query parameters that say which post a link is, on the networks that keep the id there. */
const POST_ID_PARAMS: ReadonlyArray<{ host: RegExp; params: readonly string[] }> = [
  { host: /^https?:\/\/(?:[^/?#]+\.)?youtube\.com(?=[/?#]|$)/i, params: ['v'] },
  { host: /^https?:\/\/(?:[^/?#]+\.)?facebook\.com(?=[/?#]|$)/i, params: ['v', 'story_fbid', 'fbid'] },
]

/** The post id in a link's query, as written: ids are case-sensitive. Empty when the link keeps none there. */
function queryPostId(link: string): string {
  const params = POST_ID_PARAMS.find(({ host }) => host.test(link))?.params ?? []
  const query = new URLSearchParams(/\?([^#]*)/.exec(link)?.[1] ?? '')
  return params.map((name) => query.get(name) ?? '').join('&')
}

/**
 * Whether two links are the same post: one written by the network, one perhaps
 * pasted by a person. A trailing slash and the query (tracking) are ignored,
 * except the parameters that hold the post's id (`POST_ID_PARAMS`).
 */
function samePermalink(a: unknown, b: string): boolean {
  if (typeof a !== 'string' || !a || !/^https?:\/\//i.test(b)) return false
  const norm = (u: string) => u.trim().replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase()
  return norm(a) === norm(b) && queryPostId(a.trim()) === queryPostId(b.trim())
}

/**
 * Whether `idOrPermalink` is one of the account's own posts on its network,
 * the posts fetch_platform_posts lists: the check before Antwork reads or
 * answers the comments on a post it did not publish (#3367). A fetcher reads
 * only the account's own posts, so a post found here is the account's; any
 * other post, another person's included, is `not_own_post`.
 *
 * The kept read is looked at first, whatever it holds (X bills each post read,
 * and the AI has usually just listed them); otherwise the newest
 * `ownPostLookupMax(platform)` are read, a page of 25 at a time where reads
 * page back. A post older than those is not found.
 *
 * Facebook: a post is also known by its bare id, and a Reel by its video id,
 * which the feed does not carry (`facebook/own-post.ts`). What Antwork
 * published from the account is looked at first, at any age, and the Page's
 * own Reels last.
 */
export async function findOwnPlatformPost(input: {
  workspaceId: string
  accountId: string
  platform: string
  idOrPermalink: string
}): Promise<OwnPlatformPostLookup> {
  const { workspaceId, accountId, platform, idOrPermalink } = input
  const wanted = idOrPermalink.trim()
  const facebookRef = platform === 'facebook' ? facebookPostRef(wanted) : null
  const match = (posts: unknown[]): string | null => {
    for (const post of posts) {
      const row = post as Partial<PlatformPostRow> | null
      const id = typeof row?.id === 'string' ? row.id : ''
      if (!id) continue
      if (facebookRef ? isFacebookRow(facebookRef, { id, permalink: row?.permalink }) : id === wanted || samePermalink(row?.permalink, wanted)) return id
    }
    return null
  }

  if (facebookRef) {
    const account = await ownAccount(workspaceId, accountId)
    const published = account ? await findPublishedFacebookPost(account, facebookRef) : null
    if (published) return { ok: true, id: published }
  }

  const kept = await keptRead(accountId, platform)
  const fromKept = kept ? match(kept.posts) : null
  if (fromKept) return { ok: true, id: fromKept }

  let cursor: string | undefined
  for (let page = 0; page < OWN_POST_LOOKUP_PAGES; page++) {
    const outcome = await fetchPlatformPosts({ workspaceId, accountId, platform, maxPosts: OWN_POST_LOOKUP_PAGE, includeCaptionless: true, ...(cursor ? { cursor } : {}) })
    if (!outcome.ok) return { ok: false, reason: 'unreadable', outcome }
    const found = match(outcome.posts)
    if (found) return { ok: true, id: found }
    if (!outcome.nextCursor) break
    cursor = outcome.nextCursor
  }

  if (facebookRef) {
    try {
      const account = await ownAccount(workspaceId, accountId)
      const reel = account ? await findOwnFacebookReel(account, facebookRef) : null
      if (reel) return { ok: true, id: reel }
    } catch (error) {
      // error-reporting: log-only — Facebook did not answer: "could not check",
      // never "not yours". Anything else is rethrown for the caller to report.
      if (!isPlatformReadError(error)) throw error
      return {
        ok: false,
        reason: 'unreadable',
        outcome: { ok: false, reason: 'platform_error', status: error.status, message: error.message },
      }
    }
  }
  return { ok: false, reason: 'not_own_post' }
}

/** The account's document, when it is the workspace's. */
async function ownAccount(workspaceId: string, accountId: string): Promise<SocialAccount | null> {
  if (!isDocumentId(accountId)) return null
  const doc = await getAdminDb().collection('social_accounts').doc(accountId).get()
  const account = doc.exists ? ({ id: doc.id, ...doc.data() } as SocialAccount) : null
  return account?.workspaceId === workspaceId ? account : null
}

/**
 * Why an account cannot be read back at all, or null. LinkedIn closed
 * `r_member_social`, so a personal profile cannot list its own posts; only
 * organization pages can. Ported from the agent (its copy is gone),
 * same sentence.
 */
export function fetchUnsupportedReason(account: Record<string, unknown>): string | null {
  if (account.platform === 'linkedin' && account.accountType !== 'organization') {
    return (
      "LinkedIn doesn't expose an API for personal accounts to read " +
      'their own posts (the r_member_social scope is closed). Only ' +
      'LinkedIn Organization pages can be fetched this way.'
    )
  }
  return null
}
