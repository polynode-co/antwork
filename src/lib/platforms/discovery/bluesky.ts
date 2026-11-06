import type { SocialAccount } from '@/types/database'
import { BLUESKY_PUBLIC_APPVIEW, xrpc } from '@/lib/platforms/bluesky/api'
import { postWebUrl } from '@/lib/platforms/bluesky/post-uri'
import { pdsUrlFor, withBlueskySession } from '@/lib/platforms/bluesky/token'
import { DiscoveryPlatformError, kindForStatus, type DiscoveredFormat, type DiscoveryFetchInput, type RawDiscoveredPost } from './types'

/**
 * Bluesky:
 * - a query is `app.bsky.feed.searchPosts` with `sort=top`, through the
 *   account's PDS on its app-password session (the public AppView no longer
 *   answers search without one), proxied to Bluesky's AppView;
 * - a handle is `app.bsky.feed.getAuthorFeed`, public, as the own-posts
 *   fetcher reads it.
 * Followers come from `app.bsky.actor.getProfiles` (public, 25 actors a call):
 * a post's author view does not carry them.
 */

const APPVIEW_PROXY = 'did:web:api.bsky.app#bsky_appview'
const MAX_PROFILES = 25

interface PostView {
  uri: string
  author?: { did?: string; handle?: string; displayName?: string }
  record?: { text?: string; createdAt?: string }
  embed?: { $type?: string; images?: unknown[]; media?: { $type?: string; images?: unknown[] } }
  likeCount?: number
  replyCount?: number
  repostCount?: number
  quoteCount?: number
  indexedAt?: string
}

function formatOf(embed: PostView['embed']): DiscoveredFormat {
  const media = embed?.$type?.startsWith('app.bsky.embed.recordWithMedia') ? embed.media : embed
  const type = media?.$type ?? ''
  if (type.startsWith('app.bsky.embed.images')) return (media?.images?.length ?? 0) > 1 ? 'carousel' : 'image'
  if (type.startsWith('app.bsky.embed.video')) return 'video'
  if (type.startsWith('app.bsky.embed.external')) return 'link'
  return 'text'
}

async function followersOf(dids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (let i = 0; i < dids.length; i += MAX_PROFILES) {
    const page = await xrpc<{ profiles?: Array<{ did?: string; followersCount?: number }> }>(
      BLUESKY_PUBLIC_APPVIEW,
      'app.bsky.actor.getProfiles',
      { params: { actors: dids.slice(i, i + MAX_PROFILES) } },
    )
    for (const p of page.profiles ?? []) if (p.did && typeof p.followersCount === 'number') out.set(p.did, p.followersCount)
  }
  return out
}

function toPosts(views: PostView[], followers: Map<string, number>, since: Date): RawDiscoveredPost[] {
  return views
    .map((v) => {
      const handle = v.author?.handle ?? ''
      return {
        id: v.uri,
        text: v.record?.text ?? '',
        url: postWebUrl(handle, v.uri),
        author: { handle: handle ? `@${handle}` : '', name: v.author?.displayName, followers: followers.get(v.author?.did ?? '') ?? null },
        publishedAt: v.record?.createdAt ?? v.indexedAt ?? null,
        format: formatOf(v.embed),
        metrics: { likes: v.likeCount ?? 0, comments: v.replyCount ?? 0, shares: v.repostCount ?? 0, quotes: v.quoteCount ?? 0 },
      }
    })
    .filter((p) => p.text.trim() && (!p.publishedAt || new Date(p.publishedAt) >= since))
}

async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    const status = (error as { status?: unknown }).status
    if (typeof status === 'number') {
      const message = error instanceof Error ? error.message : String(error)
      // An unknown handle answers 400 "Profile not found".
      const kind = status === 400 && /not found/i.test(message) ? 'not_found' : kindForStatus(status)
      throw new DiscoveryPlatformError('bluesky', kind, status, message)
    }
    throw error
  }
}

export async function discoverBluesky(account: SocialAccount, input: DiscoveryFetchInput): Promise<RawDiscoveredPost[]> {
  const limit = String(Math.min(100, input.pool))
  let views: PostView[]

  if (input.source === 'search') {
    const page = await call(() =>
      withBlueskySession(account, (token) =>
        xrpc<{ posts?: PostView[] }>(pdsUrlFor(account), 'app.bsky.feed.searchPosts', {
          token,
          headers: { 'atproto-proxy': APPVIEW_PROXY },
          params: { q: input.query ?? '', sort: 'top', since: input.since.toISOString(), limit },
        }),
      ),
    )
    views = page.posts ?? []
  } else {
    const actor = (input.handle ?? '').replace(/^@/, '')
    const page = await call(() =>
      xrpc<{ feed?: Array<{ post: PostView; reason?: unknown }> }>(BLUESKY_PUBLIC_APPVIEW, 'app.bsky.feed.getAuthorFeed', {
        params: { actor, filter: 'posts_no_replies', limit },
      }),
    )
    // A repost is someone else's post.
    views = (page.feed ?? []).filter((item) => !item.reason).map((item) => item.post)
  }

  const dids = [...new Set(views.map((v) => v.author?.did).filter((d): d is string => !!d))]
  const followers = await call(() => followersOf(dids))
  return toPosts(views, followers, input.since)
}
