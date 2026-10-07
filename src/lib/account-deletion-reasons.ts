/**
 * Why someone deleted their account, asked once on the confirm step.
 *
 * Optional, one pick, plus free text for "other". Deletion had no event at all:
 * on 2026-10-07 a user disconnected both accounts and deleted theirs 15 hours
 * after signing up, and the only trace was autocapture clicks. Shared by the
 * settings dialog (which renders the options) and the route (which rejects
 * anything else), so the two cannot drift.
 */
export const DELETION_REASONS = [
  'not_useful',
  'missing_feature',
  'hard_to_use',
  'too_expensive',
  'switching_tool',
  'privacy',
  'just_testing',
  'other',
] as const

export type DeletionReason = (typeof DELETION_REASONS)[number]

/** Cap for the "other" free text. */
export const DELETION_REASON_OTHER_MAX = 300

/**
 * The reason, validated. Never throws and never blocks a deletion: anything
 * unrecognised is recorded as "no reason given", because refusing to delete an
 * account over a malformed survey answer would be the wrong trade.
 */
export function parseDeletionReason(input: unknown): {
  reason: DeletionReason | null
  reasonOther: string | null
} {
  const raw = (input ?? {}) as { reason?: unknown; reasonOther?: unknown }
  const reason =
    typeof raw.reason === 'string' && (DELETION_REASONS as readonly string[]).includes(raw.reason)
      ? (raw.reason as DeletionReason)
      : null
  // Kept only for "other", so text typed under another pick does not survive.
  const reasonOther =
    reason === 'other' && typeof raw.reasonOther === 'string'
      ? raw.reasonOther.trim().slice(0, DELETION_REASON_OTHER_MAX) || null
      : null
  return { reason, reasonOther }
}
