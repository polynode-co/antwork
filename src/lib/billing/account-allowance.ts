import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';

/**
 * How many connected accounts a user gets before per-account billing starts.
 *
 * `FREE_ACCOUNT_ALLOWANCE` is the default and, until this existed, the only
 * answer. Its own comment says the number "is a product lever that will change
 * — promotions, partner deals, grandfathering", which is a per-user statement
 * a module constant cannot make. This is that lever: the constant is still the
 * default, and a user document may name a different number.
 *
 * `null` means unlimited, and is how an account is comped. Deliberately a
 * distinct value rather than a large number: `Infinity` does not survive JSON,
 * and a big integer still charges the moment someone crosses it.
 *
 * This module is pure so the browser can share it. The Firestore read lives in
 * `account-allowance-server.ts`; importing that from a component pulls the
 * admin SDK into the client bundle and fails the build.
 *
 * Read the allowance through these helpers everywhere. Importing
 * `FREE_ACCOUNT_ALLOWANCE` directly for a limit or price decision is what
 * `account-allowance.test.ts` fails on: the number is consumed in seven places
 * and a call site left on the default disagrees with the rest silently. The
 * two shapes that takes are the app saying an account is free while Stripe
 * invoices for it, and the UI showing a paywall the server already waved
 * through.
 */
export type AccountAllowance = number | null;

/**
 * The stored value as an allowance.
 *
 * Falls back to the DEFAULT, never to unlimited, for the reason
 * `getBillingModel` falls back to `legacy`: a value we could not read must not
 * give product away. That covers a missing field and anything that is not a
 * non-negative finite number.
 *
 * `null` is the one non-number honoured, because it is the comp. It has to be
 * written deliberately — an absent field reads as `undefined`, not `null`, so
 * "no field" and "explicitly unlimited" stay distinguishable.
 */
export function normalizeAccountAllowance(value: unknown): AccountAllowance {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return FREE_ACCOUNT_ALLOWANCE;
  }
  return Math.floor(value);
}

/** What Stripe should be billing for, given what is connected. */
export function billableQuantity(accounts: number, allowance: AccountAllowance): number {
  if (allowance === null) return 0;
  return Math.max(0, accounts - allowance);
}

/**
 * Whether this user is past the point where accounts cost money.
 *
 * The `is_paying` property on several analytics events. An unlimited allowance
 * is never paying, which is the point of comping one: a comped account counted
 * as a payer corrupts the only number saying how many real payers there are.
 */
export function isPayingForAccounts(accounts: number, allowance: AccountAllowance): boolean {
  return billableQuantity(accounts, allowance) > 0;
}

/**
 * How many of the next N accounts are still inside the allowance.
 *
 * `Infinity` when unlimited, so a caller can subtract from it and still get a
 * sane answer without special-casing the comp.
 */
export function includedRemaining(paidAccounts: number, allowance: AccountAllowance): number {
  if (allowance === null) return Infinity;
  return Math.max(0, allowance - paidAccounts);
}

/**
 * How many of a picker selection would be charged as new seats.
 *
 * An account already counted as billable does not take a new seat: reconnecting
 * it is free, which is what `reconnectRequiresPayment` decides on the server.
 * The picker has to agree, because on a reauth the accounts route leaves the
 * account being reconnected out of `connectedAccountIds` so it can be ticked,
 * and counting every ticked row then priced it. On 2026-10-12 a user at his two
 * free accounts reconnected his own LinkedIn profile and was shown "Continue
 * to payment" for a reconnect the server never billed.
 */
export function newSeatsInSelection(
  selectedIds: Iterable<string>,
  billableIds: ReadonlySet<string>,
  remaining: number
): number {
  let fresh = 0;
  for (const id of selectedIds) {
    if (!billableIds.has(id)) fresh += 1;
  }
  return Math.max(0, fresh - remaining);
}
