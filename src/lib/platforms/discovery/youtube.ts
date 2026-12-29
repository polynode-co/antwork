import type { SocialAccount } from '@/types/database'
import { isYouTubeTokenExpired, refreshYouTubeToken } from '@/lib/platforms/youtube/token'
import { DiscoveryPlatformError, kindForStatus, type DiscoveryFetchInput, type RawDiscoveredPost } from './types'

/**
 * YouTube Data API v3 on the connected channel's token (`youtube.readonly`,
 * asked at connect):
 * - a query is `search.list` (`type=video`, `order=relevance`,
 *   `publishedAfter`), 100 quota units, the one expensive call. Relevance,
 *   not viewCount: viewCount pulled any popular video that merely mentions a
 *   word ("social media" in a fashion channel's title) and the outlier
 *   ranking already sorts by performance;
 * - a handle is `channels.list` with `forHandle`, then its uploads playlist
 *   (`playlistItems.list`), 1 unit each.
 * Either way the videos' counters come from `videos.list` and the channels'
 * subscribers from `channels.list` (1 unit each). Watch time and follows are
 * private to a channel, so a stranger's video is ranked by views.
 */

const API = 'https://www.googleapis.com/youtube/v3'
/** `maxResults` on search, playlistItems, and ids per videos/channels call. */
const MAX_PAGE = 50

interface VideoItem {
  id: string
  snippet?: { title?: string; description?: string; publishedAt?: string; channelId?: string; channelTitle?: string }
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string }
}

interface ChannelItem {
  id: string
  snippet?: { title?: string; customUrl?: string }
  statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean }
  contentDetails?: { relatedPlaylists?: { uploads?: string } }
}

export async function ytGet<T>(account: SocialAccount, path: string, params: Record<string, string>): Promise<T> {
  let token = account.accessToken ?? ''
  if (!token || isYouTubeTokenExpired(account)) token = await refreshYouTubeToken(account)
  const url = `${API}/${path}?${new URLSearchParams(params)}`
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
    if (res.ok) return (await res.json()) as T
    const body = await res
      .text()
      // error-reporting: log-only — an unreadable error body still answers with the status below.
      .catch(() => '')
    if (res.status === 401 && attempt === 0) {
      token = await refreshYouTubeToken(account)
      continue
    }
    // An exhausted daily quota is a 403 `quotaExceeded`: it clears tomorrow, like a rate limit.
    const kind = res.status === 403 && /quotaExceeded|rateLimitExceeded/.test(body) ? 'rate_limited' : kindForStatus(res.status)
    throw new DiscoveryPlatformError('youtube', kind, res.status, body.slice(0, 300))
  }
}

const count = (v: string | undefined) => (v === undefined ? undefined : Number.parseInt(v, 10) || 0)

async function videosWithChannels(account: SocialAccount, ids: string[]): Promise<RawDiscoveredPost[]> {
  if (!ids.length) return []
  const videos = await ytGet<{ items?: VideoItem[] }>(account, 'videos', { part: 'snippet,statistics', id: ids.slice(0, MAX_PAGE).join(',') })
  const items = videos.items ?? []
  const channelIds = [...new Set(items.map((v) => v.snippet?.channelId).filter((c): c is string => !!c))]
  const channels = channelIds.length
    ? await ytGet<{ items?: ChannelItem[] }>(account, 'channels', { part: 'snippet,statistics', id: channelIds.slice(0, MAX_PAGE).join(',') })
    : { items: [] }
  const byId = new Map((channels.items ?? []).map((c) => [c.id, c]))

  return items.map((video) => {
    const channel = byId.get(video.snippet?.channelId ?? '')
    const subs = channel?.statistics?.hiddenSubscriberCount ? undefined : count(channel?.statistics?.subscriberCount)
    const title = video.snippet?.title ?? ''
    const description = video.snippet?.description ?? ''
    const s = video.statistics ?? {}
    return {
      id: video.id,
      text: `${title}\n\n${description}`.trim(),
      url: `https://www.youtube.com/watch?v=${video.id}`,
      author: {
        handle: channel?.snippet?.customUrl ?? '',
        name: channel?.snippet?.title ?? video.snippet?.channelTitle,
        followers: subs ?? null,
      },
      publishedAt: video.snippet?.publishedAt ?? null,
      format: 'video' as const,
      metrics: {
        views: count(s.viewCount) ?? 0,
        likes: count(s.likeCount) ?? 0,
        comments: count(s.commentCount) ?? 0,
      },
    }
  })
}

export async function discoverYouTube(account: SocialAccount, input: DiscoveryFetchInput): Promise<RawDiscoveredPost[]> {
  const pool = Math.min(MAX_PAGE, input.pool)

  if (input.source === 'search') {
    const found = await ytGet<{ items?: Array<{ id?: { videoId?: string } }> }>(account, 'search', {
      part: 'id',
      type: 'video',
      order: 'relevance',
      q: input.query ?? '',
      publishedAfter: input.since.toISOString(),
      maxResults: String(pool),
    })
    const ids = (found.items ?? []).map((i) => i.id?.videoId).filter((id): id is string => !!id)
    return videosWithChannels(account, ids)
  }

  const handle = (input.handle ?? '').replace(/^@/, '')
  const channels = await ytGet<{ items?: ChannelItem[] }>(account, 'channels', { part: 'contentDetails', forHandle: `@${handle}` })
  const uploads = channels.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
  if (!uploads) throw new DiscoveryPlatformError('youtube', 'not_found', 404, `no YouTube channel @${handle}`)
  const playlist = await ytGet<{ items?: Array<{ contentDetails?: { videoId?: string; videoPublishedAt?: string } }> }>(
    account,
    'playlistItems',
    { part: 'contentDetails', playlistId: uploads, maxResults: String(pool) },
  )
  const ids = (playlist.items ?? [])
    .filter((i) => !i.contentDetails?.videoPublishedAt || new Date(i.contentDetails.videoPublishedAt) >= input.since)
    .map((i) => i.contentDetails?.videoId)
    .filter((id): id is string => !!id)
  return videosWithChannels(account, ids)
}
