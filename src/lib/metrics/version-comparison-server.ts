import { getAdminDb } from '@/lib/firebase-admin'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { assemblePerformance } from './performance-core'
import { compareVersions, type VersionComparison } from './version-comparison'

/** Versions one post can have: the fan-out caps a post's targets well below this. */
const MAX_VERSIONS = 30

export type VersionComparisonResult =
  | { ok: true; campaignId: string | null; comparison: VersionComparison | null }
  | { ok: false; code: 'post_not_found' }

/**
 * One post's versions compared, for MCP `get_performance(post_id | campaign_id)`
 * and `GET /api/v1/analytics/performance?postId | campaignId`.
 *
 * Reads the post (with `postId`), its versions (one equality query on
 * `campaignId`, the index `list_posts(campaign_id)` uses) and the workspace's
 * accounts, and builds the same rows `buildWorkspacePerformance` does. The web
 * builds the same comparison from the posts it already holds.
 *
 * `comparison` is null for a post on one network: nothing to compare.
 */
export async function loadVersionComparison(
  workspaceId: string,
  target: { postId?: string; campaignId?: string },
): Promise<VersionComparisonResult> {
  const db = getAdminDb()
  let campaignId = target.campaignId ?? null
  if (target.postId) {
    const doc = await db.collection('posts').doc(target.postId).get()
    const data = doc.data() as ScheduledPost | undefined
    if (!doc.exists || !data || data.deletedAt || data.workspaceId !== workspaceId) return { ok: false, code: 'post_not_found' }
    campaignId = data.campaignId ?? null
    if (!campaignId) return { ok: true, campaignId: null, comparison: null }
  }
  if (!campaignId) return { ok: false, code: 'post_not_found' }

  const [siblings, accountsSnap] = await Promise.all([
    db.collection('posts').where('campaignId', '==', campaignId).limit(MAX_VERSIONS).get(),
    db.collection('social_accounts').where('workspaceId', '==', workspaceId).get(),
  ])
  const posts = siblings.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ScheduledPost, 'id'>) }) as ScheduledPost)
    .filter((p) => p.workspaceId === workspaceId && !p.deletedAt)
  if (!posts.length) return { ok: false, code: 'post_not_found' }
  const published = posts.filter((p) => p.status === 'published')
  const accounts = accountsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialAccount, 'id'>) }) as SocialAccount)
  const report = assemblePerformance(published, accounts, { from: new Date(0), to: new Date(8.64e15) })
  return { ok: true, campaignId, comparison: compareVersions(report.rows, campaignId) }
}
