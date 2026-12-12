import { getAdminDb } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { assemblePerformance, previousWindowStart, type PerformanceQuery, type WorkspacePerformance } from './performance-core';

export * from './performance-core';

const adminDb = getAdminDb();

/**
 * Everything the analytics page and the MCP `get_performance` tool report.
 *
 * One implementation, two callers — today the web page reads `daily_metrics`
 * deltas while the MCP tool reads lifetime `platformMetrics` of the 50 most
 * recent posts, so the same question has two answers depending on where it is
 * asked. Neither is wrong on its own; they simply measure different things
 * under the same field names.
 *
 * The window selects POSTS BY `publishedAt`, and every number is that post's
 * lifetime total as of its last successful read. That is a deliberate change of
 * meaning from the daily rollup, and it buys three things the rollup cannot:
 * the figures match what the user sees when they open the post on LinkedIn,
 * the cards sum over exactly the rows the table lists, and nothing depends on a
 * cron that is a day behind, lumpy by refresh tier, and blank past 30 days.
 */
export async function buildWorkspacePerformance(
  workspaceId: string,
  query: PerformanceQuery,
): Promise<WorkspacePerformance> {
  const limit = Math.min(Math.max(query.limit ?? 200, 1), 500);

  // With `compare` the read spans both cohorts, so the cap has to cover both or
  // the older one is silently truncated — and a truncated denominator is worse
  // than no comparison, because it reads as a real decline.
  const queryFrom = query.compare ? previousWindowStart(query.from, query.to) : query.from;
  const readLimit = query.compare ? Math.min(limit * 2, 1000) : limit;

  // Needs the (workspaceId, status, publishedAt DESC) composite index. At
  // collection scope a missing composite errors; at group scope it returns
  // zero rows silently, which is why this is deliberately a collection query.
  // The posts and the accounts are read together.
  const [snapshot, accountsSnapshot] = await Promise.all([
    adminDb
      .collection('posts')
      .where('workspaceId', '==', workspaceId)
      .where('status', '==', 'published')
      .where('publishedAt', '>=', queryFrom)
      .where('publishedAt', '<=', query.to)
      .orderBy('publishedAt', 'desc')
      .limit(readLimit)
      .get(),
    adminDb.collection('social_accounts').where('workspaceId', '==', workspaceId).get(),
  ]);

  const accounts = accountsSnapshot.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<SocialAccount, 'id'>),
  }));
  const posts = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<ScheduledPost, 'id'>) }));

  return assemblePerformance(posts, accounts, query);
}
