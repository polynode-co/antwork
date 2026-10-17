import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import type { SocialAccount } from '@/types/database';
import { getFetcher, getRefreshFn } from '@/lib/platforms/common/post-fetchers';
import { ensureValidToken } from '@/lib/platforms/common/token-utils';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

/**
 * Drafting reads for X, cached in Firestore.
 *
 * `get_post_context` reads an account's recent posts before every draft. The
 * agent kept them five minutes, in one instance's memory, and X bills every
 * post a read returns ($0.005 each, deduplicated within a UTC day). A voice does
 * not change by the hour, so X reads are kept a week, the same as Home's
 * (`recent-posts-store.ts`). Its own collection rather than Home's document:
 * Home stores a truncated, filtered selection, and drafting needs the posts as
 * the platform returned them.
 */
const DRAFT_POSTS_COLLECTION = 'account_draft_posts';
const DRAFT_CACHE_MS: Record<string, number> = { x: 7 * 24 * 60 * 60 * 1000 };

type DraftCache = { posts?: unknown[]; requested?: number; fetchedAt?: number };

async function cachedDraftPosts(accountId: string, platform: string, maxPosts: number): Promise<unknown[] | null> {
  const ttl = DRAFT_CACHE_MS[platform];
  if (!ttl) return null;
  try {
    const data = (await adminDb.collection(DRAFT_POSTS_COLLECTION).doc(accountId).get()).data() as DraftCache | undefined;
    if (!data?.posts || typeof data.fetchedAt !== 'number' || Date.now() - data.fetchedAt > ttl) return null;
    if (data.posts.length >= maxPosts) return data.posts.slice(0, maxPosts);
    // Fewer than asked for is still a hit when the account had no more to give.
    return (data.requested ?? 0) >= maxPosts ? data.posts : null;
  } catch {
    // error-reporting: log-only — a cache read; on failure the platform is asked directly.
    return null;
  }
}

/**
 * POST /api/internal/workspace/[workspaceId]/fetch-posts
 *
 * Internal endpoint called by the Python agent service to fetch posts
 * so the model can read the account's voice from them. Handles token refresh
 * and platform API calls.
 *
 * Auth: X-Internal-Secret header must match INTERNAL_SECRET env var.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const { workspaceId } = await params;

  try {
    // Auth: verify the caller's Google OIDC identity token (agent service SA).
    if (!(await verifyGoogleOidcRequest())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { socialAccountId, platform, maxPosts = 50 } = body;

    if (!socialAccountId || !platform) {
      return NextResponse.json(
        { error: 'Missing required fields: socialAccountId, platform' },
        { status: 400 }
      );
    }

    // Load social account
    const accountDoc = await adminDb.collection('social_accounts').doc(socialAccountId).get();
    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }

    const account = { id: accountDoc.id, ...accountDoc.data() } as SocialAccount;

    // Verify workspace match
    if (account.workspaceId !== workspaceId) {
      return NextResponse.json({ error: 'Account does not belong to workspace' }, { status: 403 });
    }

    const cached = await cachedDraftPosts(socialAccountId, platform, maxPosts);
    if (cached) {
      return NextResponse.json({ posts: cached, postCount: cached.length });
    }

    if (!account.isActive || !account.accessToken) {
      return NextResponse.json({ error: 'Account is inactive or has no token' }, { status: 400 });
    }

    // Refresh token if needed
    const refreshFn = await getRefreshFn(platform);
    await ensureValidToken(account, platform, refreshFn);

    // Re-read account in case token was refreshed
    const refreshedDoc = await adminDb.collection('social_accounts').doc(socialAccountId).get();
    const refreshedAccount = { id: refreshedDoc.id, ...refreshedDoc.data() } as SocialAccount;

    // Fetch posts
    const fetcher = await getFetcher(platform);
    if (!fetcher) {
      return NextResponse.json(
        { error: `Unsupported platform: ${platform}` },
        { status: 400 }
      );
    }

    const posts = await fetcher.fetchHistoricalPosts(refreshedAccount, { maxPosts });

    // Serialize posts for JSON response
    const serializedPosts = posts.map(post => ({
      id: post.id,
      text: post.text,
      publishedAt: post.publishedAt?.toISOString?.() ?? post.publishedAt,
      engagementMetrics: post.engagementMetrics || null,
      mediaType: post.mediaType,
      permalink: post.permalink,
    }));

    if (DRAFT_CACHE_MS[platform]) {
      await adminDb
        .collection(DRAFT_POSTS_COLLECTION)
        .doc(socialAccountId)
        .set({ workspaceId, platform, posts: serializedPosts, requested: maxPosts, fetchedAt: Date.now() })
        .catch(() => {
          // error-reporting: log-only — best-effort cache write; the next draft refetches.
        });
    }

    return NextResponse.json({
      posts: serializedPosts,
      postCount: serializedPosts.length,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.fetch_posts', {
      body: { error: error instanceof Error ? error.message : 'Internal error' },
      workspaceId,
    });
  }
}
