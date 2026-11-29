import type { SocialAccount } from '@/types/database';
import { refreshTokenDeadline } from '@/lib/socials/refresh-token-ceiling';
import { platformHold } from '@/lib/socials/platform-hold';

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
 * The states in which an account CANNOT publish right now.
 *
 * Deliberately a different set from `UNHEALTHY`, and the difference is
 * `expiring_soon` — which means the token still works and will need attention
 * later. Worth a banner; not a reason to refuse a post.
 *
 * Conflating the two cost a real post. On 2026-08-31 a scheduled LinkedIn post
 * was refused with `account_unhealthy` on a token valid for another 24.7 days,
 * because three separate gates tested `=== 'healthy'` rather than asking
 * whether anything was actually broken. Instagram made it worse: its
 * `expiring_soon` threshold is 30 days against a 60-day token, so a healthy
 * account is badged expiring — and was therefore unpublishable — for half of
 * every cycle.
 */
const CANNOT_PUBLISH = new Set(['expired', 'needs_reconnection']);

const HOLD_ATTENTION = {
  instagram_checkpoint: 'instagramCheckpoint',
  threads_checkpoint: 'threadsCheckpoint',
  facebook_checkpoint: 'facebookCheckpoint',
  instagram_action_blocked: 'instagramBlocked',
  instagram_account_restricted: 'instagramRestricted',
  x_account_restricted: 'xRestricted',
  pinterest_app_access: 'pinterestAppAccess',
} as const satisfies Record<import('@/lib/socials/platform-hold').PlatformHoldKind, string>

export type AttentionKind =
  | 'expiring'
  | 'expired'
  | 'needsReconnection'
  | 'instagramCheckpoint'
  | 'threadsCheckpoint'
  | 'facebookCheckpoint'
  | 'instagramBlocked'
  | 'instagramRestricted'
  | 'xRestricted'
  | 'pinterestAppAccess';

export interface Attention {
  account: SocialAccount;
  kind: AttentionKind;
  /** Whole days until the token expires; null when unknown or already past. */
  days: number | null;
  /** How many OTHER accounts are also unhealthy. */
  others: number;
}

export function daysUntil(expiresAt: Date | undefined, now = Date.now()): number | null {
  if (!expiresAt) return null;
  const ms = expiresAt.getTime() - now;
  if (Number.isNaN(ms)) return null;
  return Math.ceil(ms / 86_400_000);
}

/**
 * The date an `expiring_soon` account actually stops working: the access
 * token, or the refresh token's one-year deadline when that comes first.
 *
 * LinkedIn and Pinterest can be `expiring_soon` because the deadline is close
 * while `expiresAt` (the access token, renewed nightly) is weeks out. Counting
 * from `expiresAt` then told the user the wrong day.
 */
export function connectionExpiry(account: SocialAccount): Date | undefined {
  const toDate = (v: unknown): Date | undefined => {
    if (!v) return undefined;
    if (v instanceof Date) return v;
    if (typeof v === 'object' && 'toDate' in v && typeof v.toDate === 'function') return v.toDate();
    const d = new Date(v as string | number);
    return Number.isNaN(d.getTime()) ? undefined : d;
  };
  const access = toDate(account.expiresAt);
  const deadline = refreshTokenDeadline({
    platform: account.platform,
    expiresAt: access,
    refreshTokenExpiresAt: toDate(account.refreshTokenExpiresAt),
  }) ?? undefined;
  if (!access) return deadline;
  if (!deadline) return access;
  return deadline < access ? deadline : access;
}

export function isUnhealthy(account: SocialAccount): boolean {
  return UNHEALTHY.has(account.tokenHealthStatus ?? '');
}

/**
 * Can this account's token publish right now?
 *
 * Takes the status rather than the account so the publish route can call it
 * with whatever shape it loaded. An absent status means healthy: that is what
 * every gate already assumed, and an account connected before the field existed
 * must not become unpublishable because of it.
 */
export function tokenCanPublish(tokenHealthStatus: string | undefined | null): boolean {
  return !CANNOT_PUBLISH.has(tokenHealthStatus ?? '');
}

/**
 * Lower sorts first. Anything already broken outranks anything merely
 * expiring, and among the expiring the soonest wins. An `expiring_soon` with
 * no usable date sorts as if it expires today rather than last — the status
 * is the authority and the date only refines it.
 */
function urgency(account: SocialAccount, now: number): number {
  if (account.tokenHealthStatus !== 'expiring_soon') return -1;
  const days = daysUntil(connectionExpiry(account), now);
  return days !== null && days > 0 ? Math.min(days, 999) : 0;
}

/** Null when every connection is fine, which is the common case. */
export function selectAttention(
  accounts: SocialAccount[],
  now = Date.now()
): Attention | null {
  const unhealthy = accounts.filter(isUnhealthy);
  // A platform holding a working connection (`platform-hold.ts`): after a dead
  // token, before one that is only expiring, since its posts fail now.
  const held = accounts.filter((a) => !isUnhealthy(a) && platformHold(a, now));
  const broken = unhealthy.some((a) => a.tokenHealthStatus !== 'expiring_soon');
  if (!broken && held.length) {
    const [account] = held;
    return {
      account,
      kind: HOLD_ATTENTION[platformHold(account, now)!.kind],
      days: null,
      others: held.length - 1 + unhealthy.length,
    };
  }
  if (unhealthy.length === 0) return null;

  const [worst] = [...unhealthy].sort((a, b) => urgency(a, now) - urgency(b, now));
  const status = worst.tokenHealthStatus;

  const kind: AttentionKind =
    status === 'expiring_soon' ? 'expiring' : status === 'expired' ? 'expired' : 'needsReconnection';

  return {
    account: worst,
    kind,
    days: kind === 'expiring' ? daysUntil(connectionExpiry(worst), now) : null,
    others: unhealthy.length - 1 + held.length,
  };
}

/**
 * Why one account cannot publish right now, or null when it can: a dead token
 * or a platform hold. Connections' "Needs you" rows are the accounts with a
 * kind here. An `expiring_soon` token still publishes, so it stays a row in
 * "Posting" with its date in the status column.
 */
export function blockedKind(account: SocialAccount, now = Date.now()): Exclude<AttentionKind, 'expiring'> | null {
  if (account.tokenHealthStatus === 'expired') return 'expired';
  if (account.tokenHealthStatus === 'needs_reconnection') return 'needsReconnection';
  const hold = platformHold(account, now);
  return hold ? HOLD_ATTENTION[hold.kind] : null;
}
