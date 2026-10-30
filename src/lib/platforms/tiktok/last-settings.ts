import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import type { TikTokPostConfig } from './creator-info';

/**
 * The TikTok answers an account last posted with, kept on its
 * `social_accounts` doc as `tiktokLastSettings` so the next post can offer
 * them in one tap (`tiktokLastUsed` in `post-settings.ts`). Written by the
 * server only: when a chat or API send's settings pass (`dispatch-settings.ts`)
 * and when the publisher posts (every surface, the composer's included).
 */

export const TIKTOK_LAST_SETTINGS_FIELD = 'tiktokLastSettings';

const KEYS = ['privacyLevel', 'allowComments', 'allowDuet', 'allowStitch', 'brandedContent', 'brandOrganic', 'aiGenerated'] as const;

/** Best effort: a failed write only means the next post asks each choice. */
export async function rememberTikTokSettings(accountId: string, config: TikTokPostConfig): Promise<void> {
  if (!accountId || !config.privacyLevel) return;
  const saved: Record<string, unknown> = {};
  for (const key of KEYS) if (config[key] !== undefined) saved[key] = config[key];
  try {
    await getAdminDb()
      .collection('social_accounts')
      .doc(accountId)
      .update({ [TIKTOK_LAST_SETTINGS_FIELD]: { ...saved, savedAt: FieldValue.serverTimestamp() } });
  } catch (error) {
    // error-reporting: log-only — a convenience for the next post; it asks each choice without it.
    console.warn('[tiktok] could not remember last settings:', error instanceof Error ? error.message : error);
  }
}
