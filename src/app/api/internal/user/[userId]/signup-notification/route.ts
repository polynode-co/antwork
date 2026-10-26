import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { sendAdminNotice } from '@/lib/admin-notice';

/**
 * POST /api/internal/user/[userId]/signup-notification
 *
 * The admin "🎉 New user signup" notice for an account created from an AI
 * client's consent screen. Called once by the agent service at OAuth token
 * exchange, right after it claims that account's `sign_up`.
 *
 * The web route (`/api/user/send-welcome-email`) only notifies when IT claims
 * the signup. Since #1146 both surfaces share one claim, so an MCP-first account
 * was claimed by the agent first and the web route always answered
 * `alreadyHandled`: every signup from Claude, ChatGPT or Cursor's consent
 * screen arrived with no email. The claim is
 * what makes this once-only; this route only sends.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const params = await props.params;

  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => {
      // error-reporting: log-only — a malformed body is answered with the 400 below.
      return {};
    })) as { email?: unknown; displayName?: unknown; method?: unknown; clientName?: unknown };

    if (typeof body.email !== 'string' || !body.email) {
      return NextResponse.json({ error: 'email is required' }, { status: 400 });
    }

    const method = typeof body.method === 'string' && body.method ? body.method : 'unknown';
    const client = typeof body.clientName === 'string' && body.clientName ? body.clientName : 'an AI client';

    const displayName = typeof body.displayName === 'string' ? body.displayName : '';
    await sendAdminNotice({
      kind: 'new_user',
      subject: `🎉 New user signup - ${displayName || body.email}`,
      lines: [
        ['Name', displayName],
        ['Email', body.email],
        ['User ID', params.userId],
        // One method line; naming the client there is what tells these signups
        // apart from web ones at a glance.
        ['Method', `${method}, via ${client} consent screen`],
        // This path runs at the OAuth token exchange, server to server, with no
        // browser to read a first touch or a time zone from. A consent-screen signup is
        // normally announced by the web route instead, because
        // the person signs in on our consent page first.
        ['Channel', `AI client consent screen (${client})`],
        ['First page', 'None (account created at the token exchange)'],
        ['Country', 'Not captured on this path'],
      ],
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.signup_notification', {
      body: { error: 'Failed to send signup notification' },
    });
  }
}
