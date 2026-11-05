import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { log } from '@/lib/log';

/**
 * What this month's X posts cost on the X API, estimated from our own posts,
 * so a spend cap is seen coming rather than found by X posts failing.
 *
 * X bills pay-per-use (docs.x.com pricing): $0.015 per post, $0.20 per post
 * with a URL. Reads are left out: one metrics read per X post
 * (refresh-cadence.ts) and the follower reads (follower-snapshots.ts). The billing cycle is taken as the
 * calendar month in UTC.
 */
export const X_POST_USD = 0.015;
export const X_LINK_POST_USD = 0.2;

/** Share of the spend cap at which the warning is logged. */
export const X_SPEND_WARNING_SHARE = 0.8;

const LINK = /https?:\/\/|www\./i;

export interface XSpendEstimate {
  monthStart: string;
  posts: number;
  linkPosts: number;
  usd: number;
  capUsd: number | null;
  share: number | null;
}

export function estimateXSpend(texts: string[]): { posts: number; linkPosts: number; usd: number } {
  const linkPosts = texts.filter((t) => LINK.test(t)).length;
  const posts = texts.length;
  const usd = Math.round(((posts - linkPosts) * X_POST_USD + linkPosts * X_LINK_POST_USD) * 100) / 100;
  return { posts, linkPosts, usd };
}

/** `X_MONTHLY_SPEND_CAP_USD`, the cap set in the X Developer Console; null when unset. */
export function xSpendCapUsd(): number | null {
  const cap = Number(process.env.X_MONTHLY_SPEND_CAP_USD);
  return Number.isFinite(cap) && cap > 0 ? cap : null;
}

/**
 * One query (posts: platform + status + publishedAt), reading only the text
 * of this month's published X posts. Logs `x_spend_estimate`, and
 * `x_spend_warning` (an alert's trigger) at 80% of the cap.
 */
export async function runXSpendEstimate(now: Date = new Date()): Promise<XSpendEstimate> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const snap = await getAdminDb()
    .collection('posts')
    .where('platform', '==', 'x')
    .where('status', '==', 'published')
    .where('publishedAt', '>=', Timestamp.fromDate(monthStart))
    .select('content.text')
    .get();
  const texts = snap.docs.map((d) => String((d.get('content.text') as string | undefined) ?? ''));
  const { posts, linkPosts, usd } = estimateXSpend(texts);
  const capUsd = xSpendCapUsd();
  const share = capUsd ? Math.round((usd / capUsd) * 100) / 100 : null;
  const estimate = { monthStart: monthStart.toISOString().slice(0, 10), posts, linkPosts, usd, capUsd, share };
  log.info('x spend estimate', { event: 'x_spend_estimate', ...estimate });
  if (share !== null && share >= X_SPEND_WARNING_SHARE) {
    log.warn('x spend near the monthly cap', { event: 'x_spend_warning', ...estimate });
  }
  return estimate;
}
