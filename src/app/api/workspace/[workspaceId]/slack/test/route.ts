import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { testSlack } from '@/lib/slack/connection';
import { slackAppRefusal } from '@/lib/slack/http';

export const dynamic = 'force-dynamic';

/** POST /api/workspace/[workspaceId]/slack/test → `{ ok, error }`: a hello in the channel, now. */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await testSlack(userId, workspaceId);
    if (!result.ok) return slackAppRefusal(result);
    return NextResponse.json({ ok: result.error === null, error: result.error });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.slack.test', { body: { error: 'Failed to send the test.' }, distinctId: userId, workspaceId });
  }
}
