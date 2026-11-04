import { NextResponse } from 'next/server';
import type { SlackRefusal } from './connection';

/** A refusal in the first-party routes' shape (`{ error, code }`) for the Slack page. */
export function slackAppRefusal(r: SlackRefusal): NextResponse {
  const status =
    r.code === 'workspace_not_found' || r.code === 'slack_not_connected' || r.code === 'slack_app_unavailable'
      ? 404
      : r.code === 'role_forbidden'
        ? 403
        : r.code === 'slack_unconfigured'
          ? 503
          : 400;
  return NextResponse.json({ error: r.message, code: r.code }, { status });
}
