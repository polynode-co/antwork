import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { startSlackInstall } from '@/lib/slack/connection';
import { slackAppRefusal } from '@/lib/slack/http';

export const dynamic = 'force-dynamic';

/** POST /api/workspace/[workspaceId]/slack/install → `{ url }`: Slack's "Add to Slack" page for this workspace. */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await startSlackInstall(userId, workspaceId);
    if (!result.ok) return slackAppRefusal(result);
    return NextResponse.json({ url: result.url });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.slack.install', { body: { error: 'Failed to start the Slack install.' }, distinctId: userId, workspaceId });
  }
}
