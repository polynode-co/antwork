import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { slackChannelContext } from '@/lib/posts/slack-channel-input';
import type { SocialAccount } from '@/types/database';

export const dynamic = 'force-dynamic';

/**
 * GET /api/socials/slack/channels?accountId=&workspaceId=
 *
 * The composer's channel picker for a Slack post: the channels the person who
 * connected the account is a member of (live, cached a minute), and the
 * default a post without its own goes to. The same block MCP's
 * get_post_context and GET /api/v1/accounts/{id} answer with.
 */
export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const accountId = request.nextUrl.searchParams.get('accountId');
    const workspaceId = request.nextUrl.searchParams.get('workspaceId');
    if (!accountId || !workspaceId) {
      return NextResponse.json({ error: 'Missing accountId or workspaceId' }, { status: 400 });
    }
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    const data = snap.data();
    if (!snap.exists || !data) return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    if (data.workspaceId !== workspaceId || !(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    if (data.platform !== 'slack') {
      return NextResponse.json({ error: 'Account is not a Slack account' }, { status: 400 });
    }
    const context = await slackChannelContext({ ...data, id: snap.id } as unknown as SocialAccount);
    return NextResponse.json({
      channels: context.slackChannels,
      defaultChannel: context.defaultSlackChannel,
      ...(context.slackChannelsError ? { error: context.slackChannelsError } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.slack.channels', { body: { error: 'Failed to load Slack channels' } });
  }
}
