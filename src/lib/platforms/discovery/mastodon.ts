import type { SocialAccount } from '@/types/database'
import { instanceUrlFor, mastodon, tokenFor } from '@/lib/platforms/mastodon/api'
import { statusHtmlToText } from '@/lib/platforms/mastodon/text'
import { DiscoveryPlatformError, kindForStatus, type DiscoveredFormat, type DiscoveryFetchInput, type RawDiscoveredPost } from './types'

/**
 * Mastodon, on the account's own server (every call goes through
 * `mastodon/api.ts`, which checks the host each time):
 * - a `#hashtag` or a single word is the tag timeline
 *   (`GET /api/v1/timelines/tag/:hashtag`), paged back to `since`;
 * - several words are `GET /api/v2/search?type=statuses`, which most servers
 *   answer only from posts they index, so it can come back thin;
 * - a handle is `GET /api/v1/accounts/lookup` then that account's statuses.
 * A server sees only what reached it, so a remote creator's history is the
 * part of it this server knows.
 */

const PAGE = 40
/** Tag timeline pages to walk back through: free reads, but each is a request to someone's server. */
const MAX_PAGES = 3

interface Status {
  id: string
  created_at?: string
  url?: string | null
  uri?: string
  content?: string
  reblog?: unknown
  card?: unknown
  media_attachments?: Array<{ type?: string }>
  favourites_count?: number
  reblogs_count?: number
  replies_count?: number
  account?: { acct?: string; display_name?: string; followers_count?: number }
}

function formatOf(status: Status): DiscoveredFormat {
  const types = (status.media_attachments ?? []).map((m) => m.type)
  if (types.some((t) => t === 'video' || t === 'gifv')) return 'video'
  const images = types.filter((t) => t === 'image').length
  if (images > 1) return 'carousel'
  if (images === 1) return 'image'
  return status.card ? 'link' : 'text'
}

function toPost(status: Status): RawDiscoveredPost {
  const acct = status.account?.acct ?? ''
  return {
    id: status.id,
    text: statusHtmlToText(status.content),
    url: status.url || status.uri || null,
    author: {
      handle: acct ? `@${acct}` : '',
      name: status.account?.display_name,
      followers: typeof status.account?.followers_count === 'number' ? status.account.followers_count : null,
    },
    publishedAt: status.created_at ?? null,
    format: formatOf(status),
    metrics: { likes: status.favourites_count ?? 0, comments: status.replies_count ?? 0, shares: status.reblogs_count ?? 0 },
  }
}

/** A hashtag to read the tag timeline for, or null when the query is several words. */
export function mastodonTagOf(query: string): string | null {
  const q = query.trim()
  const tag = /^#?([\p{L}\p{N}_]+)$/u.exec(q) ?? /#([\p{L}\p{N}_]+)/u.exec(q)
  return tag ? tag[1] : null
}

async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    const status = (error as { status?: unknown }).status
    if (typeof status === 'number') {
      throw new DiscoveryPlatformError('mastodon', kindForStatus(status), status, error instanceof Error ? error.message : String(error))
    }
    throw error
  }
}

export async function discoverMastodon(account: SocialAccount, input: DiscoveryFetchInput): Promise<RawDiscoveredPost[]> {
  const origin = instanceUrlFor(account)
  const token = tokenFor(account)
  const statuses: Status[] = []

  if (input.source === 'search') {
    const tag = mastodonTagOf(input.query ?? '')
    if (tag) {
      let maxId: string | undefined
      for (let page = 0; page < MAX_PAGES && statuses.length < input.pool; page++) {
        const batch = await call(() =>
          mastodon<Status[]>(origin, `/api/v1/timelines/tag/${encodeURIComponent(tag)}`, {
            token,
            params: { limit: String(PAGE), max_id: maxId },
          }),
        )
        if (!Array.isArray(batch) || !batch.length) break
        statuses.push(...batch)
        maxId = batch[batch.length - 1].id
        const oldest = batch[batch.length - 1].created_at
        if (batch.length < PAGE || (oldest && new Date(oldest) < input.since)) break
      }
    } else {
      const found = await call(() =>
        mastodon<{ statuses?: Status[] }>(origin, '/api/v2/search', {
          token,
          params: { q: input.query ?? '', type: 'statuses', limit: String(PAGE) },
        }),
      )
      statuses.push(...(found.statuses ?? []))
    }
  } else {
    const acct = (input.handle ?? '').replace(/^@/, '')
    const found = await call(() => mastodon<{ id?: string }>(origin, '/api/v1/accounts/lookup', { token, params: { acct } }))
    if (!found.id) throw new DiscoveryPlatformError('mastodon', 'not_found', 404, `no Mastodon account @${acct}`)
    const batch = await call(() =>
      mastodon<Status[]>(origin, `/api/v1/accounts/${encodeURIComponent(found.id as string)}/statuses`, {
        token,
        params: { exclude_replies: 'true', exclude_reblogs: 'true', limit: String(PAGE) },
      }),
    )
    if (Array.isArray(batch)) statuses.push(...batch)
  }

  return statuses
    .filter((s) => !s.reblog && (!s.created_at || new Date(s.created_at) >= input.since))
    .map(toPost)
    .filter((p) => p.text.trim())
}
