import type { SocialAccount } from '@/types/database';

/**
 * Which connection, if any, the user needs to hear about right now.
 *
 * Split out of the banner component so the ranking is testable without a DOM.
 * The order is the whole point of the feature: with three broken accounts the
 * banner names one, and naming the wrong one sends the user to fix something
 * that still works while the failing account keeps failing.
 */

/** The three states in which an account will stop publishing, or already has. */
const UNHEALTHY = new Set(['expiring_soon', 'expired', 'needs_reconnection']);

/**
 * Threads' reauth endpoint refuses in place — its token exchange can't be
 * replayed, so `api/socials/[accountId]/reauthenticate` returns 400 and tells
 * the user to disconnect and reconnect. Offering a Reconnect button for it
 * would hand out a guaranteed failure.
 */
const NO_IN_PLACE_REAUTH = new Set(['threads']);

export type AttentionKind = 'expiring' | 'expired' | 'needsReconnection';

export interface Attention {
  account: SocialAccount;
  kind: AttentionKind;
  /** Whole days until the token expires; null when unknown or already past. */
  days: number | null;
  /** How many OTHER accounts are also unhealthy. */
  others: number;
  /** False when the only fix is disconnect + reconnect. */
  canReauthInPlace: boolean;
}

export function daysUntil(expiresAt: Date | undefined, now = Date.now()): number | null {
  if (!expiresAt) return null;
  const ms = expiresAt.getTime() - now;
  if (Number.isNaN(ms)) return null;
  return Math.ceil(ms / 86_400_000);
}

export function isUnhealthy(account: SocialAccount): boolean {
  return UNHEALTHY.has(account.tokenHealthStatus ?? '');
}

/**
 * Lower sorts first. Anything already broken outranks anything merely
 * expiring, and among the expiring the soonest wins. An `expiring_soon` with
 * no usable date sorts as if it expires today rather than last — the status
 * is the authority and the date only refines it.
 */
function urgency(account: SocialAccount, now: number): number {
  if (account.tokenHealthStatus !== 'expiring_soon') return -1;
  const days = daysUntil(account.expiresAt, now);
  return days !== null && days > 0 ? Math.min(days, 999) : 0;
}

/** Null when every connection is fine, which is the common case. */
export function selectAttention(
  accounts: SocialAccount[],
  now = Date.now()
): Attention | null {
  const unhealthy = accounts.filter(isUnhealthy);
  if (unhealthy.length === 0) return null;

  const [worst] = [...unhealthy].sort((a, b) => urgency(a, now) - urgency(b, now));
  const status = worst.tokenHealthStatus;

  const kind: AttentionKind =
    status === 'expiring_soon' ? 'expiring' : status === 'expired' ? 'expired' : 'needsReconnection';

  return {
    account: worst,
    kind,
    days: kind === 'expiring' ? daysUntil(worst.expiresAt, now) : null,
    others: unhealthy.length - 1,
    canReauthInPlace: !NO_IN_PLACE_REAUTH.has(worst.platform),
  };
}
