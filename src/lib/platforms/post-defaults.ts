/**
 * Per-account "last used" post settings.
 *
 * Some settings are properties of the account more than of the post: the
 * Pinterest board an account pins to, a YouTube channel's visibility, category
 * and made-for-kids answer. Asking for them on every post is friction, so the
 * values of an account's last PUBLISHED post are kept on its `social_accounts`
 * doc as `postDefaults` and pre-fill the next post — in the composer and in
 * MCP's `create_post` (`agent-service/app/mcp/post_defaults.py`, same keys).
 *
 * Deliberately NOT here:
 * - TikTok anything. Its guidelines require the audience to be chosen per
 *   post with no preselection, and every interaction to start unchecked.
 *   Remembering them is preselecting them.
 * - Content decisions (Instagram feed vs story, titles, descriptions).
 */
import { getAdminDb } from '@/lib/firebase-admin'

export const STICKY_POST_SETTINGS: Record<string, readonly string[]> = {
  pinterest: ['boardId'],
  youtube: ['privacyStatus', 'categoryId', 'madeForKids'],
}

export type PostDefaults = Record<string, string | boolean>

/** The sticky subset of one account's post metadata, or null if none. */
export function pickPostDefaults(
  platform: string,
  metadata: Record<string, unknown> | undefined | null,
): PostDefaults | null {
  const keys = STICKY_POST_SETTINGS[platform.toLowerCase()]
  if (!keys || !metadata) return null
  const picked: PostDefaults = {}
  for (const key of keys) {
    const value = metadata[key]
    if (typeof value === 'string' ? value !== '' : typeof value === 'boolean') {
      picked[key] = value as string | boolean
    }
  }
  return Object.keys(picked).length ? picked : null
}

/**
 * Record a published post's sticky settings on its account. Best effort: the
 * post is already out, and a missed write only means the next post is not
 * pre-filled.
 */
export async function rememberPostDefaults(
  accountId: string | undefined | null,
  platform: string,
  metadata: Record<string, unknown> | undefined | null,
): Promise<void> {
  const picked = accountId ? pickPostDefaults(platform, metadata) : null
  if (!accountId || !picked) return
  try {
    // Merged key by key, so a post that left one setting unset does not wipe
    // the remembered value of another.
    const update: Record<string, string | boolean> = {}
    for (const [key, value] of Object.entries(picked)) update[`postDefaults.${key}`] = value
    await getAdminDb().collection('social_accounts').doc(accountId).update(update)
  } catch (error) {
    // error-reporting: log-only — best-effort pre-fill, recovers on the next publish.
    console.warn(
      '[post-defaults] could not record settings:',
      error instanceof Error ? error.message : error,
    )
  }
}
