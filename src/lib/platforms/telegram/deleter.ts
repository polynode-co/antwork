import type { SocialAccount } from '@/types/database';
import { TelegramApiError, callTelegram, decodeMessageIds } from './api';

/**
 * Delete a post: `deleteMessages` with every message id it was published as
 * (one, or each item of an album). Telegram refuses to delete a channel
 * message older than 48 hours; that refusal is passed on as the error the
 * delete route records, worded for the user.
 */
export async function deleteFromTelegram(account: SocialAccount, platformPostId: string): Promise<void> {
  const ids = decodeMessageIds(platformPostId);
  if (ids.length === 0) throw new Error(`Telegram delete failed (400): not a message id: ${platformPostId}`);
  try {
    await callTelegram<boolean>('deleteMessages', { chat_id: account.accountId, message_ids: ids });
  } catch (error) {
    // error-reporting: log-only — the platform's refusal, reworded and
    // rethrown for the delete route to record
    if (error instanceof TelegramApiError) {
      const d = error.description.toLowerCase();
      // Already gone on Telegram's side: the delete the user asked for is done.
      if (d.includes('message to delete not found')) return;
      if (d.includes("can't be deleted")) {
        throw new Error(
          'Telegram only lets bots delete channel messages for 48 hours after they are sent. Delete this one in the Telegram app.',
        );
      }
    }
    throw error;
  }
}
