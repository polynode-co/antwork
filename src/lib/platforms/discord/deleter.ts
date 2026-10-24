import type { SocialAccount } from '@/types/database';
import { deleteWebhookMessage, isUnknownMessage } from './api';
import { webhookCredentialsFor } from './publisher';

/**
 * Delete a message the webhook posted:
 * `DELETE /webhooks/{id}/{token}/messages/{message_id}`. A message already
 * gone (removed by a moderator in Discord) is a done delete, not an error.
 */
export async function deleteFromDiscord(account: SocialAccount, platformPostId: string): Promise<void> {
  try {
    await deleteWebhookMessage(webhookCredentialsFor(account), platformPostId);
  } catch (error) {
    // error-reporting: log-only — an Unknown Message is the outcome asked for;
    // anything else rethrows to the delete route, which owns it
    if (isUnknownMessage(error)) return;
    throw error;
  }
}
