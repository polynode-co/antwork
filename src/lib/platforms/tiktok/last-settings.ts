import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import type { TikTokPostConfig } from './creator-info';
import type { TikTokMediaKind } from './post-settings';

/**
 * The TikTok answers an account last posted with, kept on its
 * `social_accounts` doc as `tiktokLastSettings` so the next post can offer
 * them in one tap (`tiktokLastUsed` in `post-settings.ts`). Written by the
 * server only: when a chat or API send's settings pass (`dispatch-settings.ts`)
 * and when the publisher posts (every surface, the composer's included).
 */

export const TIKTOK_LAST_SETTINGS_FIELD = 'tiktokLastSettings';

const KEYS = ['privacyLevel', 'allowComments', 'allowDuet', 'allowStitch', 'brandedContent', 'brandOrganic', 'aiGenerated'] as const;

/** Not asked on a photo post, so its answers leave the account's last ones for these alone. */
const VIDEO_ONLY_KEYS: ReadonlySet<string> = new Set(['allowDuet', 'allowStitch']);

/** Best effort: a failed write only means the next post asks each choice. */
export async function rememberTikTokSettings(accountId: string, config: TikTokPostConfig, mediaKind: TikTokMediaKind): Promise<void> {
  if (!accountId || !config.privacyLevel) return;
  const saved: Record<string, unknown> = { savedAt: FieldValue.serverTimestamp() };
  for (const key of KEYS) {
    if (config[key] !== undefined && !(mediaKind === 'photo' && VIDEO_ONLY_KEYS.has(key))) saved[key] = config[key];
  }
  try {
    await getAdminDb()
      .collection('social_accounts')
      .doc(accountId)
      .update(
        mediaKind === 'photo'
          ? Object.fromEntries(Object.entries(saved).map(([key, value]) => [`${TIKTOK_LAST_SETTINGS_FIELD}.${key}`, value]))
          : { [TIKTOK_LAST_SETTINGS_FIELD]: saved }
      );
  } catch (error) {
    // error-reporting: log-only — a convenience for the next post; it asks each choice without it.
    console.warn('[tiktok] could not remember last settings:', error instanceof Error ? error.message : error);
  }
}
