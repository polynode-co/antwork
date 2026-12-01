import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { serverErrorResponse } from '@/lib/api-error';
import { postReachByDay, usualReach, type ReachSnapshot } from '@/lib/metrics/post-reach-series';
import type { PlatformMetrics } from '@/types/database';
import { liveReadNow, wantsLiveRead } from '@/lib/services/metrics-refresh-service';

/** Peers read for "your usual": the account's last 15 other published posts. */
const PEER_COUNT = 15;

/**
 * GET /api/posts/[postId]/performance
 *
 * What the post details modal draws under a published post's numbers: reach
 * earned per day over its first 7 days, and the median reach of the same
 * account's recent posts for comparison.
 *
 * Opening the post is also what refreshes it: a post whose numbers are older
 * than its network's floor is read live first (`liveReadNow`), and `refreshed`
 * says so.
 *
 * Reads at most ~31 snapshot rows (one post's lifetime) and 16 posts, on the
 * existing (postId, platform, date) and (accountId, status, workspaceId,
 * scheduledFor) indexes.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  let authenticatedUserId: string | undefined;
  const { postId } = await props.params;
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    authenticatedUserId = authResult.userId;

    const db = getAdminDb();
    const postRef = db.collection('posts').doc(postId);
    let postDoc = await postRef.get();
    let post = postDoc.data();
    // One answer for "no such post" and "not your post".
    if (!postDoc.exists || post?.deletedAt || !(await isWorkspaceMember(authenticatedUserId, post?.workspaceId))) {
      return NextResponse.json({ error: 'Post not found', code: 'post_not_found' }, { status: 404 });
    }

    const platform = post!.platform as string | undefined;
    if (!platform || post!.status !== 'published') {
      return NextResponse.json({ series: [], usual: null, peers: 0, refreshed: false });
    }

    // Someone opened the post: read it from its network now when its numbers
    // are older than the network's floor, as MCP `get_post` does. Never an X
    // read, which is billed (`billed: false`). `refreshed` tells the page to
    // reload the post, whose numbers it already drew from the stored ones.
    let refreshed = false;
    if (wantsLiveRead(post as Record<string, unknown>, Date.now(), { billed: false })) {
      refreshed = await liveReadNow(postRef, Date.now(), { billed: false });
      if (refreshed) {
        postDoc = await postRef.get();
        post = postDoc.data() ?? post;
      }
    }

    const [snapshots, peers] = await Promise.all([
      db.collection('post_metric_snapshots')
        .where('postId', '==', postId)
        .where('platform', '==', platform)
        .orderBy('date', 'desc')
        .limit(40)
        .get(),
      post!.accountId
        ? db.collection('posts')
            .where('accountId', '==', post!.accountId)
            .where('status', '==', 'published')
            .where('workspaceId', '==', post!.workspaceId)
            .orderBy('scheduledFor', 'desc')
            .limit(PEER_COUNT + 1)
            .get()
        : null,
    ]);

    const series = postReachByDay(snapshots.docs.map((d) => d.data() as ReachSnapshot));

    // Only measured reach in the same basis as this post counts toward
    // "usual": a carried-forward value is stale by definition, and a view is
    // not an impression.
    const ownRow = post!.platformMetrics?.[platform] as PlatformMetrics | undefined;
    const ownBasis = ownRow?.basis?.impressions;
    const peerValues = (peers?.docs ?? [])
      .filter((d) => d.id !== postId && !d.data().deletedAt)
      .slice(0, PEER_COUNT)
      .map((d) => {
        const row = d.data().platformMetrics?.[platform] as PlatformMetrics | undefined;
        if (!row || (row.degradedFields ?? []).includes('impressions')) return null;
        if ((row.basis?.impressions ?? undefined) !== ownBasis) return null;
        return typeof row.metrics?.impressions === 'number' ? row.metrics.impressions : null;
      });

    return NextResponse.json({
      series,
      usual: usualReach(peerValues),
      peers: peerValues.filter((v) => v !== null).length,
      refreshed,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.performance', {
      body: { error: 'Failed to read post performance' },
      distinctId: authenticatedUserId,
    });
  }
}
