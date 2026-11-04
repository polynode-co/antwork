import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { deleteSlack, getSlackSettings, setSlackWebhook, updateSlackEvents } from '@/lib/slack/connection';
import { slackAppRefusal } from '@/lib/slack/http';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

export const dynamic = 'force-dynamic';

/**
 * /api/workspace/[workspaceId]/slack: the Slack page.
 *
 * - GET: the connection (never its token or URL) and whether the Antwork
 *   Slack app is available here.
 * - PUT `{ webhookUrl }`: connect a pasted incoming webhook (posts a hello first).
 * - PATCH `{ events }`: which events go to Slack.
 * - DELETE: disconnect (the app's token is revoked).
 *
 * The engine is `src/lib/slack/connection.ts`.
 */
type Props = { params: Promise<{ workspaceId: string }> };

const readBody = async (request: NextRequest) =>
  ((await request
    .json()
    // error-reporting: log-only — a malformed body is answered by the engine's own 400.
    .catch(() => ({}))) ?? {}) as Record<string, unknown>;

export async function GET(request: NextRequest, props: Props) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await getSlackSettings(userId, workspaceId);
    if (!result.ok) return slackAppRefusal(result);
    return NextResponse.json({ connection: result.connection, appAvailable: result.appAvailable });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.slack.get', { body: { error: 'Failed to load Slack.' }, distinctId: userId, workspaceId });
  }
}

export async function PUT(request: NextRequest, props: Props) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = await readBody(request);
    const result = await setSlackWebhook(userId, workspaceId, body.webhookUrl);
    if (!result.ok) return slackAppRefusal(result);
    await captureServer(userId, EVENTS.SLACK_CONNECTED, { workspace_id: workspaceId, kind: 'webhook' });
    return NextResponse.json({ connection: result.connection });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.slack.webhook', { body: { error: 'Failed to connect Slack.' }, distinctId: userId, workspaceId });
  }
}

export async function PATCH(request: NextRequest, props: Props) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = await readBody(request);
    const result = await updateSlackEvents(userId, workspaceId, body.events);
    if (!result.ok) return slackAppRefusal(result);
    return NextResponse.json({ connection: result.connection });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.slack.update', { body: { error: 'Failed to update Slack.' }, distinctId: userId, workspaceId });
  }
}

export async function DELETE(request: NextRequest, props: Props) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await deleteSlack(userId, workspaceId);
    if (!result.ok) return slackAppRefusal(result);
    await captureServer(userId, EVENTS.SLACK_DISCONNECTED, { workspace_id: workspaceId, kind: result.kind });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.slack.delete', { body: { error: 'Failed to disconnect Slack.' }, distinctId: userId, workspaceId });
  }
}
