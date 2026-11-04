import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { appUrl } from '@/lib/slack/api';
import { completeSlackInstall } from '@/lib/slack/connection';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

export const dynamic = 'force-dynamic';

/**
 * GET /api/slack/oauth/callback — where Slack sends the browser after "Add
 * to Slack". Stores the connection and goes back to the workspace's Slack
 * page with `?slack=connected`, or `?slack=error&reason=…` to show why not.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get('code');
  const state = params.get('state');
  const back = (workspaceId: string | undefined, outcome: string, reason?: string) => {
    const url = new URL(workspaceId ? `${appUrl()}/workspace/${workspaceId}/slack` : `${appUrl()}/home`);
    url.searchParams.set('slack', outcome);
    if (reason) url.searchParams.set('reason', reason.slice(0, 200));
    return NextResponse.redirect(url.toString());
  };

  // Cancelled on Slack's page (`error=access_denied`), or a request we did not start.
  if (params.get('error') || !code || !state) return back(undefined, 'cancelled');

  try {
    const result = await completeSlackInstall({ code, state });
    if (!result.ok) return back(result.workspaceId, 'error', result.message);
    await captureServer(result.userId, EVENTS.SLACK_CONNECTED, { workspace_id: result.workspaceId, kind: 'app' });
    return back(result.workspaceId, 'connected');
  } catch (error) {
    return serverErrorResponse(error, 'api.slack.oauth_callback', { body: { error: 'Slack could not be connected.' } });
  }
}
