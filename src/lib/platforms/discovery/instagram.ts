import type { SocialAccount } from '@/types/database'
import { FACEBOOK_GRAPH_HOST, INSTAGRAM_UNIFIED_GRAPH_VERSION, usesInstagramGraph } from '@/lib/platforms/instagram/graph-host'
import { isInstagramTokenExpired, refreshInstagramToken } from '@/lib/platforms/instagram/token'
import { normalizeInstagramUsername } from '@/lib/platforms/instagram/user-tags'
import { DiscoveryPlatformError, kindForStatus, type DiscoveredFormat, type DiscoveryErrorKind, type DiscoveryFetchInput, type RawDiscoveredPost } from './types'

/**
 * Instagram, a creator only: Business Discovery on graph.facebook.com
 * (`instagram_basic` + `instagram_manage_insights`, asked at connect), read
 * through the connected account's own IG user id:
 *
 *   GET /{ig-user-id}?fields=business_discovery.username(<handle>){username,name,followers_count,
 *     media.limit(<n>)[.after(<cursor>)]{id,caption,like_count,comments_count,media_type,media_product_type,permalink,timestamp}}
 *
 * It answers for public Business and Creator accounts only (a personal or
 * age-gated account reads as not found), and exists only on
 * graph.facebook.com: an Instagram Login account (graph.instagram.com) gets
 * "nonexisting field (business_discovery)", so the engine never hands one
 * here. There is no hashtag search without Instagram Public Content Access,
 * a separate Meta permission this integration does not use: `source:
 * "search"` never reaches this file.
 * https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery
 */

/** Media per request: Business Discovery refuses large nested pages ("reduce the amount of data"). */
const PAGE = 25
/** Pages walked back through, so a creator who posts often still has a baseline. */
const MAX_PAGES = 4

interface Media {
  id: string
  caption?: string
  like_count?: number
  comments_count?: number
  media_type?: string
  media_product_type?: string
  permalink?: string
  timestamp?: string
}

interface Discovered {
  username?: string
  name?: string
  followers_count?: number
  media?: { data?: Media[]; paging?: { cursors?: { after?: string } } }
}

interface GraphError {
  code?: number
  error_subcode?: number
  message?: string
}

/** Meta's throttles: app (4), user (17), page (32), call-type (613) and the Instagram account's own (80002). */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80002])

/**
 * Sort a Graph refusal. An unknown handle, a personal account and an
 * age-gated one all come back as code 110 "Invalid user id", subcode 2207013
 * ("Cannot find User").
 */
export function instagramDiscoveryErrorKind(status: number, error: GraphError | undefined): DiscoveryErrorKind {
  const code = error?.code
  if (code === 190) return 'auth'
  if (code !== undefined && RATE_LIMIT_CODES.has(code)) return 'rate_limited'
  if (code === 110 || error?.error_subcode === 2207013 || /invalid user id|cannot be found/i.test(error?.message ?? '')) return 'not_found'
  return kindForStatus(status)
}

export function formatOf(media: Pick<Media, 'media_type' | 'media_product_type'>): DiscoveredFormat {
  if (media.media_product_type === 'REELS' || media.media_type === 'VIDEO' || media.media_type === 'REELS') return 'video'
  if (media.media_type === 'CAROUSEL_ALBUM') return 'carousel'
  return 'image'
}

async function tokenFor(account: SocialAccount): Promise<string> {
  let token = account.accessToken ?? ''
  if (token && isInstagramTokenExpired(account)) token = await refreshInstagramToken(account)
  if (!token) throw new DiscoveryPlatformError('instagram', 'auth', 401, 'no access token')
  return token
}

async function readPage(account: SocialAccount, token: string, username: string, limit: number, after?: string): Promise<Discovered> {
  const media = `media.limit(${limit})${after ? `.after(${after})` : ''}`
  const fields =
    `business_discovery.username(${username})` +
    `{username,name,followers_count,${media}{id,caption,like_count,comments_count,media_type,media_product_type,permalink,timestamp}}`
  const url = `${FACEBOOK_GRAPH_HOST}/${INSTAGRAM_UNIFIED_GRAPH_VERSION}/${account.accountId}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(token)}`
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  const body = await res
    .text()
    // error-reporting: log-only — an unreadable body still answers with the status below.
    .catch(() => '')
  if (!res.ok) {
    let error: GraphError | undefined
    try {
      error = (JSON.parse(body) as { error?: GraphError }).error
    } catch {
      // error-reporting: log-only — a non-JSON error body is sorted by its status.
      error = undefined
    }
    throw new DiscoveryPlatformError('instagram', instagramDiscoveryErrorKind(res.status, error), res.status, body.slice(0, 300))
  }
  const found = (JSON.parse(body) as { business_discovery?: Discovered }).business_discovery
  if (!found?.username) throw new DiscoveryPlatformError('instagram', 'not_found', 404, `no Business or Creator account @${username}`)
  return found
}

export async function discoverInstagram(account: SocialAccount, input: DiscoveryFetchInput): Promise<RawDiscoveredPost[]> {
  if (input.source !== 'account') throw new DiscoveryPlatformError('instagram', 'rejected', 400, 'Instagram is read by creator only')
  if (usesInstagramGraph(account) || !account.accountId) {
    throw new DiscoveryPlatformError('instagram', 'auth', 409, 'Business Discovery needs a Facebook or Unified Login account')
  }
  const username = normalizeInstagramUsername(input.handle ?? '')
  if (!username) throw new DiscoveryPlatformError('instagram', 'not_found', 400, `not an Instagram username: ${input.handle ?? ''}`)

  const token = await tokenFor(account)
  const posts: RawDiscoveredPost[] = []
  let after: string | undefined
  for (let page = 0; page < MAX_PAGES && posts.length < input.pool; page++) {
    const found = await readPage(account, token, username, Math.min(PAGE, input.pool - posts.length), after)
    const author = {
      handle: `@${found.username}`,
      name: found.name || undefined,
      followers: typeof found.followers_count === 'number' ? found.followers_count : null,
    }
    const items = found.media?.data ?? []
    let reachedSince = false
    for (const media of items) {
      // Newest first: past `since`, the rest of the history is older still.
      if (media.timestamp && new Date(media.timestamp) < input.since) {
        reachedSince = true
        break
      }
      posts.push({
        id: media.id,
        text: media.caption ?? '',
        url: media.permalink ?? null,
        author,
        publishedAt: media.timestamp ?? null,
        format: formatOf(media),
        // A creator can hide like counts: `like_count` is then absent, and a
        // missing count is not zero.
        metrics: {
          ...(typeof media.like_count === 'number' ? { likes: media.like_count } : {}),
          ...(typeof media.comments_count === 'number' ? { comments: media.comments_count } : {}),
        },
      })
      if (posts.length >= input.pool) break
    }
    after = found.media?.paging?.cursors?.after
    if (reachedSince || !after || !items.length) break
  }
  return posts
}
