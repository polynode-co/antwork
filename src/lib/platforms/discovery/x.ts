import type { SocialAccount } from '@/types/database'
import { isXSpendCap } from '@/lib/platforms/common/error-parser'
import { isXTokenExpired, refreshXToken } from '@/lib/platforms/x/token'
import { X_SEARCH_WINDOW_MS } from '@/lib/platforms/x/comments'
import { DiscoveryPlatformError, kindForStatus, type DiscoveredFormat, type DiscoveryFetchInput, type RawDiscoveredPost } from './types'

/**
 * X: recent search (`GET /2/tweets/search/recent`, the last 7 days) for a
 * query, the user timeline (`/2/users/by/username/:username`, then
 * `/2/users/:id/tweets`) for a handle. The connected account's own token,
 * with the scopes it already has (`tweet.read`, `users.read`).
 *
 * X bills every post a read returns ($0.005, `project_x_api_read_costs`), the
 * same call shape as `x/comments.ts`: one page, never `next_token`, and the
 * engine caps the page and caches it (`discovery/index.ts`).
 */

const API = 'https://api.x.com/2'
/** Recent search refuses `max_results` under 10; the user timeline under 5. */
const MIN_SEARCH_RESULTS = 10
const MIN_TIMELINE_RESULTS = 5
/** X's query length limit is 512; leave room for the operators added here. */
const MAX_QUERY = 450

const TWEET_FIELDS = 'created_at,public_metrics,attachments,entities,author_id,note_tweet'

interface XTweet {
  id: string
  text?: string
  note_tweet?: { text?: string }
  author_id?: string
  created_at?: string
  attachments?: { media_keys?: string[] }
  entities?: { urls?: Array<{ expanded_url?: string; media_key?: string }> }
  public_metrics?: {
    like_count?: number
    reply_count?: number
    retweet_count?: number
    quote_count?: number
    bookmark_count?: number
    impression_count?: number
  }
}

interface XUser {
  id: string
  name?: string
  username?: string
  public_metrics?: { followers_count?: number }
}

interface XMedia {
  media_key: string
  type?: string
}

interface TweetsResponse {
  data?: XTweet[]
  includes?: { users?: XUser[]; media?: XMedia[] }
}

async function tokenFor(account: SocialAccount, force = false): Promise<string> {
  if (!force && account.accessToken && !isXTokenExpired(account)) return account.accessToken
  return refreshXToken(account)
}

/** One X GET with the account's token; a 401 refreshes it and tries once more. */
async function xGet<T>(account: SocialAccount, path: string): Promise<T> {
  let token = await tokenFor(account)
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    })
    if (res.ok) return (await res.json()) as T
    const body = await res
      .text()
      // error-reporting: log-only — an unreadable error body still answers with the status below.
      .catch(() => '')
    if (res.status === 401 && attempt === 0 && account.refreshToken) {
      token = await tokenFor(account, true)
      continue
    }
    const kind = res.status === 402 || isXSpendCap(body) ? 'unavailable' : kindForStatus(res.status)
    throw new DiscoveryPlatformError('x', kind, res.status, body.slice(0, 300))
  }
}

function formatOf(tweet: XTweet, media: Map<string, XMedia>): DiscoveredFormat {
  const types = (tweet.attachments?.media_keys ?? []).map((k) => media.get(k)?.type)
  if (types.some((t) => t === 'video' || t === 'animated_gif')) return 'video'
  const photos = types.filter((t) => t === 'photo').length
  if (photos > 1) return 'carousel'
  if (photos === 1) return 'image'
  const external = (tweet.entities?.urls ?? []).some(
    (u) => !u.media_key && u.expanded_url && !/^https?:\/\/(www\.)?(x|twitter)\.com\//i.test(u.expanded_url),
  )
  return external ? 'link' : 'text'
}

function toPost(tweet: XTweet, user: XUser | undefined, media: Map<string, XMedia>): RawDiscoveredPost {
  const m = tweet.public_metrics ?? {}
  const username = user?.username ?? ''
  return {
    id: tweet.id,
    text: tweet.note_tweet?.text || tweet.text || '',
    url: `https://x.com/${username || 'i/web'}/status/${tweet.id}`,
    author: { handle: username ? `@${username}` : '', name: user?.name, followers: user?.public_metrics?.followers_count ?? null },
    publishedAt: tweet.created_at ?? null,
    format: formatOf(tweet, media),
    metrics: {
      likes: m.like_count ?? 0,
      comments: m.reply_count ?? 0,
      shares: m.retweet_count ?? 0,
      quotes: m.quote_count ?? 0,
      bookmarks: m.bookmark_count ?? 0,
      ...(typeof m.impression_count === 'number' ? { views: m.impression_count } : {}),
    },
  }
}

function postsOf(res: TweetsResponse, fixedUser?: XUser): RawDiscoveredPost[] {
  const users = new Map((res.includes?.users ?? []).map((u) => [u.id, u]))
  const media = new Map((res.includes?.media ?? []).map((m) => [m.media_key, m]))
  return (res.data ?? [])
    .map((t) => toPost(t, fixedUser ?? (t.author_id ? users.get(t.author_id) : undefined), media))
    .filter((p) => p.text.trim())
}

export async function discoverX(account: SocialAccount, input: DiscoveryFetchInput): Promise<RawDiscoveredPost[]> {
  // Recent search reaches back 7 days; a minute's margin so X never sees a start before its window.
  const earliest = Date.now() - X_SEARCH_WINDOW_MS + 60_000

  if (input.source === 'search') {
    const query = `(${(input.query ?? '').slice(0, MAX_QUERY)}) -is:retweet -is:reply`
    const params = new URLSearchParams({
      query,
      max_results: String(Math.max(MIN_SEARCH_RESULTS, input.pool)),
      sort_order: 'relevancy',
      start_time: new Date(Math.max(input.since.getTime(), earliest)).toISOString(),
      'tweet.fields': TWEET_FIELDS,
      expansions: 'author_id,attachments.media_keys',
      'user.fields': 'username,name,public_metrics',
      'media.fields': 'type',
    })
    return postsOf(await xGet<TweetsResponse>(account, `/tweets/search/recent?${params}`))
  }

  const handle = (input.handle ?? '').replace(/^@/, '')
  const lookup = await xGet<{ data?: XUser }>(
    account,
    `/users/by/username/${encodeURIComponent(handle)}?user.fields=public_metrics,name,username`,
  )
  // X answers an unknown username 200 with `errors` and no `data`.
  if (!lookup.data?.id) throw new DiscoveryPlatformError('x', 'not_found', 404, `no X user @${handle}`)
  const params = new URLSearchParams({
    max_results: String(Math.max(MIN_TIMELINE_RESULTS, input.pool)),
    exclude: 'retweets,replies',
    start_time: input.since.toISOString(),
    'tweet.fields': TWEET_FIELDS,
    expansions: 'attachments.media_keys',
    'media.fields': 'type',
  })
  return postsOf(await xGet<TweetsResponse>(account, `/users/${lookup.data.id}/tweets?${params}`), lookup.data)
}
