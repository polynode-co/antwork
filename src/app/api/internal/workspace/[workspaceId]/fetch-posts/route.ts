import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import type { SocialAccount, PlatformPost } from '@/types/database';
import { ensureValidToken } from '@/lib/platforms/common/token-utils';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

/**
 * Platform-specific token refresh function loaders
 */
async function getRefreshFn(
  platform: string
): Promise<((account: SocialAccount) => Promise<string>) | undefined> {
  try {
    switch (platform) {
      case 'linkedin': {
        const mod = await import('@/lib/platforms/linkedin/token');
        return mod.refreshLinkedInToken;
      }
      case 'x': {
        const mod = await import('@/lib/platforms/x/token');
        return mod.refreshXToken;
      }
      case 'instagram': {
        const mod = await import('@/lib/platforms/instagram/token');
        return mod.refreshInstagramToken;
      }
      case 'facebook':
        // Facebook uses long-lived page tokens that don't need refresh
        return undefined;
      case 'threads': {
        const mod = await import('@/lib/platforms/threads/token');
        return mod.refreshThreadsToken;
      }
      case 'youtube': {
        const mod = await import('@/lib/platforms/youtube/token');
        return mod.refreshYouTubeToken;
      }
      case 'pinterest': {
        const mod = await import('@/lib/platforms/pinterest/token');
        return mod.refreshPinterestToken;
      }
      default:
        return undefined;
    }
  } catch {
    // error-reporting: log-only — an unresolvable platform yields undefined,
    // which the caller already branches on.
    return undefined;
  }
}

type FetcherModule = {
  fetchHistoricalPosts: (
    account: SocialAccount,
    options?: { maxPosts?: number; sinceDate?: Date }
  ) => Promise<PlatformPost[]>;
};

async function getFetcher(platform: string): Promise<FetcherModule | null> {
  try {
    switch (platform) {
      case 'x': return await import('@/lib/platforms/x/fetcher');
      case 'linkedin': return await import('@/lib/platforms/linkedin/fetcher');
      case 'instagram': return await import('@/lib/platforms/instagram/fetcher');
      case 'facebook': return await import('@/lib/platforms/facebook/fetcher');
      case 'threads': return await import('@/lib/platforms/threads/fetcher');
      case 'youtube': return await import('@/lib/platforms/youtube/fetcher');
      case 'pinterest': return await import('@/lib/platforms/pinterest/fetcher');
      default: return null;
    }
  } catch (error) {
    // Reported. An unsupported platform returns null from the `default:` branch
    // without throwing, so reaching this catch means a dynamic `import()` of one
    // of OUR modules failed — a bundling or deploy defect. The previous comment
    // called it "an unsupported platform has no fetcher", which downgraded a
    // broken build to "this account has no posts".
    await reportServerError(error, 'api.internal.load_platform_fetcher', {
      platform,
    });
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
