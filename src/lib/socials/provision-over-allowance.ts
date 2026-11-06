import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import {
  createAccountCheckoutSession,
  getLiveAccountSubscription,
  syncAccountQuantity,
} from '@/lib/billing/account-subscription';
import {
  isBillableAccount,
  newAccountBillingFields,
  pendingAccountBillingFields,
} from '@/lib/socials/account-billing';
import { captureSocialConnected, captureSocialConnectFailed } from '@/lib/social-connect-analytics';
import type { InstagramLoginType } from '@/lib/socials/instagram-login-type';
import {
  captureAccountBillingActivated,
  type AccountCheckoutTrigger,
} from '@/lib/billing-analytics';
import {
  isAccountPaymentRequired,
  accountLimitErrorCode,
  checkSocialAccountLimit,
  countBillableAccounts,
  countPendingAccounts,
} from '@/lib/quota-helpers';
import { billableQuantity, includedRemaining } from '@/lib/billing/account-allowance';
import { getAccountAllowance } from '@/lib/billing/account-allowance-server';
import { classifyAccountLimitError } from '@/lib/socials/account-limit-outcome';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * `newAccountBillingFields()`, minus the `firstConnectedAt` a reconnect must
 * not overwrite.
 *
 * The field means "when this account first arrived", and every platform already
 * rewrites `connectedAt` to mean "last connected". Stamping today's date on a
 * document from May would collapse the only distinction between them. It is
 * still written when the document does not carry one — a legacy row that
 * predates the field — because a missing date is worse than a late one.
 */
async function billingFieldsFor(
  ref: FirebaseFirestore.DocumentReference,
  existingAccountId: string | undefined,
  base: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const fields: Record<string, unknown> = { ...base };
  if (!existingAccountId) return fields;
  const existing = await ref.get();
  if (existing.data()?.firstConnectedAt !== undefined) {
    delete fields.firstConnectedAt;
  }
  return fields;
}

/**
 * The user has gone past their included accounts and is billed per account, so
 * this connection is a purchase rather than a refusal.
 *
 * TWO OUTCOMES, and picking between them is the whole point of this function:
 *
 *  - A card is already on file. Connect the account immediately, adjust the
 *    subscription quantity in the background, and send the user back to the
 *    connections page. No Checkout, no form, no interruption. THIS is the
 *    frictionless property the pricing model was sold on, and its absence was a
 *    real defect: every connection past the allowance opened a fresh Checkout,
 *    so one more account created a SECOND subscription beside the first and
 *    billed the user twice.
 *  - No card yet. Park the account in `pending_payment` and send the user back
 *    to the connections page, where `PaywallDialog` asks: pay for it (Checkout,
 *    via `resume-checkout`), swap it for an account they already have, or
 *    leave it for later.
 *
 * The pending document is written NOW rather than parked in `oauth_sessions`,
 * whose ten-minute TTL a user deciding what to do will blow straight through.
 * `accountUsable` excludes `pending_payment`, so nothing can publish from it
 * while it waits, and `cron/billing-reconcile` sweeps it after 48h.
 */
export async function provisionPaidAccount(input: {
  userId: string;
  workspaceId: string;
  platform: string;
  accountFields: Record<string, unknown>;
  /**
   * A reconnect: write onto THIS document instead of adding one.
   *
   * Set by `gateReconnect` when the user is putting a document that is not
   * currently billable — released, abandoned, still pending, or a dormant
   * legacy row — back into the billable set. That is an addition, and it must
   * cost what an addition costs, but it must land on the existing id: posts,
   * schedules, metrics and `selectedSocialAccounts` all reference it, and a
   * fresh document would orphan every one of them.
   */
  existingAccountId?: string;
  /** Instagram only: which Meta flow's callback this is, for the connect events. */
  loginType?: InstagramLoginType;
}): Promise<NextResponse> {
  const connectionsUrl = `${process.env.APP_URL}/workspace/${input.workspaceId}/connections`;
  const refuse = async (reason: string, errorCode: string) => {
    await captureSocialConnectFailed({
      userId: input.userId,
      workspaceId: input.workspaceId,
      platform: input.platform,
      reason,
      loginType: input.loginType,
    });
    return NextResponse.redirect(`${connectionsUrl}?error=${errorCode}`);
  };

  // The connect itself, on both branches below. Every single-account callback
  // returns this function's response untouched, so its own
  // `captureSocialConnected` never runs: until 2026-10-23 a connect past the
  // allowance fired no `social_account_connected`, left its connect attempt
  // open for the 30-minute sweep to call abandoned, and could send the
  // "finish connecting" email to someone who had just paid. A parked account
  // counts too, as it already does in the pickers: the platform said yes, and
  // what happens at the paywall is the billing funnel's to record. Never a
  // reconnect: this only runs for an account that is not already paid for,
  // which `gateReconnect` treats as an addition.
  const connected = () =>
    captureSocialConnected({
      userId: input.userId,
      workspaceId: input.workspaceId,
      platform: input.platform,
      isReconnect: false,
      via: 'oauth_callback',
      loginType: input.loginType,
    });

  const adminDb = getAdminDb();

  // Does this user already have a subscription we can simply add a seat to?
  // Throws rather than returning null if Stripe is unreachable, and the catch
  // refuses the connection — routing an uncertain answer into Checkout is what
  // mints the duplicate subscription.
  let live;
  try {
    live = await getLiveAccountSubscription(input.userId);
  } catch (error) {
    await reportServerError(error, 'billing.connect_subscription_lookup', {
      distinctId: input.userId,
    });
    return refuse('account_subscription_lookup_failed', 'account_billing_unavailable');
  }

  if (live) {
    const ref = input.existingAccountId
      ? adminDb.collection('social_accounts').doc(input.existingAccountId)
      : adminDb.collection('social_accounts').doc();
    // `set(merge: true)` covers both: it creates the document when the id is
    // one we just minted, and it updates in place on a reconnect without
    // discarding what a reconnect payload does not carry (voice sync stamps,
    // cached metrics, the original `firstConnectedAt`).
    await ref.set(
      {
        ...input.accountFields,
        ownerId: input.userId,
        workspaceId: input.workspaceId,
        platform: input.platform,
        isActive: true,
        connectedAt: Timestamp.now(),
        billableSince: Timestamp.now(),
        ...(await billingFieldsFor(ref, input.existingAccountId, newAccountBillingFields())),
      },
      { merge: true }
    );
    await connected();

    let billable: number | undefined;
    try {
      billable = (await syncAccountQuantity(input.userId)).billable;
    } catch (error) {
      // The account stays connected. Tearing down a working connection because
      // the bill did not move is the wrong trade — `cron/billing-reconcile`
      // recounts Firestore nightly and repairs the quantity with no
      // back-charge, and until then the error is loud because the gap is
      // revenue.
      await reportServerError(error, 'billing.quantity_sync_on_connect', {
        distinctId: input.userId,
        properties: { accountId: ref.id, platform: input.platform },
      });
    }

    // THE SILENT PURCHASE, and the reason it needs an event of its own: the
    // user was just charged and nothing about this request says so. It returns
    // the same redirect as a free-tier connect, and in Stripe it is a bare
    // quantity bump indistinguishable from the nightly reconcile repair.
    //
    // Emitted even when the sync above threw. The account IS billable — the
    // write happened — and the seat is what the reconciler will charge for
    // tonight. Suppressing the event would lose the purchase entirely rather
    // than lose one property of it.
    await captureAccountBillingActivated({
      userId: input.userId,
      via: 'existing_subscription',
      trigger: 'oauth_callback',
      platforms: [input.platform],
      accountsActivated: 1,
      billableAccounts: billable ?? 0,
      isFirstPayment: false,
      isPayment: true,
    });

    return NextResponse.redirect(`${connectionsUrl}?success=account_added_to_subscription`);
  }

  // Only the checkout branch needs this. Looked up here rather than threaded
  // through eleven OAuth callbacks, none of which carry it: they authenticate
  // via the `state` blob, not a session. Deliberately AFTER the subscription
  // check — an emailless user doc is a known shape (MCP-first signups produced
  // them) and one that already has a card on file has no reason to be refused
  // for the sake of a checkout it will never see.
  const userEmail = (await adminDb.collection('users').doc(input.userId).get()).data()
    ?.email as string | undefined;
  if (!userEmail) {
    return refuse('account_checkout_no_email', 'account_billing_unavailable');
  }

  const ref = input.existingAccountId
    ? adminDb.collection('social_accounts').doc(input.existingAccountId)
    : adminDb.collection('social_accounts').doc();
  await ref.set(
    {
      ...input.accountFields,
      ownerId: input.userId,
      workspaceId: input.workspaceId,
      platform: input.platform,
      connectedAt: Timestamp.now(),
      ...(await billingFieldsFor(ref, input.existingAccountId, pendingAccountBillingFields())),
    },
    { merge: true }
  );
  await connected();

  // Back to Antwork, not on to Stripe. Going straight from the platform's
  // sign-in to a card form reads as an error: a user can redo the connect as
  // if it had failed, or swap an account out by hand to stay inside the
  // allowance. The connections page opens
  // `PaywallDialog` on `?paywall=`, which states the price and offers the
  // swap; its "add" button opens Checkout through `resume-checkout`.
  //
  // No session exists until then, so nothing here can fail on Stripe. A row
  // the user walks away from is swept by `cron/billing-reconcile` after 48h on
  // its `connectedAt`, the same as one whose checkout expired.
  const params = new URLSearchParams({ paywall: ref.id, platform: input.platform });
  return NextResponse.redirect(`${connectionsUrl}?${params.toString()}`);
}

/**
 * Stand in front of a reconnect and decide whether it is free.
 *
 * THE HOLE THIS CLOSES. Every OAuth callback matched an existing document by
 * `accountId` and, if it found one, updated it and skipped the allowance check
 * entirely — "reconnects update an existing doc and must not call this at all".
 * True for a live account. False for a document the user had disconnected, let
 * a checkout expire on, or never paid for: those are not in the billable set,
 * so putting them back is an ADDITION, and it was free. Disconnect a third
 * account and reconnect it and you kept it for nothing.
 *
 * The test is `isBillableAccount`, the same predicate `countBillableAccounts`
 * applies, because a reconnect is free exactly when the account is already
 * being paid for. That equivalence is the whole design: ask one question, in
 * one place, and the check and the write cannot disagree.
 *
 * A token that died does NOT make a reconnect payable. `isActive` goes false
 * from ~11 publisher and token modules while `billingState` stays `billable`,
 * so a reauth of a paid account still passes leg A and returns null here.
 *
 * @returns `null` when the caller should proceed with its own ordinary update —
 *   the account is already paid for, or there is room inside the allowance. A
 *   `NextResponse` when this function has handled the connection: it has either
 *   written the document itself and is redirecting to Checkout, or it is
 *   refusing. Callers MUST return it untouched and skip their own write.
 */
export async function gateReconnect(input: {
  userId: string;
  /** The member reconnecting, when not the owner. See `checkSocialAccountLimit`. */
  actorId?: string;
  workspaceId: string;
  platform: string;
  accountFields: Record<string, unknown>;
  existingAccountId: string;
  /** Instagram only: which Meta flow's callback this is, for the connect events. */
  loginType?: InstagramLoginType;
}): Promise<NextResponse | null> {
  const connectionsUrl = `${process.env.APP_URL}/workspace/${input.workspaceId}/connections`;

  let payable: boolean;
  try {
    payable = await reconnectRequiresPayment(input);
  } catch (error) {
    const outcome = classifyAccountLimitError(error);

    if (outcome.kind === 'refused') {
      // A product outcome, not a defect: a legacy-plan user at their limit, or
      // one past the self-serve ceiling. `accountLimitErrorCode` picks which.
      await captureSocialConnectFailed({
        userId: input.userId,
        workspaceId: input.workspaceId,
        platform: input.platform,
        reason: 'account_limit_reached',
        loginType: input.loginType,
      });
      return NextResponse.redirect(`${connectionsUrl}?error=${accountLimitErrorCode(error)}`);
    }

    // The check itself failed. Fail CLOSED — letting the reconnect through on
    // an unknown error is how the account goes free again, which is the bug
    // this function exists to fix — and report it, because it is one.
    await reportServerError(error, 'billing.reconnect_limit_check', {
      distinctId: input.userId,
      properties: { platform: input.platform },
    });
    return NextResponse.redirect(`${connectionsUrl}?error=account_billing_unavailable`);
  }

  // Free: already paid for, or there is room inside the allowance. The caller
  // writes the document as it always did.
  if (!payable) return null;

  return provisionPaidAccount({
    userId: input.userId,
    workspaceId: input.workspaceId,
    platform: input.platform,
    accountFields: input.accountFields,
    existingAccountId: input.existingAccountId,
    loginType: input.loginType,
  });
}

/**
 * The decision inside `gateReconnect`, without the responses.
 *
 * Split out for Threads, whose reconnect happens inside `saveThreadsAccount` —
 * a helper with no way to return a `NextResponse`. It throws through to the
 * route's outer catch instead, which already knows how to answer a refusal, so
 * this lets the limit error propagate rather than rendering it.
 *
 * @returns true when the reconnect is a purchase.
 * @throws whatever `checkSocialAccountLimit` throws, EXCEPT
 *   `AccountPaymentRequiredError`, which is the `true` return.
 */
export async function reconnectRequiresPayment(input: {
  userId: string;
  /** The member reconnecting, when not the owner. See `checkSocialAccountLimit`. */
  actorId?: string;
  existingAccountId: string;
  platform: string;
}): Promise<boolean> {
  const existing = await getAdminDb()
    .collection('social_accounts')
    .doc(input.existingAccountId)
    .get();

  // Already paid for: the ordinary case, a reauth after a token expiry, and
  // it must stay instant and free.
  if (isBillableAccount(existing.data())) return false;

  try {
    await checkSocialAccountLimit(input.userId, 1, input.platform, input.actorId);
    return false;
  } catch (error) {
    if (isAccountPaymentRequired(error)) return true;
    throw error;
  }
}

/**
 * Raised where the account payload is in scope, so a handler further out can
 * open a checkout without the payload having to travel through module state.
 *
 * Threads needs this: its limit check runs inside `saveThreadsAccount` and
 * propagates to the route's outer handler, which has no access to the account
 * being built. Stashing it in a module-scoped variable would be shared across
 * concurrent requests on the same instance — one user's connection could be
 * billed onto another's checkout.
 */
export class AccountCheckoutNeeded extends Error {
  readonly accountFields: Record<string, unknown>;
  /**
   * Set when the purchase is a RECONNECT: the document already exists and the
   * checkout must land on it rather than minting a second one. Absent for a
   * first connection, which has no document yet.
   */
  readonly existingAccountId?: string;

  constructor(accountFields: Record<string, unknown>, existingAccountId?: string) {
    super('This connection is beyond the included accounts and needs a payment method.');
    this.name = 'AccountCheckoutNeeded';
    this.accountFields = accountFields;
    this.existingAccountId = existingAccountId;
  }
}

/**
 * What a select page should do about a selection that crossed the allowance.
 *
 * A tri-state, not a nullable URL. The old `string | null` could not express
 * "already handled, no card needed", which is exactly the case that was
 * missing: a user with a subscription was sent to Checkout anyway and got a
 * second one.
 */
export type SelectionBillingOutcome =
  | { outcome: 'checkout'; url: string; sessionId: string }
  /** No card on file and `deferCheckout` was set: the caller sends the user to `PaywallDialog`. */
  | { outcome: 'paywall' }
  | { outcome: 'activated'; quantity: number | null }
  | { outcome: 'failed' };

/**
 * How many more accounts the user's allowance still covers.
 *
 * A batch connect (Facebook Pages, a LinkedIn profile plus its company page,
 * several YouTube channels) used to park EVERY addition the moment the batch
 * crossed the allowance, so the free slots it should have filled went unused
 * and the user got nothing without paying. On 2026-10-28 one user connected
 * three Pages as their very first accounts and landed on a card form with zero accounts live.
 * The pickers now fill
 * these slots first and park only what is left over.
 *
 * Zero when the count cannot be read: the safe direction parks the batch, which
 * is what happened before.
 */
export async function includedSlotsLeft(userId: string): Promise<number> {
  try {
    const [allowance, billable] = await Promise.all([
      getAccountAllowance(userId),
      countBillableAccounts(userId),
    ]);
    return includedRemaining(billable, allowance);
  } catch (error) {
    await reportServerError(error, 'billing.included_slots_lookup', { distinctId: userId });
    return 0;
  }
}

/**
 * Resolve a picker selection that goes past the included accounts.
 *
 * The accounts ARE parked by the caller before this runs. An earlier version
 * left them unwritten so the user re-picked after paying, which threw away a
 * deliberate selection to save a state the webhook already knows how to
 * activate. They are inert while pending: `accountUsable` excludes
 * `pending_payment`.
 *
 * With a card already on file this activates them here and now — the same
 * transition `activatePendingAccounts` performs on the webhook, because the
 * outcome is identical and only the trigger differs.
 */
export async function resolveSelectionBilling(input: {
  userId: string;
  workspaceId: string;
  platform: string;
  pendingAccountIds: string[];
  /**
   * Which user action got here. A picker selection and the "finish setup"
   * banner both land in this function, and they are different moments: one is
   * mid-connect, the other is someone returning to accounts they already
   * abandoned once. Required so the difference cannot be lost by accident.
   */
  trigger: AccountCheckoutTrigger;
  /**
   * Stop short of Stripe when there is no card on file and answer `paywall`, so
   * the caller lands the user on `PaywallDialog` (pay, swap, or later) rather
   * than a card form straight out of the platform's sign-in. Set by the
   * connect-time pickers; `resume-checkout` leaves it off, because it IS the
   * dialog's "add" button.
   */
  deferCheckout?: boolean;
}): Promise<SelectionBillingOutcome> {
  const adminDb = getAdminDb();

  // Nothing to bill: the user's allowance already covers every account,
  // pending ones included. Reached by a comped or partner account, and by
  // anyone whose allowance was raised while accounts sat parked from before —
  // there is a real one of those, the account that was pending when the comp
  // was granted. Stripe is not involved on this path at all: opening a
  // checkout would sell zero seats (`NothingToBillError`), and doing nothing
  // would leave the account stuck behind "Finish setup" forever.
  try {
    const allowance = await getAccountAllowance(input.userId);
    const [billable, pending] = await Promise.all([
      countBillableAccounts(input.userId),
      countPendingAccounts(input.userId),
    ]);
    if (billableQuantity(billable + pending, allowance) === 0) {
      await activatePendingSelection(adminDb, input.pendingAccountIds);
      await captureAccountBillingActivated({
        userId: input.userId,
        via: 'existing_subscription',
        trigger: input.trigger,
        platforms: [input.platform],
        accountsActivated: input.pendingAccountIds.length,
        billableAccounts: billable + input.pendingAccountIds.length,
        isFirstPayment: false,
        isPayment: false,
      });
      return { outcome: 'activated', quantity: null };
    }
  } catch (error) {
    // Fall through to the paid paths below rather than failing the connect.
    // Getting this wrong in the permissive direction would activate accounts
    // nobody paid for, so an unreadable allowance keeps the existing
    // behaviour: the account is parked and the user is asked to pay.
    await reportServerError(error, 'billing.selection_allowance_lookup', {
      distinctId: input.userId,
    });
  }

  let live;
  try {
    live = await getLiveAccountSubscription(input.userId);
  } catch (error) {
    await reportServerError(error, 'billing.selection_subscription_lookup', {
      distinctId: input.userId,
    });
    return { outcome: 'failed' };
  }

  if (live) {
    await activatePendingSelection(adminDb, input.pendingAccountIds);

    // The multi-account silent purchase. Same reasoning as the single-account
    // one in `provisionPaidAccount`: the accounts just became billable with no
    // checkout, and every caller answers with the ordinary 200 a free-tier
    // connect gets. Without this the whole path is invisible.
    const activated = async (billable: number | undefined) => {
      await captureAccountBillingActivated({
        userId: input.userId,
        via: 'existing_subscription',
        trigger: input.trigger,
        platforms: [input.platform],
        accountsActivated: input.pendingAccountIds.length,
        billableAccounts: billable ?? 0,
        isFirstPayment: false,
        isPayment: true,
      });
    };

    try {
      const result = await syncAccountQuantity(input.userId);
      await activated(result.billable);
      return {
        outcome: 'activated',
        quantity: result.changed ? result.to : (result.quantity ?? null),
      };
    } catch (error) {
      // Connected but possibly under-billed; `cron/billing-reconcile` repairs
      // it nightly. See the same trade in `provisionPaidAccount`.
      await reportServerError(error, 'billing.quantity_sync_on_selection', {
        distinctId: input.userId,
        properties: { platform: input.platform, count: input.pendingAccountIds.length },
      });
      await activated(undefined);
      return { outcome: 'activated', quantity: null };
    }
  }

  if (input.deferCheckout) return { outcome: 'paywall' };

  const userEmail = (await adminDb.collection('users').doc(input.userId).get()).data()?.email as
    | string
    | undefined;
  if (!userEmail) return { outcome: 'failed' };

  try {
    const { url, sessionId } = await createAccountCheckoutSession({
      userId: input.userId,
      userEmail,
      pendingAccountIds: input.pendingAccountIds,
      workspaceId: input.workspaceId,
      platform: input.platform,
      trigger: input.trigger,
    });
    return { outcome: 'checkout', url, sessionId };
  } catch (error) {
    await reportServerError(error, 'billing.selection_checkout_create', {
      distinctId: input.userId,
    });
    return { outcome: 'failed' };
  }
}

/**
 * Turn parked accounts into live ones.
 *
 * The same write whether the accounts were paid for or are covered by an
 * allowance — `activatePendingAccounts` on the webhook performs it too. Shared
 * so the three paths cannot drift on which fields a live account carries.
 */
async function activatePendingSelection(
  adminDb: FirebaseFirestore.Firestore,
  pendingAccountIds: string[]
): Promise<void> {
  await Promise.all(
    pendingAccountIds.map((id) =>
      adminDb.collection('social_accounts').doc(id).update({
        billingState: 'billable',
        isActive: true,
        billableSince: Timestamp.now(),
        pendingCheckoutSessionId: FieldValue.delete(),
        updatedAt: Timestamp.now(),
      })
    )
  );
}
