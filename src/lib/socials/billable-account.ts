/**
 * Is this account document one the user is paying for?
 *
 * THE ONE DEFINITION, and it lives here — in a module that imports NOTHING —
 * so the browser can ask the same question the server does. `account-billing.ts`
 * pulls in `firebase-admin`, which cannot be bundled into a client component,
 * and the picker needs this to price a selection honestly: it was counting
 * `isActive` accounts, so a paid account whose token had died did not count,
 * and the quote it showed was lower than the invoice.
 *
 * The two legs mirror the two queries in `countBillableAccounts`:
 *
 *   A. `billingState === 'billable'` — a migrated account, INCLUDING one whose
 *      token has died. `isActive` goes false from ~11 publisher and token
 *      modules when a platform stops accepting a token; that must not vacate a
 *      paid slot.
 *   B. no `billingState` at all AND `isActive` — an unmigrated document.
 *
 * Everything else is NOT billable: `released`, `abandoned`, `pending_payment`,
 * and a legacy document that is inactive.
 */
export function isBillableAccount(
  data: { billingState?: unknown; isActive?: unknown } | undefined | null
): boolean {
  if (!data) return false;
  const state = data.billingState as string | undefined;
  if (state === undefined) return data.isActive === true;
  return state === 'billable';
}

/** Paused above the Free/Pro plan's account limit (`pausedAccountBillingFields`). */
export function isPausedAccount(data: { billingState?: unknown } | undefined | null): boolean {
  return data?.billingState === 'paused';
}

/** Whether the account was already given back: disconnected by its user, or parked on a checkout never completed. */
export function isGivenBackAccount(data: { billingState?: unknown } | undefined | null): boolean {
  return data?.billingState === 'released' || data?.billingState === 'abandoned';
}

/** Whether the account is parked on a checkout that has not completed (`pendingAccountBillingFields`). */
export function isPendingPaymentAccount(data: { billingState?: unknown } | undefined | null): boolean {
  return data?.billingState === 'pending_payment';
}
