import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { fetchWorkspacePlatformPosts } from '@/lib/platforms/common/workspace-platform-posts';

/**
 * POST /api/internal/workspace/[workspaceId]/platform-posts
 *
 * Called by the agent service (OIDC auth) for MCP `fetch_platform_posts`:
 * `fetchWorkspacePlatformPosts` (`src/lib/platforms/common/workspace-platform-posts.ts`),
 * one entry per account, each read by the `fetchPlatformPosts` the REST API
 * uses. `activeAccounts` rides along so the agent's connection stamps reuse
 * it; the agent signs their avatars.
 *
 * Body: { actorId, platform?, accountId?, maxPosts, cursor? }
 * 200:  { accounts: [{accountId, platform, accountName, accountHandle, unsupported?, unsupportedReason?, posts, postCount,
 *         scheduledCount?, nextCursor?}], totalPosts, activeAccounts } — `nextCursor` on an Instagram or TikTok account
 *       with older posts; sent back as `cursor`, it reads that account's next page. `postCount` and `totalPosts`
 *       count published posts; a YouTube video scheduled in Studio is listed with `scheduled: true` and counted in
 *       `scheduledCount`.
 * 400:  { error: 'invalid_cursor', message } — a cursor no read of that account returned.
 * 404:  { error: 'no_connected_account', message } — nothing matches; the tool returns `message`. For a
 *       platform with no account, also `platform`, `connectedPlatforms`, `connectUrl`, `copyUrl`
 *       and `nextStep` (`noConnectedAccount`), which the tool returns whole.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { actorId, platform, accountId, maxPosts, cursor } = body;
    if (typeof actorId !== 'string' || !actorId) {
      // error-reporting: log-only — a malformed request from the agent, refused with a code.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId is required.' }, { status: 400 });
    }
    if (
      (platform !== undefined && typeof platform !== 'string') ||
      (accountId !== undefined && typeof accountId !== 'string') ||
      (cursor !== undefined && typeof cursor !== 'string') ||
      typeof maxPosts !== 'number' ||
      !Number.isInteger(maxPosts) ||
      maxPosts < 1
    ) {
      // error-reporting: log-only — a malformed request from the agent, refused with a code.
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'platform, accountId and cursor are strings; maxPosts a positive integer.' },
        { status: 400 }
      );
    }
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    const result = await fetchWorkspacePlatformPosts(workspaceId, {
      platform: platform || undefined,
      accountId: accountId || undefined,
      maxPosts,
      actorId,
      cursor: (cursor as string | undefined) || undefined,
    });
    if (!result.ok && result.code === 'invalid_cursor') {
      // error-reporting: log-only — a cursor no read returned, refused with a code.
      return NextResponse.json({ error: 'invalid_cursor', message: result.message }, { status: 400 });
    }
    if (!result.ok) {
      // error-reporting: log-only — nothing connected matches; the model is told which.
      return NextResponse.json(result.refusal ?? { error: 'no_connected_account', message: result.message }, { status: 404 });
    }
    return NextResponse.json({ accounts: result.entries, totalPosts: result.totalPosts, activeAccounts: result.accounts });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.platform_posts', {
      body: { error: 'Failed to fetch platform posts.' },
      workspaceId,
    });
  }
}
