import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'

/**
 * The TikTok half of the Drafts tab's "Schedule into free slots" (#3053).
 *
 * A TikTok post cannot go out without the creator's own choices, and a draft
 * made in a chat usually has none. Scheduling a selection used to refuse each
 * of those drafts, and the only way through was opening every one in the
 * composer. The bar now asks once per TikTok account, in the composer's own
 * panel, and sends that answer with the batch, as a chat or the API does
 * (#3052). Nothing is chosen for the person: no privacy level, no interaction.
 */

/** What these helpers read of a draft. */
export interface BulkTikTokDraft {
  platform?: string | null
  accountId?: string | null
  platformMetadata?: Record<string, unknown> | null
}

/** Whether the draft already holds TikTok settings chosen for it (in the composer). */
function hasOwnSettings(draft: BulkTikTokDraft): boolean {
  const entry = draft.accountId ? draft.platformMetadata?.[draft.accountId] : undefined
  if (!entry || typeof entry !== 'object') return false
  // Sent to the TikTok app to finish there: nothing else is chosen here.
  if ((entry as { sendToApp?: unknown }).sendToApp === true) return true
  const privacy = (entry as { privacyLevel?: unknown }).privacyLevel
  return typeof privacy === 'string' && privacy.length > 0
}

/**
 * The TikTok accounts the selection needs an answer for, each with how many
 * of its drafts have no settings of their own, in the order first met.
 */
export function tiktokAccountsNeedingSettings(drafts: readonly BulkTikTokDraft[]): Array<{ accountId: string; drafts: number }> {
  const counts = new Map<string, number>()
  for (const draft of drafts) {
    if ((draft.platform ?? '').toLowerCase() !== 'tiktok' || !draft.accountId || hasOwnSettings(draft)) continue
    counts.set(draft.accountId, (counts.get(draft.accountId) ?? 0) + 1)
  }
  return [...counts].map(([accountId, n]) => ({ accountId, drafts: n }))
}

/**
 * An account's answer is complete once who can see the post is chosen, and it
 * is not branded content kept private; or once it goes to the TikTok app to
 * finish there, where TikTok asks the rest.
 */
export function tiktokAnswerComplete(config: TikTokPostConfig | undefined): boolean {
  if (config?.sendToApp === true) return true
  if (!config?.privacyLevel) return false
  return !(config.brandedContent === true && config.privacyLevel === 'SELF_ONLY')
}

/**
 * `tiktokSettings` for the backlog route: the complete answers, keyed by
 * account, each marked `userConsented` because this is built only when the
 * person presses Schedule under the consent copy. An account with no complete
 * answer is left out, and its drafts are refused as before.
 */
export function tiktokBatchAnswer(
  accountIds: readonly string[],
  configs: Record<string, TikTokPostConfig | undefined>,
): Record<string, TikTokPostConfig & { userConsented: true }> {
  const answer: Record<string, TikTokPostConfig & { userConsented: true }> = {}
  for (const accountId of accountIds) {
    const config = configs[accountId]
    if (config && tiktokAnswerComplete(config)) answer[accountId] = { ...config, userConsented: true }
  }
  return answer
}
