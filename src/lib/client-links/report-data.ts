import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { resolveClientLinkToken, type ResolvedClientLink } from './client-links';
import { workspaceIdentity, type ClientReview } from './review';
import { buildClientReport, reportWindow, safeTimeZone, type ClientReport, type MonthKey } from './report';

/**
 * The server half of the client report: who may read it, and the reads it is
 * built from. Admin SDK only, like `review.ts`: the client has no Firebase
 * session, and `posts` and `social_accounts` are never readable from the
 * browser.
 */

/** Posts read for one report, both months together: far above any client's month. */
const MAX_POSTS = 1000;

/**
 * The link a token opens for the report, or null: the link must have the
 * `report` scope and its owner's plan must have `reports` (on top of
 * `clientLinks`, which `resolveClientLinkToken` checks). Every refusal is the
 * same null, so the page and the CSV can only answer 404.
 */
export async function resolveReportLink(token: unknown): Promise<ResolvedClientLink | null> {
  const link = await resolveClientLinkToken(token, 'report');
  if (!link) return null;
  return (await hasFeature(link.ownerId, 'reports')) ? link : null;
}

export async function readReportWorkspace(workspaceId: string): Promise<ClientReview['workspace']> {
  return workspaceIdentity((await getAdminDb().collection('workspaces').doc(workspaceId).get()).data());
}

/** One month's report for a workspace, built from its published posts over the month and the stretch it is compared with. */
export async function loadClientReport(
  workspaceId: string,
  month: MonthKey,
  timeZone: string | null,
  now = Date.now(),
): Promise<ClientReport> {
  const tz = safeTimeZone(timeZone);
  const window = reportWindow(month, now, tz);
  const db = getAdminDb();
  // The (workspaceId, status, publishedAt DESC) index the Analytics page reads through.
  const [postsSnap, accountsSnap] = await Promise.all([
    db
      .collection('posts')
      .where('workspaceId', '==', workspaceId)
      .where('status', '==', 'published')
      .where('publishedAt', '>=', window.previousFrom)
      .where('publishedAt', '<', window.to)
      .orderBy('publishedAt', 'desc')
      .limit(MAX_POSTS)
      .get(),
    db.collection('social_accounts').where('workspaceId', '==', workspaceId).get(),
  ]);
  const posts = postsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScheduledPost, 'id'>) }));
  const accounts = accountsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialAccount, 'id'>) }));
  return buildClientReport(posts, accounts, { month, now, timeZone: tz });
}

/** "Prepared by": the workspace owner, the agency the client works with. Empty when Auth has no name. */
export async function reportPreparedBy(ownerId: string): Promise<string> {
  try {
    const owner = await getAdminAuth().getUser(ownerId);
    return owner.displayName || '';
  } catch {
    // error-reporting: log-only — an owner missing from Auth only loses the
    // "prepared by" name; the report words itself without one.
    return '';
  }
}
