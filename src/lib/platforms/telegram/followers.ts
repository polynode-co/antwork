import type { SocialAccount } from '@/types/database';
import { asCount, measuredFollowers, unavailableFollowers, type FollowerReading } from '../common/followers';
import { TelegramApiError, callTelegram } from './api';

/** `getChatMemberCount`: a channel's subscriber count, read by Antwork's bot. */
export async function fetchTelegramFollowers(account: SocialAccount): Promise<FollowerReading> {
  try {
    const count = asCount(await callTelegram<number>('getChatMemberCount', { chat_id: account.accountId }));
    return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
  } catch (error) {
    // error-reporting: log-only — an unreadable count is a reading, not a defect
    if (error instanceof TelegramApiError) {
      if (error.code === 429) return unavailableFollowers('unreadable', 'rate_limited');
      if (error.code === 400 || error.code === 403) return unavailableFollowers('unreadable', 'forbidden');
    }
    return unavailableFollowers('unreadable', 'platform_error');
  }
}
