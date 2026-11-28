import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount, ScheduledPost } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
// The same function the posts table and the compose canvas classify with, so
// the five counters on the account page cannot disagree with the status tabs
// on /posts about the same post.
import { getPostOverallStatus } from '@/components/posts/shared/table-utils';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { publicSocialAccount } from '@/lib/socials/public-account';

const adminDb = getAdminDb();

const toDateSafe = (value: unknown): Date | undefined => {
  if (value == null) return undefined;
  if (value instanceof Date) return value;
  const v = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
  if (typeof v.toDate === 'function') return v.toDate();
  const seconds =
    typeof v.seconds === 'number' ? v.seconds : typeof v._seconds === 'number' ? v._seconds : null;
  if (seconds !== null) return new Date(seconds * 1000);
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return undefined;
};

export async function GET(request: NextRequest, props: { params: Promise<{ accountId: string }> }) {
  const params = await props.params;
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get('workspaceId');

    if (!workspaceId) {
      return NextResponse.json({ error: 'Missing workspaceId' }, { status: 400 });
    }

    const accountId = params.accountId;

    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();

    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }

    const accountData = accountDoc.data();

    if (accountData?.workspaceId !== workspaceId || !(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    // Without its credentials (they were sent here encrypted until #3016),
    // timestamps as ISO strings: the page reads its status from them.
    const account = publicSocialAccount(accountDoc.id, accountData ?? {}) as unknown as SocialAccount;

    // A post is bound to exactly one account by a top-level `accountId`, and has
    // been since the multi-platform migration.
    //
    // This used to run two `platforms array-contains` queries — one for the
    // account id, one for the platform name — and intersect them with
    // `post.accountId === accountId`. `platforms` no longer exists on any post
    // document, so both queries matched nothing and every account page reported
    // zero posts and zero of everything else, whatever the workspace had
    // published.
    //
    // Equality-only, so Firestore serves it from single-field indexes; the sort
    // is done below rather than as an `orderBy` that would need a composite.
    const snapshot = await adminDb
      .collection('posts')
      .where('workspaceId', '==', workspaceId)
      .where('accountId', '==', accountId)
      .get();

    const posts: ScheduledPost[] = snapshot.docs
      .map(
        (doc) =>
          ({
            id: doc.id,
            ...doc.data(),
            scheduledFor: toDateSafe(doc.data().scheduledFor),
            createdAt: toDateSafe(doc.data().createdAt),
            updatedAt: toDateSafe(doc.data().updatedAt),
            publishedAt: toDateSafe(doc.data().publishedAt),
          }) as ScheduledPost,
      )
      // Soft-deleted posts keep their documents for the metrics rollup and must
      // not be counted or listed.
      .filter((post) => !post.deletedAt)
      .sort((a, b) => (dateKey(b) ?? 0) - (dateKey(a) ?? 0));

    const byStatus = { success: 0, scheduled: 0, draft: 0, failed: 0, pending_approval: 0, waiting_in_app: 0, unknown: 0 };
    for (const post of posts) {
      byStatus[getPostOverallStatus(post)] += 1;
    }

    const stats = {
      total: posts.length,
      published: byStatus.success,
      scheduled: byStatus.scheduled,
      draft: byStatus.draft,
      failed: byStatus.failed,
    };

    return NextResponse.json({ account, posts, stats });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.account_detail', {
      body: { error: 'Failed to fetch social account details' },
    });
  }
}

/** Newest first by the date the reader would file the post under. */
function dateKey(post: ScheduledPost): number | undefined {
  const date = post.publishedAt ?? post.scheduledFor ?? post.createdAt;
  return date ? new Date(date).getTime() : undefined;
}
