import type { SocialAccount } from '@/types/database';
import { SlackPublishError, callSlack, decodeSlackPostId, slackTokenFor } from './api';
import { slackLegacyChannelId } from './channels';

/** Already gone on Slack's side: the delete the user asked for is done. */
const GONE = new Set(['message_not_found', 'file_not_found', 'file_deleted', 'channel_not_found']);

/**
 * Delete a post: `chat.delete` on the message, then `files.delete` on each
 * file Antwork uploaded with it (deleting the message leaves its files in the
 * workspace). With a user token Slack deletes only what that person could
 * delete in Slack, which their own message always is unless the workspace
 * forbids deleting messages.
 */
export async function deleteFromSlack(account: SocialAccount, platformPostId: string): Promise<void> {
  const { channelId, ts, fileIds } = decodeSlackPostId(platformPostId);
  // The id names its channel; a post from before it did went to the
  // legacy account's own channel.
  const channel = channelId ?? slackLegacyChannelId(account);
  if (!ts && fileIds.length === 0) throw new Error(`Slack delete failed (400): not a message id: ${platformPostId}`);
  const token = slackTokenFor(account);

  const run = async (method: string, body: Record<string, unknown>) => {
    try {
      await callSlack(method, token, body);
    } catch (error) {
      // error-reporting: log-only — the platform's refusal, reworded and rethrown for the delete route to record
      if (error instanceof SlackPublishError) {
        if (GONE.has(error.code)) return;
        if (error.code === 'cant_delete_message' || error.code === 'cant_delete_file') {
          throw new Error(
            "Slack didn't let you delete this message: the workspace's settings stop members deleting their messages. Ask a Slack admin to delete it.",
          );
        }
      }
      throw error;
    }
  };

  if (ts && channel) await run('chat.delete', { channel, ts });
  for (const file of fileIds) await run('files.delete', { file });
}
