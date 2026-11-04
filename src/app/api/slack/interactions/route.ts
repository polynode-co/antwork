import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { slackAppConfig } from '@/lib/slack/api';
import { verifySlackSignature } from '@/lib/slack/crypto';
import { handleSlackInteraction, type SlackInteraction } from '@/lib/slack/interactions';

export const dynamic = 'force-dynamic';

/**
 * POST /api/slack/interactions — a button on one of Antwork's Slack messages.
 *
 * Signed by Slack (`x-slack-signature` over the raw body); anything else is
 * 401. Answered after the work: the outcome goes back through the message
 * itself (`chat.update`) and a private note (`response_url`), and the 200
 * only tells Slack the click arrived.
 */
export async function POST(request: NextRequest) {
  const config = slackAppConfig();
  if (!config) return NextResponse.json({ error: 'Slack is not set up here' }, { status: 404 });
  const body = await request.text();
  const signed = verifySlackSignature(config.signingSecret, {
    timestamp: request.headers.get('x-slack-request-timestamp'),
    signature: request.headers.get('x-slack-signature'),
    body,
  });
  if (!signed) return NextResponse.json({ error: 'Bad signature' }, { status: 401 });

  let payload: SlackInteraction;
  try {
    payload = JSON.parse(new URLSearchParams(body).get('payload') ?? '') as SlackInteraction;
  } catch {
    // error-reporting: log-only — a signed request without a payload; nothing to act on.
    return NextResponse.json({ error: 'No payload' }, { status: 400 });
  }

  try {
    await handleSlackInteraction(payload);
    return new NextResponse(null, { status: 200 });
  } catch (error) {
    return serverErrorResponse(error, 'api.slack.interactions', { body: { error: 'Antwork could not do that.' } });
  }
}
