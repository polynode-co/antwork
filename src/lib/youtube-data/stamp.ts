import { FieldValue, Timestamp } from 'firebase-admin/firestore';

/**
 * When a channel's stored YouTube data must go.
 *
 * YouTube's API policies give seven calendar days from the event. The event
 * writes a stamp on the `social_accounts` document, in the same write as the
 * event itself, and `sweepYouTubeDeletions` acts on it. The stamp stays until
 * the deletion finished, so a failed one is tried again on the next run.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long a reconnect can still bring the channel back with its statistics.
 * Short enough to leave days of retries inside the seven. The tokens do not
 * wait for it: a disconnect deletes them in the same write.
 */
export const DELETION_GRACE_DAYS = 3;
export const DELETION_GRACE_MS = DELETION_GRACE_DAYS * DAY_MS;

/** A day inside the seven, because a revocation is noticed up to a day late. */
export const DELETION_LIMIT_MS = 6 * DAY_MS;

/** Weakest first: a later event never replaces a stronger one. */
const REASONS = ['revoked', 'disconnected', 'workspace_deleted', 'deletion_request', 'account_deleted'] as const;
export type YouTubeDeletionReason = (typeof REASONS)[number];

type AccountData = Record<string, unknown> | undefined | null;

export function millisOf(value: unknown): number | null {
  const millis = (value as { toMillis?: () => number } | null | undefined)?.toMillis?.();
  return typeof millis === 'number' ? millis : null;
}

/** Whether the person asked for the data to go, so a reconnect does not call it off. */
export function isErasureReason(reason: unknown): boolean {
  return reason === 'deletion_request' || reason === 'account_deleted';
}

/**
 * The fields that schedule the deletion, to spread into the event's own write.
 * Empty for another network, and for a channel whose data is already gone.
 * A repeated event never moves the date back.
 */
export function youtubeDeletionStamp(
  account: AccountData,
  reason: YouTubeDeletionReason,
  opts: { now?: number; immediate?: boolean } = {},
): Record<string, unknown> {
  if (account?.platform !== 'youtube' || account.youtubeDataDeletedAt) return {};
  const now = opts.now ?? Date.now();
  const after = now + (opts.immediate ? 0 : DELETION_GRACE_MS);
  const stored = account.youtubeDataDeleteReason as YouTubeDeletionReason | undefined;
  const strongest = stored && REASONS.indexOf(stored) > REASONS.indexOf(reason) ? stored : reason;
  return {
    youtubeDataDeleteAfter: Timestamp.fromMillis(Math.min(after, millisOf(account.youtubeDataDeleteAfter) ?? after)),
    youtubeDataDeleteBy: account.youtubeDataDeleteBy ?? Timestamp.fromMillis(now + DELETION_LIMIT_MS),
    youtubeDataDeleteReason: strongest,
  };
}

/** Calls the deletion off. */
export function clearedYouTubeDeletion(): Record<string, unknown> {
  return {
    youtubeDataDeleteAfter: FieldValue.delete(),
    youtubeDataDeleteBy: FieldValue.delete(),
    youtubeDataDeleteReason: FieldValue.delete(),
  };
}

/**
 * The fields a reconnect of an existing document adds. The channel is
 * authorised again, so a deletion pending from a disconnect or a revocation is
 * off; one the person asked for still happens.
 */
export function reconnectedYouTubeFields(account: AccountData): Record<string, unknown> {
  return {
    youtubeDataDeletedAt: FieldValue.delete(),
    ...(isErasureReason(account?.youtubeDataDeleteReason) ? {} : clearedYouTubeDeletion()),
  };
}
