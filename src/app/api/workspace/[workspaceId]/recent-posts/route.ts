import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { log } from '@/lib/log';
import type { SocialAccount } from '@/types/database';
import { loadRecentPosts } from '@/lib/platforms/recent-posts-store';
import { rankRecentPosts, type RankedRecentPost } from '@/lib/home/recent-posts';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * GET /api/workspace/[workspaceId]/recent-posts
 *
 * Home's "Your recent posts": the best of what the workspace's connected
 * accounts already published, imported from each platform and cached per
 * account (see `lib/platforms/recent-posts-store.ts`).
 *
 * Returns `{ posts, importedCount }` — the top posts across every active
 * account, and how many posts were imported in all. An account whose fetch
 * fails drops out of the list rather than failing the section: one expired
 * token must not hide three healthy accounts' posts.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    const workspaceData = workspaceDoc.data();
    const isOwner = workspaceData?.ownerId === userId;
    const isMember = workspaceData?.members?.includes(userId);
    if (!isOwner && !isMember) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const accountsSnap = await adminDb
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .get();
    const accounts = accountsSnap.docs
      .map(d => ({ id: d.id, ...d.data() }) as SocialAccount)
      .filter(a => a.isActive !== false && a.accessToken);

    const now = Date.now();
    const perAccount = await Promise.all(
      accounts.map(async (account): Promise<RankedRecentPost[]> => {
        try {
          const posts = await loadRecentPosts(account, now);
          return posts.map(p => ({
            ...p,
            accountId: account.id,
            platform: account.platform,
            accountName: account.accountName,
          }));
        } catch (error) {
          // error-reporting: log-only — an expired token, a revoked grant or a
          // platform outage. The account's own health check reports those; here
          // it only means one account's posts are missing from Home.
          log.warn('[recent-posts] account fetch failed', {
            platform: account.platform,
            error: error instanceof Error ? error.message : String(error),
          });
          return [];
        }
      })
    );

    const all = perAccount.flat();
    return NextResponse.json({ posts: rankRecentPosts(all), importedCount: all.length });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.recent_posts', {
      distinctId: userId,
      workspaceId,
      body: { error: 'Failed to load recent posts' },
    });
  }
}
