import type { SocialAccount } from '@/types/database';
import { TelegramApiError, callTelegram, decodeMessageIds } from './api';

/**
 * Change a live channel post the bot sent: `editMessageText` for a text post,
 * `editMessageCaption` on the first message for one with media (an album's
 * caption sits on its first item, as the publisher put it). A bot can edit its
 * own channel messages with no time limit.
 * https://core.telegram.org/bots/api#editmessagetext
 */
export async function editOnTelegram(
  account: SocialAccount,
  platformPostId: string,
  text: string,
  hasMedia: boolean,
): Promise<void> {
  const [first] = decodeMessageIds(platformPostId);
  if (!first) throw new Error(`Telegram edit failed (400): not a message id: ${platformPostId}`);
  try {
    await callTelegram(
      hasMedia ? 'editMessageCaption' : 'editMessageText',
      hasMedia
        ? { chat_id: account.accountId, message_id: first, caption: text }
        : { chat_id: account.accountId, message_id: first, text },
    );
  } catch (error) {
    // Unchanged text is not a failure: the post already reads this way.
    if (error instanceof TelegramApiError && error.description.toLowerCase().includes('message is not modified')) return;
    throw error;
  }
}
