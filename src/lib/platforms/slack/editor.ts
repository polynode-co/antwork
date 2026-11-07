import type { SocialAccount } from '@/types/database';
import { callSlack, decodeSlackPostId, slackTokenFor } from './api';
import { slackLegacyChannelId } from './channels';
import { escapeSlackText } from './publisher';

/**
 * Change a live message: `chat.update` on its channel and ts. A post that went
 * out as a file upload has no message ts in its id (the upload flow answers
 * with file ids), so it cannot be found to edit.
 * https://api.slack.com/methods/chat.update
 */
export async function editOnSlack(account: SocialAccount, platformPostId: string, text: string): Promise<void> {
  const { channelId, ts } = decodeSlackPostId(platformPostId);
  const channel = channelId ?? slackLegacyChannelId(account);
  if (!ts || !channel) {
    throw new Error('Slack edit failed (400): this post went out as a file upload, which Slack gives no message id to edit.');
  }
  await callSlack('chat.update', slackTokenFor(account), { channel, ts, text: escapeSlackText(text) });
}
