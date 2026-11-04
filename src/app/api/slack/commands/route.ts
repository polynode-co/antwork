import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { slackAppConfig } from '@/lib/slack/api';
import { verifySlackSignature } from '@/lib/slack/crypto';
import { handleSlackCommand } from '@/lib/slack/interactions';

export const dynamic = 'force-dynamic';

/** POST /api/slack/commands — `/antwork`, signed by Slack. Answers privately with what is waiting. */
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

  try {
    return NextResponse.json(await handleSlackCommand(Object.fromEntries(new URLSearchParams(body))));
  } catch (error) {
    return serverErrorResponse(error, 'api.slack.commands', {
      // 200, so Slack shows the sentence instead of its own "failed with the error" note.
      status: 200,
      body: { response_type: 'ephemeral', text: 'Antwork could not answer that. Try again in a moment.' },
    });
  }
}
