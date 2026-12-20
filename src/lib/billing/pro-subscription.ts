import Stripe from 'stripe';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { retryStripeCall } from '@/lib/stripe-retry';
import { reportServerError } from '@/lib/server-error-reporting';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { isBillableAccount, isPausedAccount } from '@/lib/socials/billable-account';
import { withoutDeletedWorkspaces } from '@/lib/socials/deleted-workspace-accounts';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import {
  pausedAccountBillingFields,
  unpausedAccountBillingFields,
} from '@/lib/socials/account-billing';
import { StripeCustomerService } from '@/services/stripe-customer-service';
import { partnerCodeField, partnerProps } from '@/lib/partners/partner-code';
import { getBillingModel } from './billing-model';
import { launchOffer } from './launch-offer';
import { HOLIDAY_OFFER_KIND, holidayOffer } from './holiday-offer';
import { stripeCancellationDetails, type CancelAnswer } from './cancel-reason';
import {
  TRIAL_END_MONTHLY_OFFER_KIND,
  TRIAL_END_OFFER_INTERVAL,
  TRIAL_END_OFFER_PLANS,
  TRIAL_END_YEARLY_OFFER_KIND,
  TRIAL_OFFER_REDEEMED_FIELD,
  isTrialEndOfferKind,
  type TrialEndMonthlyOffer,
  type TrialEndOfferKind,
} from './trial-end-offer';
import { resolveTrialEndMonthlyOffer, yearlyOfferNow } from './trial-end-offer-server';
import {
  PAID_PLAN_NAMES,
  PLANS,
  publicPlanId,
  activePersonalOffer,
  activeYearlyOffer,
  activeTrialEnd,
  billsExtraAccounts,
  hasPaidPro,
  isComped,
  isPaidPlan,
  isPlanDowngrade,
  onPlanBillingExtras,
  paidPlanOf,
  resolvePlanEntitlements,
  trialEnd,
  trialPlanOf,
  type PaidPlan,
  type YearlyOffer,
} from './entitlements';
import {
  getExtraAccountPriceId,
  getPlanPriceId,
  plansPriceKind,
  type ProInterval,
} from './plans-price-ids';
import { chargedCurrency, extraAccountPrice, planCurrencyOf, planPrice, type PlanCurrency } from './currency';
import { stripeSecretKey } from './billing-off';
import { daysPastDue, pastDueGraceLapsed } from './past-due';
import type { LinkPlacement } from './offer-placement';

/**
 * The paid subscription of the Free / Pro / Business / Scale / Agency plans (pricing
 * v2). One subscription per user, on one paid plan; switching plan swaps its
 * price rather than opening a second one.
 *
 * Stripe holds the truth; the user document mirrors what the app needs to
 * decide limits without a Stripe call (`proSubscriptionId`, `proStatus`,
 * `proPlan`, `proInterval`, `proCurrentPeriodEnd`). The no-card trial is not
 * here: it is a date on the user document (`proTrialEndsAt`) and never touches
 * Stripe.
 *
 * Every subscription made here carries `metadata.flow = PRO_PLAN_FLOW`, which is
 * how the webhook keeps it away from the legacy plan handlers.
 */
export const PRO_PLAN_FLOW = 'pro_plan';

/** Stripe statuses after which the subscription can never be live again. */
const ENDED_STATUSES = new Set(['canceled', 'incomplete_expired', 'unpaid']);

function stripeClient(): Stripe {
  const secretKey = stripeSecretKey();
  if (!secretKey) {
    throw new Error('STRIPE_SECRET_KEY is not configured');
  }
  return new Stripe(secretKey, { apiVersion: '2026-11-18.endive' });
}

export class AlreadyOnProError extends Error {
  constructor(userId: string) {
    super(`User ${userId} is already on that plan`);
    this.name = 'AlreadyOnProError';
  }
}

/**
 * A comped user (`compPlan`, or the unlimited comp) asked to buy a plan. A
 * comp is never billed, so nothing is sold over it; the billing page offers
 * no button for it, and this keeps a stale tab or a direct call from opening
 * a paid checkout silently.
 */
export class CompedPlanError extends Error {
  constructor(userId: string) {
    super(`User ${userId} is comped; there is nothing to buy`);
    this.name = 'CompedPlanError';
  }
}

/**
 * Accounts the user holds, oldest first: billable ones and ones paused by the
 * plan. Not those in a deleted workspace (`withoutDeletedWorkspaces`).
 */
export async function accountsByAge(userId: string) {
  const snapshot = await getAdminDb()
    .collection('social_accounts')
    .where('ownerId', '==', userId)
    .get();
  const docs = await withoutDeletedWorkspaces(userId, snapshot.docs);
  const age = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
    const data = doc.data();
    const stamp = (data.firstConnectedAt ?? data.connectedAt ?? data.createdAt) as
      | Timestamp
      | undefined;
    return stamp?.toMillis?.() ?? 0;
  };
  const sorted = [...docs].sort((a, b) => age(a) - age(b));
  return {
    live: sorted.filter((doc) => isBillableAccount(doc.data())),
    paused: sorted.filter((doc) => isPausedAccount(doc.data())),
  };
}

/** How far back an account's published posts count as using it (`accountsInKeepOrder`). */
export const ACCOUNT_USE_WINDOW_DAYS = 30;

/**
 * How much the owner uses an account: posts it published in the last
 * `ACCOUNT_USE_WINDOW_DAYS`, plus posts still scheduled on it. Two `count()`s,
 * on the daily cap's indexes (accountId, status, publishedAt) and (accountId,
 * status, workspaceId, scheduledFor DESC).
 */
async function accountUse(doc: FirebaseFirestore.QueryDocumentSnapshot, nowMs: number): Promise<number> {
  const posts = getAdminDb().collection('posts');
  const workspaceId = doc.data().workspaceId as string | undefined;
  const [published, queued] = await Promise.all([
    posts
      .where('accountId', '==', doc.id)
      .where('status', '==', 'published')
      .where('publishedAt', '>=', Timestamp.fromMillis(nowMs - ACCOUNT_USE_WINDOW_DAYS * 86_400_000))
      .count()
      .get(),
    workspaceId
      ? posts
          .where('accountId', '==', doc.id)
          .where('status', '==', 'scheduled')
          .where('workspaceId', '==', workspaceId)
          .where('scheduledFor', '>', Timestamp.fromMillis(nowMs))
          .orderBy('scheduledFor', 'desc')
          .count()
          .get()
      : null,
  ]);
  return published.data().count + (queued?.data().count ?? 0);
}

/**
 * The accounts in the order a plan keeps them: the most used first
 * (`accountUse`), oldest first among equals. A plan that holds `keep` keeps
 * the first `keep` live ones and restores paused ones from the front.
 *
 * Until 2026-11-14 this was age alone, and a trial that ended kept the two
 * accounts connected first at sign-up: one user kept a YouTube channel he
 * had never posted to and lost the Google Business profile his daily routine
 * posted to three times a day.
 *
 * Usage is read only when there is something to choose: more live accounts
 * than `keep`, or paused ones that could come back. `byUse` says whether it
 * decided anything (some account was used), which the emails name as the
 * reason.
 */
export async function accountsInKeepOrder(
  userId: string,
  keep: number,
  nowMs: number = Date.now()
): Promise<{
  live: FirebaseFirestore.QueryDocumentSnapshot[];
  paused: FirebaseFirestore.QueryDocumentSnapshot[];
  byUse: boolean;
}> {
  const { live, paused } = await accountsByAge(userId);
  if (live.length <= keep && paused.length === 0) return { live, paused, byUse: false };
  const uses = new Map<string, number>();
  await Promise.all([...live, ...paused].map(async (doc) => uses.set(doc.id, await accountUse(doc, nowMs))));
  // Stable, so equal use keeps the age order.
  const byUseDesc = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) =>
    [...docs].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0));
  return { live: byUseDesc(live), paused: byUseDesc(paused), byUse: [...uses.values()].some((n) => n > 0) };
}

/**
 * The accounts Free leaves paused: those already paused by the plan, and the
 * live ones past the first `keep`, in `enforcePlanAccountLimit`'s order
 * (`accountsInKeepOrder`). Before a drop that is what it would pause; after
 * it, what it paused.
 */
export async function accountIdsPausedOnFree(
  userId: string,
  keep: number = PLANS.free.accounts
): Promise<string[]> {
  const { live, paused } = await accountsInKeepOrder(userId, keep);
  return [...paused, ...live.slice(keep)].map((doc) => doc.id);
}

/** An account as the trial emails name it: "Instagram (brand.example)". */
function accountLabel(doc: FirebaseFirestore.QueryDocumentSnapshot): string {
  const data = doc.data();
  const name = [data.accountName, data.accountHandle].find((v) => typeof v === 'string' && v.trim()) as
    | string
    | undefined;
  // The account is a channel or a profile, not "YouTube Shorts" or "X (Twitter)".
  const id = String(data.platform ?? '');
  const platform = ({ youtube: 'YouTube', x: 'X' } as Record<string, string>)[id] ?? getPlatformDisplayName(id);
  return name ? `${platform} (${name.trim()})` : platform;
}

/** At most this many names in a list; the rest are "and 3 more". */
const LISTED_ACCOUNTS = 5;

/**
 * "A, B and C" in the email's language. Account names are the user's own
 * text and land in both the HTML and the plain-text email, so markup
 * characters are dropped rather than escaped (an entity would print as-is in
 * the text part).
 */
function listAccounts(labels: string[], locale: 'en' | 'es'): string {
  const shown = labels.slice(0, LISTED_ACCOUNTS);
  const rest = labels.length - shown.length;
  if (rest > 0) shown.push(locale === 'es' ? `${rest} más` : `${rest} more`);
  const and = locale === 'es' ? ' y ' : ' and ';
  const joined = shown.length > 1 ? `${shown.slice(0, -1).join(', ')}${and}${shown[shown.length - 1]}` : (shown[0] ?? '');
  return joined.replace(/[<>]/g, '');
}

/**
 * Which accounts Free keeps and which it pauses, by name, for the trial
 * emails: before the end what the drop would do, after it what it did. Both
 * are `accountsInKeepOrder`, so the notice names what the drop then pauses
 * (unless the owner's use changes the order in the two days between).
 *
 * Empty strings when nothing pauses; `kept_by_use` false when no account was
 * used, so the order fell back to the oldest.
 */
export async function freeAccountSplitFacts(
  userId: string,
  keep: number = PLANS.free.accounts
): Promise<Record<string, string | number | boolean>> {
  const { live, paused, byUse } = await accountsInKeepOrder(userId, keep);
  const kept = live.slice(0, keep);
  const pausing = [...paused, ...live.slice(keep)];
  if (pausing.length === 0) return {};
  const keptLabels = kept.map(accountLabel);
  const pausedLabels = pausing.map(accountLabel);
  return {
    kept_accounts: kept.length,
    kept_accounts_en: listAccounts(keptLabels, 'en'),
    kept_accounts_es: listAccounts(keptLabels, 'es'),
    paused_accounts_en: listAccounts(pausedLabels, 'en'),
    paused_accounts_es: listAccounts(pausedLabels, 'es'),
    kept_by_use: byUse,
    account_use_days: ACCOUNT_USE_WINDOW_DAYS,
  };
}

/**
 * Posts still scheduled after `afterMs` on the accounts a drop to Free would
 * pause: the live ones past the first `keep` (`PLANS.free.accounts`), in the
 * order `enforcePlanAccountLimit` pauses them. The trial emails warn with it.
 *
 * One `count()` per such account, on the daily cap's index (accountId, status,
 * workspaceId, scheduledFor DESC), so a Firestore read per account however
 * many posts it holds. Nothing is read beyond the accounts list when no
 * account would pause.
 */
export async function scheduledPostsOnPausingAccounts(
  userId: string,
  afterMs: number,
  keep: number = PLANS.free.accounts
): Promise<number> {
  const { live } = await accountsInKeepOrder(userId, keep);
  const pausing = live.slice(keep);
  if (pausing.length === 0) return 0;
  const posts = getAdminDb().collection('posts');
  const counts = await Promise.all(
    pausing.map(async (doc) => {
      const workspaceId = doc.data().workspaceId as string | undefined;
      if (!workspaceId) return 0;
      const snap = await posts
        .where('accountId', '==', doc.id)
        .where('status', '==', 'scheduled')
        .where('workspaceId', '==', workspaceId)
        .where('scheduledFor', '>', Timestamp.fromMillis(afterMs))
        .orderBy('scheduledFor', 'desc')
        .count()
        .get();
      return snap.data().count;
    })
  );
  return counts.reduce((sum, n) => sum + n, 0);
}

/**
 * Accounts above the plan's included ones (Agency's 100), which Stripe bills
 * one by one. None on a plan without an extra-account price: Pro, Business
 * and Scale pause above their limit instead, and the next plan up holds more.
 */
export function extraAccountQuantity(plan: PaidPlan, liveAccounts: number): number {
  return billsExtraAccounts(plan) ? Math.max(0, liveAccounts - PLANS[plan].accounts) : 0;
}

/**
 * Checkout for Pro, Business, Scale or Agency, monthly or yearly. On the plan that
 * bills extras (Agency), extra accounts are added at the count held now, at
 * its extra-account price; Pro, Business and Scale never get an extra-account line.
 *
 * A user already paying gets their plan switched in place instead
 * (`changePaidPlan`), and the answer is the success URL rather than a
 * Checkout one.
 */
/**
 * The id of the active promotion code a customer would type as `code`, or null.
 * Personal outreach (a code for a particular account)
 * links to a checkout with the code already on.
 */
async function activePromotionCodeId(stripe: Stripe, code: string | undefined): Promise<string | null> {
  if (!code) return null;
  try {
    const found = await stripe.promotionCodes.list({ code, active: true, limit: 1 });
    return found.data[0]?.id ?? null;
  } catch (error) {
    // error-reporting: log-only — the checkout still opens, with the code field.
    console.warn('[checkout] promotion code lookup failed:', error);
    return null;
  }
}

/**
 * The account's personal offer coupon (`activePersonalOffer`), when Stripe
 * still redeems it. A deleted, used-up or expired coupon would fail the whole
 * Checkout, so it falls back to list price instead.
 */
async function redeemablePersonalCoupon(
  stripe: Stripe,
  user: Record<string, unknown> | undefined,
  interval: ProInterval
): Promise<string | null> {
  const offer = activePersonalOffer(user, interval);
  if (!offer) return null;
  try {
    const coupon = await stripe.coupons.retrieve(offer.couponId);
    return coupon.valid ? coupon.id : null;
  } catch (error) {
    // error-reporting: log-only — the checkout opens at list price, with the code field.
    console.warn('[checkout] personal offer coupon unavailable:', error);
    return null;
  }
}

/**
 * The trial's first-month offer (`trial-end-offer.ts`) for this person now:
 * inside the window around the trial's end, eligible, never redeemed, and
 * the coupon still redeemable in Stripe; else `null`. Checked here at
 * checkout time, whatever the page or email showed.
 */
async function trialOfferAtCheckout(
  stripe: Stripe,
  user: Record<string, unknown> | undefined
): Promise<TrialEndMonthlyOffer | null> {
  const offer = await resolveTrialEndMonthlyOffer(user);
  if (!offer) return null;
  try {
    const coupon = await stripe.coupons.retrieve(offer.couponId);
    return coupon.valid ? offer : null;
  } catch (error) {
    // error-reporting: log-only — the checkout opens at list price, with the code field.
    console.warn('[checkout] trial first-month coupon unavailable:', error);
    return null;
  }
}

/**
 * The founding, Black Friday or launch offer, else the trial-end first year
 * off (`yearlyOfferNow`), when Stripe still redeems its coupon. A coupon id the Stripe account does not hold (a configuration
 * fault) or one Stripe no longer redeems would fail the whole Checkout, so
 * the checkout opens at list price instead.
 */
async function redeemableYearlyOffer(
  stripe: Stripe,
  user: Record<string, unknown> | undefined
): Promise<YearlyOffer | null> {
  const offer = await yearlyOfferNow(user);
  if (!offer) return null;
  try {
    const coupon = await stripe.coupons.retrieve(offer.couponId);
    if (coupon.valid === false) {
      console.warn(`[checkout] ${offer.kind} offer coupon no longer redeems; opening at list price:`, offer.couponId);
      return null;
    }
    return offer;
  } catch (error) {
    // error-reporting: log-only — a coupon missing from Stripe is configuration, and the checkout opens at list price.
    console.error(`[checkout] ${offer.kind} offer coupon unavailable in Stripe; opening at list price:`, offer.couponId, error);
    return null;
  }
}

/**
 * Stripe refusing a checkout's discount (`discounts[0][coupon]` missing,
 * expired or used up), as opposed to any other failure.
 */
function isRefusedDiscount(error: unknown): boolean {
  const e = error as { type?: string; param?: string } | null;
  return e?.type === 'StripeInvalidRequestError' && typeof e.param === 'string' && e.param.startsWith('discounts');
}

export async function createProCheckoutSession(input: {
  userId: string;
  userEmail: string;
  plan: PaidPlan;
  interval: ProInterval;
  returnPath?: string;
  /** A promotion code from the link (`/pricing?…&promo=`), applied for them. */
  promoCode?: string;
  /** The visit's `utm_campaign` (an email's), for `pro_checkout_started`. */
  campaign?: string;
  /** Where the link that opened it was shown (`?placement=`, `offer-placement.ts`), for `trial_offer_clicked`. */
  placement?: LinkPlacement;
  /** The currency the buyer was shown (`currencyForCountry`), for `pro_checkout_started`. */
  currency?: PlanCurrency;
}): Promise<{ url: string; sessionId: string | null }> {
  const db = getAdminDb();
  const user = (await db.collection('users').doc(input.userId).get()).data();
  const returnTo = input.returnPath ?? '/home';
  if (isComped(user)) throw new CompedPlanError(input.userId);
  // One subscription per user. A second checkout would bill twice.
  const current = paidPlanOf(user);
  if (current === input.plan && user?.proInterval === input.interval) {
    // Picking the plan they are on while a downgrade waits keeps it.
    if (user?.proScheduledPlan) {
      await keepCurrentPlan(input.userId, user);
      return { url: `${process.env.APP_URL}${returnTo}?success=plan_changed`, sessionId: null };
    }
    throw new AlreadyOnProError(input.userId);
  }
  if (current) {
    await changePaidPlan(input.userId, user!, input.plan, input.interval);
    return { url: `${process.env.APP_URL}${returnTo}?success=plan_changed`, sessionId: null };
  }

  const stripe = stripeClient();
  // An existing customer is reused (an earlier plan, a past subscription).
  // Without one, Checkout gets the email and Stripe creates the customer only
  // when the payment completes; `syncProSubscription` then records it and
  // stamps our ids on it. Creating it here made a customer for every visit to
  // Checkout, paid or not.
  const customer = await StripeCustomerService.findStripeCustomer(stripe, input.userId);
  const buyer: Pick<
    Stripe.Checkout.SessionCreateParams,
    'customer' | 'customer_email' | 'customer_update'
  > = customer
    ? { customer, customer_update: { address: 'auto', name: 'auto' } }
    : { customer_email: input.userEmail };

  const { live, paused } = await accountsByAge(input.userId);
  // Paused accounts come back when the plan starts, so they are billed from
  // the start. Only Agency bills extras; the other plans pause above their limit.
  const extras = extraAccountQuantity(input.plan, live.length + paused.length);
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: getPlanPriceId(input.plan, input.interval), quantity: 1 },
  ];
  if (extras > 0 && billsExtraAccounts(input.plan)) {
    lineItems.push({ price: getExtraAccountPriceId(input.plan, input.interval), quantity: extras });
  }

  // The founding, Black Friday, launch or trial-end yearly offer goes on by itself: the user never types a
  // code. Stripe takes either a discount or the promotion-code field, never
  // both, and the coupon is `duration: once`, so on a yearly price it is the
  // first year.
  let offer = input.interval === 'year' ? await redeemableYearlyOffer(stripe, user) : null;
  // Then an offer granted to this account by hand, if its coupon still
  // redeems; then, on a monthly Pro or Business plan, the first month off
  // for a trial that just ended (behind its flag); then a promotion code from
  // a personal link. Either way the buyer types nothing; with none, the code field.
  const personal = offer ? null : await redeemablePersonalCoupon(stripe, user, input.interval);
  // The trial's first month off is asked about on both periods, so a yearly
  // pick from inside its window counts as a click on the offer too; only a
  // monthly Pro or Business checkout takes its coupon.
  const trialOffer = personal ? null : await trialOfferAtCheckout(stripe, user);
  let trialEndCoupon =
    trialOffer && !offer && input.interval === 'month' && TRIAL_END_OFFER_PLANS.includes(input.plan)
      ? trialOffer.couponId
      : null;
  const promotion = offer || personal || trialEndCoupon ? null : await activePromotionCodeId(stripe, input.promoCode);
  let discount: Pick<
    Stripe.Checkout.SessionCreateParams,
    'discounts' | 'allow_promotion_codes'
  > = offer
    ? { discounts: [{ coupon: offer.couponId }] }
    : personal
      ? { discounts: [{ coupon: personal }] }
      : trialEndCoupon
        ? { discounts: [{ coupon: trialEndCoupon }] }
        : promotion
          ? { discounts: [{ promotion_code: promotion }] }
          : { allow_promotion_codes: true };
  // The partner program's code (#3401), for a customer nobody has yet; read
  // back on `checkout.session.completed` (`attributePartnerAtCheckout`).
  const partnerField = partnerCodeField(user, user?.preferredLocale === 'es' ? 'es' : 'en');
  // Which trial-end offer went on, if one did: the first month off, or the
  // first year off (a yearly offer of kind `trial_end`).
  const trialEndKind = (): TrialEndOfferKind | null =>
    trialEndCoupon ? TRIAL_END_MONTHLY_OFFER_KIND : offer?.kind === 'trial_end' ? TRIAL_END_YEARLY_OFFER_KIND : null;
  const open = () => {
    // The subscription carries which offer it was bought with, so
    // `pro_subscribed` can say so when Stripe confirms it.
    // The holiday sale's coupon is tagged too (`holiday_yearly`), so it is measured apart.
    const kind = trialEndKind() ?? (offer?.kind === 'holiday' ? HOLIDAY_OFFER_KIND : null);
    const metadata = {
      firebase_uid: input.userId,
      flow: PRO_PLAN_FLOW,
      ...(kind ? { offer: kind } : {}),
    };
    return retryStripeCall(() =>
      stripe.checkout.sessions.create({
        mode: 'subscription',
        ...buyer,
        client_reference_id: input.userId,
        line_items: lineItems,
        success_url: `${process.env.APP_URL}${returnTo}?success=pro_started`,
        cancel_url: `${process.env.APP_URL}${returnTo}?error=pro_cancelled`,
        metadata,
        // Pinned for the reason `createAccountCheckoutSession` gives: prorations
        // on added accounts must behave like every live subscription.
        subscription_data: { billing_mode: { type: 'classic' }, metadata },
        ...discount,
        ...(partnerField ? { custom_fields: [partnerField] } : {}),
        // No `currency`: Checkout picks it from where the buyer is, and one set
        // here would pin it. Adaptive Pricing shows and charges every buyer in
        // their local currency, converted from the USD price (#3550). On here,
        // not left to the account default. A price's own `currency_options` for
        // the buyer's currency would override it (`currency.ts`).
        adaptive_pricing: { enabled: true },
        billing_address_collection: 'required',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        payment_method_collection: 'always',
      })
    );
  };
  let session: Stripe.Checkout.Session;
  try {
    session = await open();
  } catch (error) {
    // error-reporting: log-only — a coupon Stripe refuses is configuration, and the checkout opens at list price; anything else rethrows.
    // A discount the checks above let through and Stripe still refuses (gone
    // between the read and the create, or refused for this session) opens
    // the checkout at list price, with the code field, instead of failing it.
    if (!discount.discounts || !isRefusedDiscount(error)) throw error;
    console.error('[checkout] Stripe refused the discount; opening at list price:', discount.discounts, error);
    offer = null;
    trialEndCoupon = null;
    discount = { allow_promotion_codes: true };
    session = await open();
  }
  if (!session.url) throw new Error('Stripe returned a checkout session without a url');

  const offerTaken = trialEndKind();
  // Inside the window, either offer open: a checkout on either period counts as a click.
  const inWindow = trialOffer ?? (offer?.kind === 'trial_end' ? offer : null);
  if (inWindow) {
    await captureServer(input.userId, EVENTS.TRIAL_OFFER_CLICKED, {
      plan: input.interval === 'month' ? 'monthly' : 'yearly',
      plan_tier: input.plan,
      discounted: offerTaken !== null,
      // Which trial-end offer the checkout took (`trial_end_monthly` or `trial_end_yearly`).
      ...(offerTaken ? { offer: offerTaken } : {}),
      // A link from an email or an AI says so (`?placement=`); an older email
      // link carries only its campaign; everything else came from the app.
      placement: input.placement ?? (input.campaign ? 'email' : 'app'),
      ...(input.campaign ? { campaign: input.campaign } : {}),
      hours_to_deadline: Math.max(0, Math.round((inWindow.endsAt - Date.now()) / 3_600_000)),
    });
  }

  // The holiday sale's coupon went on this yearly checkout: its click.
  if (offer?.kind === 'holiday') {
    await captureServer(input.userId, EVENTS.PROMO_OFFER_CLICKED, {
      offer: HOLIDAY_OFFER_KIND,
      plan_tier: input.plan,
      placement: input.placement ?? (input.campaign ? 'email' : 'app'),
      ...(input.campaign ? { campaign: input.campaign } : {}),
      hours_to_deadline: Math.max(0, Math.round((offer.endsAt - Date.now()) / 3_600_000)),
    });
  }

  await captureServer(input.userId, EVENTS.PRO_CHECKOUT_STARTED, {
    plan: input.plan,
    interval: input.interval,
    extra_accounts: extras,
    founding_offer: offer?.kind === 'founding',
    black_friday_offer: offer?.kind === 'black_friday',
    launch_offer: offer?.kind === 'launch',
    holiday_offer: offer?.kind === 'holiday',
    // A trial-end offer went on (the first month off, or the first year off),
    // or the holiday sale's first year off (`holiday_yearly`).
    ...(offerTaken ? { offer: offerTaken } : offer?.kind === 'holiday' ? { offer: HOLIDAY_OFFER_KIND } : {}),
    // The currency the plan pages showed them, the one Checkout presents for
    // where they are (#3411). What they paid in is `pro_subscribed`'s.
    currency: input.currency ?? 'usd',
    // Which email or ad sent them, when the visit carried one (#3289).
    ...(input.campaign ? { campaign: input.campaign } : {}),
    ...partnerProps(user),
  });
  return { url: session.url, sessionId: session.id };
}

/**
 * Items on a plans subscription whose price is no plans price: an extra
 * account on Business's retired price (Business stopped selling extras on
 * 2026-10-28 and its prices left the config). Business no longer bills them,
 * so they are dropped. Only answered when the plan item itself is
 * recognised, so a price file that is missing or unapplied never reads every
 * item as stray.
 */
function strayItems(subscription: Stripe.Subscription): Stripe.SubscriptionItem[] {
  const items = subscription.items.data;
  if (!items.some((item) => isPaidPlan(plansPriceKind(item.price.id)?.item))) return [];
  const stray = items.filter((item) => plansPriceKind(item.price.id) === null);
  if (stray.length > 0) {
    console.warn(
      '[pro-subscription] dropping items on no plans price',
      subscription.id,
      stray.map((item) => item.price.id)
    );
  }
  return stray;
}

/** The item changes that move `subscription` to `plan` on `interval`. */
function planChangeItems(
  subscription: Stripe.Subscription,
  plan: PaidPlan,
  toInterval?: ProInterval
): { items: Stripe.SubscriptionUpdateParams.Item[]; interval: ProInterval } {
  const planItem = subscription.items.data.find((item) =>
    isPaidPlan(plansPriceKind(item.price.id)?.item)
  );
  if (!planItem) throw new Error(`Subscription ${subscription.id} has no plan item`);
  const interval = toInterval ?? plansPriceKind(planItem.price.id)!.interval;
  const extraItem = subscription.items.data.find(
    (item) => plansPriceKind(item.price.id)?.item === 'extra_account'
  );
  const items: Stripe.SubscriptionUpdateParams.Item[] = [
    { id: planItem.id, price: getPlanPriceId(plan, interval) },
  ];
  if (extraItem) {
    // A plan without extras (Pro, Business, Scale) drops the item.
    items.push(
      billsExtraAccounts(plan)
        ? { id: extraItem.id, price: getExtraAccountPriceId(plan, interval) }
        : { id: extraItem.id, deleted: true }
    );
  }
  // Every item shares the interval, so one left on a retired price would
  // make Stripe refuse a move between monthly and yearly.
  for (const item of strayItems(subscription)) items.push({ id: item.id, deleted: true });
  return { items, interval };
}

/** Coupons made by the plans migration's `--keep-price`: `grandfathered-<plan>-<cents>`. */
const GRANDFATHERED_COUPON_PREFIX = 'grandfathered-';

function couponIdOf(discount: unknown): string | null {
  const coupon = couponOf(discount);
  if (typeof coupon === 'string') return coupon;
  return coupon?.id ?? null;
}

/**
 * The discounts a plan change leaves on the subscription, or `undefined` to
 * leave them as they are.
 *
 *   - A grandfathered price (`grandfathered-*`, a forever amount off the
 *     monthly plan a kept payer was put on) holds only for that plan, monthly.
 *     Any other plan or period drops it: an amount off one monthly price must
 *     never ride onto another plan or a yearly one.
 *   - A monthly payer still inside the founding offer (`foundingOfferEndsAt`),
 *     or anyone inside the launch window, moving to yearly gets its coupon,
 *     as a checkout would: 50% off the one
 *     invoice raised now, which is the first year. Like the checkout, it is
 *     that coupon alone.
 *
 * `subscription.discounts` must be expanded (`changePaidPlan` and the preview
 * retrieve it so); an unexpanded id cannot be told apart and is kept as it is.
 */
export function planChangeDiscounts(
  subscription: Stripe.Subscription,
  user: Record<string, unknown>,
  plan: PaidPlan,
  interval: ProInterval
): Stripe.SubscriptionUpdateParams['discounts'] {
  const planItem = subscription.items.data.find((item) => isPaidPlan(plansPriceKind(item.price.id)?.item));
  const from = plansPriceKind(planItem?.price.id);
  const fromInterval = from?.interval ?? null;
  const offer = interval === 'year' && fromInterval === 'month' ? activeYearlyOffer(user) : null;
  if (offer) return [{ coupon: offer.couponId }];
  const unchanged = from?.item === plan && fromInterval === interval;
  const attached = subscription.discounts ?? [];
  const grandfathered = attached.filter((d) => couponIdOf(d)?.startsWith(GRANDFATHERED_COUPON_PREFIX));
  if (unchanged || grandfathered.length === 0) return undefined;
  const kept = attached
    .filter((d) => !grandfathered.includes(d))
    .map((d) => ({ discount: typeof d === 'string' ? d : d.id }));
  // An empty string clears every discount; an empty list would not.
  return kept.length > 0 ? kept : '';
}

/** The plan and period a subscription bills now. */
function currentPlanOf(subscription: Stripe.Subscription): { plan: PaidPlan; interval: ProInterval } {
  const planItem = subscription.items.data.find((item) => isPaidPlan(plansPriceKind(item.price.id)?.item));
  const kind = plansPriceKind(planItem?.price.id);
  if (!kind || !isPaidPlan(kind.item)) throw new Error(`Subscription ${subscription.id} has no plan item`);
  return { plan: kind.item, interval: kind.interval };
}

function scheduleIdOf(subscription: Stripe.Subscription): string | null {
  const schedule = subscription.schedule;
  if (!schedule) return null;
  return typeof schedule === 'string' ? schedule : schedule.id;
}

/**
 * Drop a waiting downgrade: the schedule lets go of the subscription, which
 * stays on the plan it bills now. A no-op without one.
 */
async function releaseSchedule(stripe: Stripe, subscription: Stripe.Subscription): Promise<boolean> {
  const id = scheduleIdOf(subscription);
  if (!id) return false;
  await retryStripeCall(() => stripe.subscriptionSchedules.release(id));
  return true;
}

/** A discount on a schedule phase, as the phase params take it back. */
function phaseDiscount(
  d: Stripe.SubscriptionSchedule.Phase.Discount
): Stripe.SubscriptionScheduleUpdateParams.Phase.Discount {
  const id = (v: unknown) => (typeof v === 'string' ? v : (v as { id?: string } | null)?.id);
  if (d.discount) return { discount: id(d.discount) };
  if (d.promotion_code) return { promotion_code: id(d.promotion_code) };
  return { coupon: id(d.coupon) };
}

/**
 * A downgrade (`isPlanDowngrade`): the subscription keeps its plan to the end
 * of the period it was paid for, then renews on the smaller one. No credit for
 * the rest of the period, as cancelling gives none. A subscription schedule of
 * two phases: the current one as it is, then the new items for one period,
 * after which the schedule releases the subscription. The renewal's
 * `customer.subscription.updated` is what moves the plan and pauses accounts
 * above it (`syncProSubscription`).
 */
async function scheduleDowngrade(
  stripe: Stripe,
  subscription: Stripe.Subscription,
  user: Record<string, unknown>,
  plan: PaidPlan,
  interval: ProInterval
): Promise<Stripe.Subscription> {
  const schedule = await retryStripeCall(() =>
    stripe.subscriptionSchedules.create({ from_subscription: subscription.id })
  );
  const current = schedule.phases[0];
  const priceId = (price: string | Stripe.Price | Stripe.DeletedPrice) => (typeof price === 'string' ? price : price.id);
  const extraItem = subscription.items.data.find((item) => plansPriceKind(item.price.id)?.item === 'extra_account');
  const nextItems: Stripe.SubscriptionScheduleUpdateParams.Phase.Item[] = [
    { price: getPlanPriceId(plan, interval), quantity: 1 },
  ];
  if (extraItem && billsExtraAccounts(plan) && (extraItem.quantity ?? 0) > 0) {
    nextItems.push({ price: getExtraAccountPriceId(plan, interval), quantity: extraItem.quantity });
  }
  const currentDiscounts = (current.discounts ?? []).map(phaseDiscount);
  const changed = planChangeDiscounts(subscription, user, plan, interval);
  const nextDiscounts =
    changed === undefined || changed === null ? currentDiscounts : changed === '' ? [] : changed.map((d) => ({ discount: d.discount }));

  // A schedule phase without `currency` bills a multi-currency price in its
  // default (USD), so both phases name the subscription's own: a EUR
  // subscription stays in EUR across the downgrade (#3411).
  const currency = subscription.currency;
  await retryStripeCall(() =>
    stripe.subscriptionSchedules.update(schedule.id, {
      end_behavior: 'release',
      phases: [
        {
          items: current.items.map((item) => ({ price: priceId(item.price), quantity: item.quantity })),
          discounts: currentDiscounts,
          start_date: current.start_date,
          end_date: current.end_date,
          proration_behavior: 'none',
          currency,
        },
        {
          items: nextItems,
          discounts: nextDiscounts,
          duration: { interval, interval_count: 1 },
          proration_behavior: 'none',
          currency,
        },
      ],
    })
  );
  return retryStripeCall(() => stripe.subscriptions.retrieve(subscription.id));
}

/**
 * Take back what is waiting at the end of the period, a move to Free or a
 * downgrade, so the plan renews as it is.
 */
export async function keepCurrentPlan(userId: string, user: Record<string, unknown>): Promise<void> {
  const stripe = stripeClient();
  const subscription = await retryStripeCall(() => stripe.subscriptions.retrieve(user.proSubscriptionId as string));
  const released = await releaseSchedule(stripe, subscription);
  const updated = subscription.cancel_at_period_end
    ? await retryStripeCall(() => stripe.subscriptions.update(subscription.id, { cancel_at_period_end: false }))
    : released
      ? await retryStripeCall(() => stripe.subscriptions.retrieve(subscription.id))
      : subscription;
  await captureServer(userId, EVENTS.PLAN_CANCEL_UNDONE, { plan: paidPlanOf(user), downgrade: released });
  await syncProSubscription(updated);
}

/**
 * Move a live subscription between Pro, Business, Scale and Agency, or between
 * monthly and yearly, or both.
 *
 * Up (a bigger plan, or monthly to yearly): prorated by Stripe and invoiced at
 * once. Every item on one subscription shares its interval, so the
 * extra-account item moves with the plan item; going up restores paused
 * accounts and, on Agency, adds extras.
 *
 * Down (`isPlanDowngrade`): waits for the end of the paid period, with no
 * credit (`scheduleDowngrade`). A downgrade already waiting is dropped first,
 * whichever way this one goes.
 *
 * Without `toInterval` the interval stays as it is. A grandfathered price is
 * dropped and the founding offer applied as `planChangeDiscounts` says.
 */
export async function changePaidPlan(
  userId: string,
  user: Record<string, unknown>,
  plan: PaidPlan,
  toInterval?: ProInterval
): Promise<void> {
  const stripe = stripeClient();
  let subscription = await retryStripeCall(() =>
    stripe.subscriptions.retrieve(user.proSubscriptionId as string, { expand: ['discounts'] })
  );
  if (await releaseSchedule(stripe, subscription)) {
    subscription = await retryStripeCall(() =>
      stripe.subscriptions.retrieve(subscription.id, { expand: ['discounts'] })
    );
  }
  const from = currentPlanOf(subscription);
  const { items, interval } = planChangeItems(subscription, plan, toInterval);
  const discounts = planChangeDiscounts(subscription, user, plan, interval);

  if (isPlanDowngrade(from, { plan, interval })) {
    // A move to Free waiting too is replaced by this one.
    if (subscription.cancel_at_period_end) {
      subscription = await retryStripeCall(() =>
        stripe.subscriptions.update(subscription.id, { cancel_at_period_end: false, expand: ['discounts'] })
      );
    }
    const scheduled = await scheduleDowngrade(stripe, subscription, user, plan, interval);
    await captureServer(userId, EVENTS.PLAN_CHANGED, {
      from: paidPlanOf(user),
      plan,
      interval,
      founding_offer: false,
      at_period_end: true,
      currency: subscription.currency,
    });
    await syncProSubscription(scheduled);
    return;
  }

  const updated = await retryStripeCall(() =>
    stripe.subscriptions.update(subscription.id, {
      items,
      ...(discounts !== undefined ? { discounts } : {}),
      // Invoiced and charged now, not queued for the next invoice: the
      // confirm step tells the user what is taken today, and that has to be
      // true. Only moves up come here, so it is always a charge.
      proration_behavior: 'always_invoice',
      // A declined card must leave the plan as it was. The default
      // (`allow_incomplete`) applied the new plan, left the invoice open and
      // the subscription past due, which still counts as paid: a card that
      // never paid got Business. This makes Stripe refuse the whole update.
      payment_behavior: 'error_if_incomplete',
    })
  );
  await captureServer(userId, EVENTS.PLAN_CHANGED, {
    from: paidPlanOf(user),
    plan,
    interval,
    founding_offer: Array.isArray(discounts) && discounts.some((d) => d.coupon === PLANS.foundingOffer.couponId),
    launch_offer: Array.isArray(discounts) && discounts.some((d) => d.coupon === launchOffer()?.couponId),
    holiday_offer: Array.isArray(discounts) && discounts.some((d) => d.coupon === holidayOffer()?.couponId),
    at_period_end: false,
    // Always the subscription's: a plan change never moves it (#3411).
    currency: updated.currency,
  });
  // The webhook would do this too; doing it now means the page the user
  // returns to already shows the new plan.
  await syncProSubscription(updated);
}

/**
 * What switching a live subscription to `plan` on `interval` would charge
 * today, from Stripe's own proration preview, so the confirm step can say the
 * amount instead of "the difference". A downgrade charges nothing and answers
 * `startsAt`, the end of the paid period, when it takes over. Changes nothing.
 */
export async function previewPaidPlanChange(
  user: Record<string, unknown>,
  plan: PaidPlan,
  interval: ProInterval
): Promise<{ amountDue: number; currency: string; startsAt: string | null }> {
  const stripe = stripeClient();
  const subscription = await retryStripeCall(() =>
    stripe.subscriptions.retrieve(user.proSubscriptionId as string, { expand: ['discounts'] })
  );
  if (isPlanDowngrade(currentPlanOf(subscription), { plan, interval })) {
    const periodEnd = subscription.items.data[0]?.current_period_end;
    return {
      amountDue: 0,
      currency: subscription.currency,
      startsAt: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    };
  }
  const { items } = planChangeItems(subscription, plan, interval);
  // The discounts the switch would leave (founding offer on, grandfathered
  // price off), so the confirm states what the card is actually charged.
  const discounts = planChangeDiscounts(subscription, user, plan, interval);
  const preview = await retryStripeCall(() =>
    stripe.invoices.createPreview({
      customer: subscription.customer as string,
      subscription: subscription.id,
      ...(discounts !== undefined ? { discounts } : {}),
      // The invoice `changePaidPlan` would raise right now, tax included.
      subscription_details: { items, proration_behavior: 'always_invoice' },
    })
  );
  // A charge is `amount_due`: what the card pays after any credit already on
  // the customer's balance (the invoice `total` overstated it by that credit).
  return { amountDue: preview.amount_due, currency: preview.currency, startsAt: null };
}

/**
 * Read the user's plan subscription from Stripe and mirror it, without
 * waiting for the webhook. The plan page calls it on load, so a user back
 * from Checkout sees the plan they paid for even when the webhook is late, or
 * cannot arrive at all (dev sits behind IAP, which answers Stripe with a 401).
 *
 * A first plan has no stored customer yet: Checkout creates it from the email
 * (`createProCheckoutSession`) and only the sync records it. So without one,
 * the customers Stripe holds under the account's email are searched. Either
 * way, only a subscription carrying this user's uid and the plans flow is
 * taken, newest live one first; the webhook's stale-event guard in
 * `syncProSubscription` applies here too. `found` says one was mirrored,
 * `live` that it is a plan in force (not unpaid or ended).
 */
export async function refreshProSubscription(userId: string): Promise<{ found: boolean; live: boolean }> {
  const user = (await getAdminDb().collection('users').doc(userId).get()).data();
  const stored = user?.stripeCustomerId as string | undefined;
  const email = typeof user?.email === 'string' && user.email ? user.email : undefined;
  const stripe = stripeClient();
  let customers: string[] = stored ? [stored] : [];
  if (customers.length === 0 && email) {
    const byEmail = await retryStripeCall(() => stripe.customers.list({ email, limit: 10 }));
    customers = byEmail.data.map((customer) => customer.id);
  }
  if (customers.length === 0) return { found: false, live: false };
  const lists = await Promise.all(
    customers.map((customer) =>
      retryStripeCall(() => stripe.subscriptions.list({ customer, status: 'all', limit: 10 }))
    )
  );
  const ours = lists
    .flatMap((list) => list.data)
    .filter((sub) => isProPlanSubscription(sub) && sub.metadata?.firebase_uid === userId)
    .sort((a, b) => b.created - a.created);
  // A live one wins over a newer one that never completed or has ended.
  const pick = ours.find((sub) => LIVE_STATUSES.has(sub.status)) ?? ours[0];
  if (!pick) return { found: false, live: false };
  await syncProSubscription(pick);
  return { found: true, live: LIVE_STATUSES.has(pick.status) };
}

/** Statuses `refreshProSubscription` takes as a plan in force. */
const LIVE_STATUSES = new Set<string>(['active', 'trialing', 'past_due']);

/** A coupon's id, wherever this API version puts it on a discount. */
function couponOf(discount: unknown): string | Stripe.Coupon | null {
  if (!discount || typeof discount !== 'object') return null;
  const d = discount as { coupon?: unknown; source?: { coupon?: unknown } };
  const coupon = d.coupon ?? d.source?.coupon;
  return typeof coupon === 'string' || (coupon && typeof coupon === 'object')
    ? (coupon as string | Stripe.Coupon)
    : null;
}

/**
 * One item's unit price in minor units of `currency`: its own amount when the
 * price is in that currency, else the price's `currency_options` entry, else
 * (a webhook payload carries no `currency_options`) the plans price's figure
 * in `plans.json`. `null` for a price with no amount in `currency` we know.
 */
export function itemUnitAmount(
  item: Pick<Stripe.SubscriptionItem, 'price'>,
  currency: string
): number | null {
  const price = item.price;
  if (price.currency === currency) return price.unit_amount ?? 0;
  const option = price.currency_options?.[currency]?.unit_amount;
  if (typeof option === 'number') return option;
  const planCurrency: PlanCurrency | null = planCurrencyOf(currency);
  const kind = plansPriceKind(price.id);
  if (!planCurrency || !kind) return null;
  const whole =
    kind.item === 'extra_account'
      ? extraAccountPrice(kind.plan, kind.interval, planCurrency)
      : planPrice(kind.item, kind.interval, planCurrency);
  return Math.round(whole * 100);
}

/**
 * The subscription's price per interval, before tax and after its discounts,
 * in minor units of its currency. Items at list price unless a discount is attached, in which case
 * the discounts (ids in webhook payloads) and their coupons are read from
 * Stripe. `null` when it cannot be worked out, so the caller keeps whatever it
 * stored before rather than a wrong number.
 *
 * In the subscription's currency (#3411): an item's `unit_amount` is its
 * price's default (USD), so a EUR subscription reads its amount from the
 * price's `currency_options` when the payload carries them, else from the EUR
 * figures in `plans.json` that those options were made from.
 */
export async function subscriptionAmountCents(
  subscription: Stripe.Subscription
): Promise<number | null> {
  const currency = subscription.currency;
  let list = 0;
  for (const item of subscription.items.data) {
    const unit = itemUnitAmount(item, currency);
    if (unit === null) return null;
    list += unit * (item.quantity ?? 1);
  }
  const attached = subscription.discounts ?? [];
  if (attached.length === 0) return list;
  try {
    const stripe = stripeClient();
    const discounts = attached.some((d) => typeof d === 'string')
      ? ((
          await retryStripeCall(() =>
            stripe.subscriptions.retrieve(subscription.id, { expand: ['discounts'] })
          )
        ).discounts ?? [])
      : attached;
    let amount = list;
    for (const discount of discounts) {
      const ref = couponOf(discount);
      if (!ref) continue;
      const coupon =
        typeof ref === 'string' ? await retryStripeCall(() => stripe.coupons.retrieve(ref)) : ref;
      if (coupon.amount_off) {
        // A fixed amount is in the coupon's currency, or its `currency_options`
        // for another; one with neither does not apply to this subscription.
        const off =
          !coupon.currency || coupon.currency === currency
            ? coupon.amount_off
            : (coupon.currency_options?.[currency]?.amount_off ?? 0);
        amount -= off;
      } else if (coupon.percent_off) amount -= Math.round((amount * coupon.percent_off) / 100);
    }
    return Math.max(0, amount);
  } catch (error) {
    // error-reporting: log-only — a display figure; the plan itself is synced
    // regardless, and the stored amount (if any) stays.
    console.warn('[pro-subscription] could not read discounts', subscription.id, error);
    return null;
  }
}

/**
 * Move to Free at the end of the paid period (`cancel`), or take that back
 * before it happens (`resume`). Nothing changes until the period ends: the
 * webhook's `deleted` event is what drops the user to Free and pauses accounts
 * above Free's limit. `answer` is the optional "why are you cancelling?"
 * reply: it goes on `plan_cancel_scheduled` and, best effort, on the Stripe
 * subscription's `cancellation_details`; the cancellation never waits on it.
 */
export async function setPaidPlanCancellation(
  userId: string,
  user: Record<string, unknown>,
  cancel: boolean,
  answer: CancelAnswer = { reason: null, feedback: null }
): Promise<void> {
  if (!cancel) {
    await keepCurrentPlan(userId, user);
    return;
  }
  const stripe = stripeClient();
  // A waiting downgrade gives way to the move to Free: Stripe refuses
  // `cancel_at_period_end` on a subscription a schedule manages.
  const subscription = await retryStripeCall(() => stripe.subscriptions.retrieve(user.proSubscriptionId as string));
  await releaseSchedule(stripe, subscription);
  const updated = await retryStripeCall(() =>
    stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true })
  );
  await captureServer(userId, EVENTS.PLAN_CANCEL_SCHEDULED, {
    plan: paidPlanOf(user),
    cancel_reason: answer.reason ?? 'skipped',
    ...(answer.feedback ? { cancel_feedback: answer.feedback } : {}),
  });
  const details = stripeCancellationDetails(answer);
  if (details) {
    try {
      await retryStripeCall(() => stripe.subscriptions.update(subscription.id, { cancellation_details: details }));
    } catch (error) {
      // error-reporting: log-only — the cancellation itself is already
      // scheduled, and the answer is on `plan_cancel_scheduled` regardless.
      console.warn('[pro-subscription] could not record the cancellation reason', subscription.id, error);
    }
  }
  await syncProSubscription(updated);
}

/**
 * Whether Stripe still has this subscription live and set to end at its
 * period end. The cancellation sweep asks before each "your plan ends soon"
 * email, so an undo whose webhook never landed still stops it.
 */
export async function cancellationStillScheduled(subscriptionId: string): Promise<boolean> {
  const subscription = await retryStripeCall(() => stripeClient().subscriptions.retrieve(subscriptionId));
  return subscription.cancel_at_period_end === true && !ENDED_STATUSES.has(subscription.status);
}

/**
 * The plan a waiting downgrade renews onto: the schedule's phase after the one
 * running now. `null` without a schedule, or once it has taken over.
 */
async function scheduledPlanOf(
  subscription: Stripe.Subscription
): Promise<{ plan: PaidPlan; interval: ProInterval } | null> {
  const id = scheduleIdOf(subscription);
  if (!id || ENDED_STATUSES.has(subscription.status)) return null;
  const schedule = await retryStripeCall(() => stripeClient().subscriptionSchedules.retrieve(id));
  if (schedule.status !== 'active' && schedule.status !== 'not_started') return null;
  const now = Math.floor(Date.now() / 1000);
  const next = schedule.phases.find((phase) => phase.start_date > now);
  for (const item of next?.items ?? []) {
    const kind = plansPriceKind(typeof item.price === 'string' ? item.price : item.price.id);
    if (kind && isPaidPlan(kind.item)) return { plan: kind.item, interval: kind.interval };
  }
  return null;
}

/** Whether a Stripe subscription belongs to the Free/Pro plans. */
export function isProPlanSubscription(subscription: Stripe.Subscription): boolean {
  return subscription.metadata?.flow === PRO_PLAN_FLOW;
}

/**
 * Mirror a Pro subscription onto the user document, then bring the user's
 * accounts in line with what they are now entitled to.
 *
 * Handles created, updated and deleted alike. A stale event for an older
 * subscription never overwrites a newer one: the stored id wins unless this
 * event is for it or nothing is stored.
 */
/**
 * Puts our ids on a customer Stripe Checkout created (`createProCheckoutSession`
 * passes only the email), so the customer-keyed webhook handlers, the Stripe
 * dashboard and PostHog's Stripe join all find the user. Existing keys win.
 */
async function claimCheckoutCustomer(customerId: string, userId: string): Promise<void> {
  const stripe = stripeClient();
  const customer = await stripe.customers.retrieve(customerId);
  if (customer.deleted || customer.metadata?.firebase_uid) return;
  await stripe.customers.update(customerId, {
    metadata: {
      firebase_uid: userId,
      user_id: userId,
      posthog_person_distinct_id: userId,
      ...customer.metadata,
    },
  });
}

/**
 * The `proPastDueSince` write for a subscription now in `status`: stamped the
 * first time it is past due and kept through the retries, deleted once it is
 * anything else, with the unpaid invoice's link the banner opens
 * (`proPastDueInvoiceUrl`, `past-due-notices.ts`). Nothing when there is
 * nothing to change.
 */
export function pastDueStampFields(
  user: Record<string, unknown> | undefined,
  status: string
): Record<string, unknown> {
  if (status === 'past_due') {
    // Stamped now only on the move into past due, which is the first failed
    // attempt. One already past due without a stamp (from before it existed)
    // is stamped by the payment failure or the billing-reconcile cron, from
    // the open invoice's first attempt; until then it is inside its grace.
    return user?.proPastDueSince || user?.proStatus === 'past_due' ? {} : { proPastDueSince: Timestamp.now() };
  }
  return {
    ...(user?.proPastDueSince ? { proPastDueSince: FieldValue.delete() } : {}),
    ...(user?.proPastDueInvoiceUrl ? { proPastDueInvoiceUrl: FieldValue.delete() } : {}),
    // The "accounts paused" email's latch (`past-due-sweep.ts`): the next
    // failed renewal can tell its own pause.
    ...(user?.pastDuePausedNotifiedAt ? { pastDuePausedNotifiedAt: FieldValue.delete() } : {}),
  };
}

export async function syncProSubscription(subscription: Stripe.Subscription): Promise<void> {
  const userId = subscription.metadata?.firebase_uid;
  if (!userId) {
    await reportServerError(new Error('Pro subscription without firebase_uid'), 'billing.pro_sync', {
      subscriptionId: subscription.id,
    });
    return;
  }
  const userRef = getAdminDb().collection('users').doc(userId);
  const user = (await userRef.get()).data();
  const storedId = user?.proSubscriptionId as string | undefined;
  if (storedId && storedId !== subscription.id && hasPaidPro(user)) {
    return;
  }

  const planItem = subscription.items.data.find((item) =>
    isPaidPlan(plansPriceKind(item.price.id)?.item)
  );
  const kind = plansPriceKind(planItem?.price.id);
  const plan = kind && isPaidPlan(kind.item) ? kind.item : null;
  const interval = kind?.interval ?? null;
  const periodEnd = planItem?.current_period_end;
  const wasLive = hasPaidPro(user);

  const amountCents = await subscriptionAmountCents(subscription);
  const scheduled = await scheduledPlanOf(subscription);
  const live = !ENDED_STATUSES.has(subscription.status) && subscription.status !== 'incomplete';

  const customerId =
    typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id;
  if (customerId && user?.stripeCustomerId !== customerId && live) {
    await claimCheckoutCustomer(customerId, userId);
  }

  await userRef.update({
    ...(customerId && live ? { stripeCustomerId: customerId } : {}),
    proSubscriptionId: subscription.id,
    proStatus: subscription.status,
    // The grace of a failed renewal (`past-due.ts`) runs from the first time
    // the subscription went past due, kept across the retries, and is cleared
    // by any other status.
    ...pastDueStampFields(user, subscription.status),
    // What they pay per interval before tax, discounts included, so the plan
    // page states the real price for a grandfathered payer, not the list one.
    ...(amountCents !== null ? { proAmountCents: amountCents } : {}),
    // The currency `proAmountCents` is in, and every price the plan pages
    // show this payer; fixed for the subscription's life (#3411).
    ...(subscription.currency ? { proCurrency: subscription.currency } : {}),
    ...(plan ? { proPlan: plan } : {}),
    proCancelAtPeriodEnd: subscription.cancel_at_period_end === true,
    // A downgrade waiting for the renewal (`scheduleDowngrade`).
    ...(scheduled
      ? { proScheduledPlan: scheduled.plan, proScheduledInterval: scheduled.interval }
      : { proScheduledPlan: FieldValue.delete(), proScheduledInterval: FieldValue.delete() }),
    ...(interval ? { proInterval: interval } : {}),
    ...(periodEnd ? { proCurrentPeriodEnd: Timestamp.fromMillis(periodEnd * 1000) } : {}),
    // Paying ends the trial: the plan starts now and the trial days are not added
    // on. Set to now rather than deleted, so the trial cannot be re-derived
    // from the signup date if Pro is later cancelled.
    ...(subscription.status === 'active' && trialEnd(user) !== null && trialEnd(user)! > Date.now()
      ? { proTrialEndsAt: Timestamp.now() }
      : {}),
    // Bought with a trial-end offer (first month or first year off): the
    // account's one redemption, so neither shows or applies again.
    ...(live && isTrialEndOfferKind(subscription.metadata?.offer) && !user?.[TRIAL_OFFER_REDEEMED_FIELD]
      ? { [TRIAL_OFFER_REDEEMED_FIELD]: Timestamp.now() }
      : {}),
    // A live yearly plan has had its first year, with the founding offer or
    // without: the offer is spent, so a yearly-monthly-yearly round trip
    // cannot take the 50% twice.
    ...(live && interval === 'year' && user?.foundingOfferEndsAt
      ? { foundingOfferEndsAt: FieldValue.delete() }
      : {}),
    updatedAt: Timestamp.now(),
  });

  if (live && !wasLive) {
    await captureServer(
      userId,
      EVENTS.PRO_SUBSCRIBED,
      {
        plan,
        interval,
        during_trial: activeTrialEnd(user) !== null,
        // The plan they were trying when they paid, to read trial-to-paid by plan.
        trial_plan: activeTrialEnd(user) !== null ? trialPlanOf(user) : null,
        // The subscription's currency (#3411): EUR or USD, the one
        // `proAmountCents` and Stripe's revenue are in. The amount stays
        // Stripe's (events.ts).
        currency: subscription.currency,
        // What the card is charged in (#3550): Adaptive Pricing's local
        // currency (gbp, jpy, …) when Checkout converted the USD price, else
        // the same as `currency`.
        charged_currency: chargedCurrency(subscription),
        // Bought with a trial-end offer or the holiday sale (set at checkout).
        ...(isTrialEndOfferKind(subscription.metadata?.offer) || subscription.metadata?.offer === HOLIDAY_OFFER_KIND
          ? { offer: subscription.metadata.offer }
          : {}),
        ...partnerProps(user),
      },
      { set: { billing_model: 'plans', plan_tier: plan ?? 'business', is_paying: true } }
    );
  }
  const redeemedKind = subscription.metadata?.offer;
  if (live && !wasLive && isTrialEndOfferKind(redeemedKind) && !user?.[TRIAL_OFFER_REDEEMED_FIELD]) {
    await captureServer(userId, EVENTS.TRIAL_OFFER_REDEEMED, {
      offer: redeemedKind,
      plan: TRIAL_END_OFFER_INTERVAL[redeemedKind] === 'month' ? 'monthly' : 'yearly',
      plan_tier: plan,
      currency: subscription.currency,
    });
  }
  if (user?.proStatus === 'past_due' && (subscription.status === 'active' || subscription.status === 'trialing')) {
    // A retry or a new card paid it. The plan's limits come back with the
    // `enforcePlanAccountLimit` below, which restores the paused accounts.
    // `after_pause`: the "accounts paused" email went out for this failure,
    // so the "you're back" email follows (`payment-failed-pause.ts`); a
    // payment inside the grace sends nothing. Once: this is the one sync that
    // still finds the user past due.
    const nowMs = Date.now();
    const afterPause = Boolean(user?.pastDuePausedNotifiedAt);
    const recoveredPlan = plan ?? paidPlanOf(user);
    await captureServer(userId, EVENTS.PAYMENT_RECOVERED, {
      plan: recoveredPlan,
      plan_name: recoveredPlan ? PAID_PLAN_NAMES[recoveredPlan] : null,
      days_to_recover: daysPastDue(user?.proPastDueSince, nowMs),
      within_grace: !pastDueGraceLapsed('past_due', user?.proPastDueSince, nowMs),
      after_pause: afterPause,
      billing_model: 'plans',
    });
    // The AI assistant's notice says it too, for a few days (`billing_notice.py`).
    if (afterPause) await userRef.update({ pastDueRecoveredAt: Timestamp.fromMillis(nowMs) });
  }
  if (!live && wasLive) {
    await captureServer(
      userId,
      EVENTS.PRO_ENDED,
      { plan: paidPlanOf(user), status: subscription.status },
      { set: { billing_model: 'plans', plan_tier: 'free', is_paying: false } }
    );
  }

  const moved = await enforcePlanAccountLimit(userId, subscription);
  // After the unpause, so posts on the accounts the plan now holds come back.
  // Dynamic: the schedule engine imports billing in turn.
  if (live) {
    const { restoreTrialHeldPosts } = await import('./restore-held-posts');
    await restoreTrialHeldPosts(userId).catch((error) =>
      reportServerError(error, 'billing.pro_sync.restore_held_posts', { distinctId: userId })
    );
  }

  // The cancellation emails (#3394). The plan was just set to end at its
  // period end (the plan page and Stripe's portal both land here), or a plan
  // the user chose to end has now ended: not a payment that failed, which is
  // a different message.
  const cancelScheduled =
    live && subscription.cancel_at_period_end === true && user?.proCancelAtPeriodEnd !== true && Boolean(periodEnd);
  const chosenEnd =
    !live &&
    wasLive &&
    (user?.proCancelAtPeriodEnd === true || subscription.cancellation_details?.reason === 'cancellation_requested');
  // A plan the user chose to end drops to Free the way a trial's end does
  // (#3399): after the pause above, the queued posts past Free's posts in
  // their month, and those on the accounts it paused, go back to draft
  // stamped `trialHeldAt`, so a later plan puts them back
  // (`restoreTrialHeldPosts`). A failed payment keeps its queue. Runs once:
  // the sync that ends the plan is the only one that still finds it live
  // (`wasLive`), and `proPlanEndedAt` marks it for the in-app notice. A comp
  // never drops to Free, so its queue stays.
  let held = { moved: 0, overCap: 0, onPausedAccounts: 0, kept: 0 };
  if (chosenEnd && !isComped(user)) {
    const nowMs = Date.now();
    try {
      // Dynamic: the hold reads the paused accounts through this module.
      const { holdPostsOverFree } = await import('./trial-end-posts');
      held = await holdPostsOverFree({ userId, user: user ?? {}, fromMs: nowMs });
    } catch (error) {
      // A retry would not run it again (the plan is no longer live), so the
      // sync carries on and the posts keep their old behaviour.
      await reportServerError(error, 'billing.pro_sync.plan_end_hold', { distinctId: userId });
    }
    await userRef.update({ proPlanEndedAt: Timestamp.fromMillis(nowMs) });
  }
  // A plan Stripe cancelled when the retries on a failed renewal ran out
  // (`past-due.ts`): not one the user chose, so not the plan-ended email
  // above. The accounts above Free's were just paused; the posts scheduled on
  // them go back to draft, stamped `trialHeldAt`, so they do not fail at their
  // slot and a later plan puts them back (most were held at the grace's end
  // already, `past-due-sweep.ts`). Then `subscription_ended_unpaid`, the
  // "your plan ended" email (`payment-failed-pause.ts`). Once: the sync that
  // ends the plan is the only one that still finds it live (`wasLive`).
  if (!live && wasLive && !chosenEnd && user?.proStatus === 'past_due' && !isComped(user)) {
    const nowMs = Date.now();
    let postsHeld = 0;
    let accountsPaused = 0;
    try {
      const { paused } = await accountsByAge(userId);
      accountsPaused = paused.length;
      const { holdPostsOnPausedAccounts } = await import('./hold-paused-account-posts');
      postsHeld = await holdPostsOnPausedAccounts(
        userId,
        new Set(paused.map((doc) => doc.id)),
        nowMs,
        'billing.pro_sync.past_due_end_hold'
      );
    } catch (error) {
      await reportServerError(error, 'billing.pro_sync.past_due_end_hold', { distinctId: userId });
    }
    const endedPlan = paidPlanOf(user) ?? 'business';
    await captureServer(userId, EVENTS.SUBSCRIPTION_ENDED_UNPAID, {
      billing_model: 'plans',
      plan: endedPlan,
      plan_id: publicPlanId(endedPlan),
      plan_name: PAID_PLAN_NAMES[endedPlan],
      subscription_id: subscription.id,
      accounts_paused: accountsPaused,
      posts_held: postsHeld,
      billing_url: 'https://antwork.io/billing',
    });
    await userRef.update({ proPlanEndedUnpaidAt: Timestamp.fromMillis(nowMs) });
  }
  if (cancelScheduled || chosenEnd) {
    try {
      // Dynamic: the notices read accounts and posts through this module.
      const notices = await import('./subscription-cancel-notices');
      if (cancelScheduled) {
        await notices.notifyCancelScheduled(userId, user ?? {}, {
          subscriptionId: subscription.id,
          plan: plan ?? paidPlanOf(user) ?? 'business',
          interval,
          endMs: periodEnd! * 1000,
        });
      } else {
        await notices.notifyPlanEnded(userId, user ?? {}, { paused: moved.paused, held });
      }
    } catch (error) {
      // A missing email never fails the sync: Stripe would retry all of it.
      await reportServerError(error, 'billing.pro_sync.cancel_notice', { distinctId: userId });
    }
  }
}

async function pausingLimitOf(userId: string) {
  const userSnap = await getAdminDb().collection('users').doc(userId).get();
  const entitlements = resolvePlanEntitlements(
    userSnap.data(),
    Date.now(),
    userSnap.createTime ? userSnap.createTime.toMillis() : null
  );
  const limit =
    onPlanBillingExtras(entitlements) || entitlements.accountLimit === null ? null : entitlements.accountLimit;
  return { entitlements, limit };
}

/**
 * How many accounts the user's plan keeps active before it pauses the rest,
 * or `null` when nothing is ever paused (outside the plans model, a plan that
 * bills extra accounts, or no limit). The limit `enforcePlanAccountLimit` uses.
 */
export async function pausingAccountLimit(userId: string): Promise<number | null> {
  if ((await getBillingModel(userId)) !== 'plans') return null;
  return (await pausingLimitOf(userId)).limit;
}

/**
 * Pause or restore accounts so the user holds what their tier allows.
 *
 * Free, the trial, Pro, Business and Scale keep their most used accounts up
 * to the plan's limit, oldest first among equals (`accountsInKeepOrder`); the
 * rest are paused
 * (`pausedAccountBillingFields`), which stops them publishing but keeps their
 * tokens, so paying for a bigger plan brings them straight back. Agency
 * pauses nothing: accounts above its included ones are billed as extras.
 *
 * Only for `plans` users. Returns what moved.
 */
export async function enforcePlanAccountLimit(
  userId: string,
  /** The live subscription, when the caller already has it (the webhook). */
  subscription?: Stripe.Subscription
): Promise<{ paused: number; restored: number }> {
  if ((await getBillingModel(userId)) !== 'plans') return { paused: 0, restored: 0 };
  const db = getAdminDb();
  const { entitlements, limit: pausingLimit } = await pausingLimitOf(userId);
  const limit = pausingLimit ?? Infinity;

  const { live, paused } = await accountsInKeepOrder(userId, limit);
  const workspaces = new Set<string>();
  let pausedCount = 0;
  let restoredCount = 0;

  if (live.length > limit) {
    for (const doc of live.slice(limit)) {
      await doc.ref.update(pausedAccountBillingFields());
      pausedCount += 1;
      const ws = doc.data().workspaceId as string | undefined;
      if (ws) workspaces.add(ws);
    }
  } else if (paused.length > 0) {
    const room = limit - live.length;
    for (const doc of paused.slice(0, room === Infinity ? paused.length : room)) {
      await doc.ref.update(unpausedAccountBillingFields());
      restoredCount += 1;
      const ws = doc.data().workspaceId as string | undefined;
      if (ws) workspaces.add(ws);
    }
  }

  // The MCP service caches account lists against this stamp.
  for (const ws of workspaces) {
    await db.collection('workspaces').doc(ws).update({ connectionsModifiedAt: Timestamp.now() });
  }
  if (pausedCount > 0) {
    await captureServer(userId, EVENTS.PLAN_ACCOUNTS_PAUSED, {
      paused: pausedCount,
      tier: entitlements.tier,
    });
  }
  // The other paid plans too: a move down from Agency must leave no extra-account item.
  if (isPaidPlan(entitlements.tier)) {
    await syncExtraAccounts(userId, subscription);
  }
  return { paused: pausedCount, restored: restoredCount };
}

/**
 * Set the extra-account item on a live subscription to the accounts above
 * the plan's included ones, at that plan's extra-account price, or to none
 * on the plans without extras. Absolute, so repeating it is harmless. A no-op
 * without a paid plan. Items on a retired price (`strayItems`) are dropped.
 */
export async function syncExtraAccounts(
  userId: string,
  known?: Stripe.Subscription
): Promise<{ changed: boolean; quantity: number }> {
  const db = getAdminDb();
  const user = (await db.collection('users').doc(userId).get()).data();
  if (!hasPaidPro(user)) return { changed: false, quantity: 0 };
  const { live } = await accountsByAge(userId);
  const plan = paidPlanOf(user)!;
  const quantity = extraAccountQuantity(plan, live.length);

  const stripe = stripeClient();
  const subscription =
    known && known.id === user!.proSubscriptionId
      ? known
      : await retryStripeCall(() => stripe.subscriptions.retrieve(user!.proSubscriptionId as string));
  let droppedStray = false;
  for (const item of strayItems(subscription)) {
    try {
      await retryStripeCall(() =>
        stripe.subscriptionItems.del(item.id, { proration_behavior: 'create_prorations' })
      );
      droppedStray = true;
    } catch (error) {
      // error-reporting: log-only — a retired item left in place is retried by the next sync and the nightly reconcile; it must not stop the extra-account sync below.
      console.warn('[pro-subscription] could not drop stray item', subscription.id, item.id, error);
    }
  }
  const extraItem = subscription.items.data.find(
    (item) => plansPriceKind(item.price.id)?.item === 'extra_account'
  );
  const interval = (user?.proInterval as ProInterval | undefined) ?? 'month';
  const extraKind = plansPriceKind(extraItem?.price.id);
  // An item still on another plan's extra price (a plan change Stripe applied
  // without it) is moved to this plan's.
  const wrongPrice =
    extraKind?.item === 'extra_account' && billsExtraAccounts(plan) && extraKind.plan !== plan;

  if (!extraItem && quantity === 0) return { changed: droppedStray, quantity };
  if (extraItem && !wrongPrice && (extraItem.quantity ?? 0) === quantity) {
    return { changed: droppedStray, quantity };
  }

  if (!extraItem && billsExtraAccounts(plan)) {
    await retryStripeCall(() =>
      stripe.subscriptionItems.create({
        subscription: subscription.id,
        price: getExtraAccountPriceId(plan, interval),
        quantity,
        proration_behavior: 'create_prorations',
      })
    );
  } else if (extraItem && quantity === 0) {
    // A removed account is not credited back: the period is paid, as a
    // cancellation's is. The next renewal bills without it.
    await retryStripeCall(() => stripe.subscriptionItems.del(extraItem.id, { proration_behavior: 'none' }))
  } else if (extraItem && billsExtraAccounts(plan)) {
    const fewer = quantity < (extraItem.quantity ?? 0);
    await retryStripeCall(() =>
      stripe.subscriptionItems.update(extraItem.id, {
        quantity,
        ...(wrongPrice ? { price: getExtraAccountPriceId(plan, interval) } : {}),
        // Adding is charged from today; removing is never credited.
        proration_behavior: fewer ? 'none' : 'create_prorations',
      })
    );
  }
  return { changed: true, quantity };
}
