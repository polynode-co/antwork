import type { SocialAccount } from '@/types/database';
import { editWebhookMessage } from './api';
import { webhookCredentialsFor } from './publisher';

/**
 * Change a message the channel's webhook posted:
 * `PATCH /webhooks/{id}/{token}/messages/{message_id}` with the new content.
 * https://discord.com/developers/docs/resources/webhook#edit-webhook-message
 */
export async function editOnDiscord(account: SocialAccount, platformPostId: string, text: string): Promise<void> {
  await editWebhookMessage(webhookCredentialsFor(account), platformPostId, text);
}
