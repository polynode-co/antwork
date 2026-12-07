import { getAdminDb } from '@/lib/firebase-admin'
import { fetchPlatformPosts, fetchUnsupportedReason, isScheduledRow } from '@/lib/platforms/common/fetch-platform-posts'

/**
 * An account's recent posts as the drafting context hands them over: the
 * account's voice. There is no stored voice profile; these posts are it.
 *
 * A port of the agent's `_context_posts_for_accounts` for one account
 * (`get_post_context`'s `recentPosts`), so the API's `recentPosts` on
 * `GET /api/v1/accounts/{id}` and MCP's are the same list:
 *
 * - accounts the platform can list (everything but a LinkedIn personal
 *   profile) are read through `fetchPlatformPosts`, X's week-long cache
 *   included, unless the token is broken;
 * - a LinkedIn personal profile cannot be read back (`r_member_social` is
 *   closed), so it falls back to what the workspace published through Antwork.
 *
 * Each post is `{text, publishedAt, metrics}`, the text cut at 600 characters
 * so a Facebook account (63,206 allowed) cannot fill a caller's context.
 * Every source fails on its own and quietly: drafting stands without it.
 */

/** `_CONTEXT_POST_COUNT` in the agent: how many posts one account's context carries. */
export const VOICE_SAMPLE_COUNT = 15
/** `_CONTEXT_POST_CHARS` in the agent. */
export const VOICE_SAMPLE_CHARS = 600

/** Token states the publisher refuses, as the agent's `_CANNOT_PUBLISH`. */
const CANNOT_PUBLISH = new Set(['expired', 'needs_reconnection'])

export interface VoiceSample {
  text: string
  publishedAt: unknown
  metrics: unknown
}

type Doc = Record<string, unknown>

const toIso = (v: unknown): string | null => {
  if (v && typeof (v as { toDate?: unknown }).toDate === 'function') return (v as { toDate: () => Date }).toDate().toISOString()
  if (v instanceof Date) return v.toISOString()
  return typeof v === 'string' ? v : null
}

function shape(posts: Array<{ text?: unknown; publishedAt?: unknown; engagementMetrics?: unknown }>, limit: number): VoiceSample[] {
  const out: VoiceSample[] = []
  for (const post of posts.slice(0, limit)) {
    const text = String(post.text ?? '').trim()
    if (!text) continue
    out.push({
      // Code points, as the agent cuts them.
      text: Array.from(text).slice(0, VOICE_SAMPLE_CHARS).join(''),
      publishedAt: post.publishedAt ?? null,
      metrics: post.engagementMetrics || {},
    })
  }
  return out
}

/** `get_published_posts_for_account`: posts published through Antwork to this account. */
async function publishedThroughAntwork(workspaceId: string, account: Doc & { id: string }, limit: number) {
  const platform = String(account.platform ?? '')
  const snap = await getAdminDb()
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('accountId', '==', account.id)
    .where('status', '==', 'published')
    .orderBy('scheduledFor', 'desc')
    .limit(limit)
    .get()
  const posts: Array<{ text: string; publishedAt: string | null; engagementMetrics: unknown }> = []
  for (const doc of snap.docs) {
    const data = (doc.data() ?? {}) as Doc
    if (data.deletedAt) continue
    const status = ((data.platformStatus as Doc | undefined) ?? {})[platform] as Doc | undefined
    if (!status || typeof status !== 'object' || status.status !== 'success' || !status.postId) continue
    const text = String(((data.content as Doc | undefined) ?? {}).text ?? '').trim()
    if (!text) continue
    const metrics = ((((data.platformMetrics as Doc | undefined) ?? {})[platform] as Doc | undefined) ?? {}).metrics
    posts.push({ text, publishedAt: toIso(data.scheduledFor), engagementMetrics: metrics || {} })
  }
  return posts
}

export async function voiceSamplesFor(
  workspaceId: string,
  account: Doc & { id: string },
  limit: number = VOICE_SAMPLE_COUNT,
): Promise<VoiceSample[]> {
  if (fetchUnsupportedReason(account)) {
    try {
      return shape(await publishedThroughAntwork(workspaceId, account, limit), limit)
    } catch (error) {
      // error-reporting: log-only — the account detail stands without its
      // samples; the agent's own copy of this query reports a failure.
      console.warn('[voice-samples] stored posts query failed:', error)
      return []
    }
  }
  if (CANNOT_PUBLISH.has(String(account.tokenHealthStatus ?? 'healthy'))) return []
  try {
    const outcome = await fetchPlatformPosts({
      workspaceId,
      accountId: account.id,
      platform: String(account.platform ?? ''),
      maxPosts: limit,
    })
    // A YouTube video scheduled in Studio is not published: not a sample.
    return outcome.ok ? shape(outcome.posts.filter((p) => !isScheduledRow(p)) as Array<Doc>, limit) : []
  } catch (error) {
    // error-reporting: log-only — a third-party platform read; the caller
    // gets the account without samples.
    console.warn('[voice-samples] platform read failed:', error)
    return []
  }
}
