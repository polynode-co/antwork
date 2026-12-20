import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { emailDates } from '@/lib/emails/email-dates';
import { countBillableAccounts, countCommittedPosts, getPostQuotaSnapshot } from '@/lib/quota-helpers';
import {
  PAID_PLAN_NAMES,
  publicPlanId,
  PLANS,
  activeFoundingOfferEnd,
  activeYearlyOffer,
  activeGraceEnd,
  hasPaidPro,
  isComped,
  paidPlanOf,
  trialPlanOf,
  trialStatus,
  type PaidPlan,
} from './entitlements';
import { trialPlanFit } from './billing-link';
import {
  accountIdsPausedOnFree,
  enforcePlanAccountLimit,
  freeAccountSplitFacts,
  scheduledPostsOnPausingAccounts,
} from './pro-subscription';
import { holdPostsOverFree, planFreePostHold } from './trial-end-posts';
import { localDayFacts, localMomentFacts, userTimeZone } from './trial-deadline';
import { TRIAL_END_MONTHLY_OFFER_KIND, TRIAL_END_YEARLY_OFFER_KIND, trialEndOfferPrices, trialOfferPlan } from './trial-end-offer';
import { resolveTrialEndMonthlyOffer, yearlyOfferNow } from './trial-end-offer-server';
import { REVIEW_BONUS_DAYS, reviewBonusSites } from './review-bonus';
import { reviewBonusEligibilityFor } from './review-bonus-server';
import { money } from '@/lib/emails/lifecycle/trial-copy';

const DAY = 86_400_000;

/**
 * The trial's first month off (`trial-end-offer.ts`), as the trial emails
 * print it (`trial-offer-block.ts`): its percentage, the plan quoted, that
 * plan's first month and list price in each language, the deadline on the
 * reader's clock, and the yearly offer that runs alongside. Empty when there
 * is no offer for this person now, so the emails stay as before. A send that
 * carries it is the email's `trial_offer_shown`.
 */
export async function trialEndOfferFacts(
  userId: string,
  user: FirebaseFirestore.DocumentData,
  nowMs: number,
  timeZone: string
): Promise<Record<string, unknown>> {
  const [offer, yearly] = await Promise.all([resolveTrialEndMonthlyOffer(user, nowMs), yearlyOfferNow(user, nowMs)]);
  if (!offer) return {};
  const plan = trialOfferPlan(user);
  const { priceUsd, fullUsd } = trialEndOfferPrices(offer.percentOff, plan);
  return {
    monthly_offer_active: true,
    monthly_offer_percent: offer.percentOff,
    monthly_offer_plan_id: publicPlanId(plan),
    monthly_offer_plan_name: PAID_PLAN_NAMES[plan],
    monthly_offer_price_en: money('en', priceUsd),
    monthly_offer_price_es: money('es', priceUsd),
    monthly_offer_full_en: money('en', fullUsd),
    monthly_offer_full_es: money('es', fullUsd),
    monthly_offer_ends_at: new Date(offer.endsAt).toISOString(),
    ...localMomentFacts('monthly_offer_deadline', offer.endsAt, timeZone, nowMs),
    // The yearly path beside it: the trial-end first year off, or any
    // founding, Black Friday or launch offer; `null` for the list price.
    monthly_offer_yearly_percent: yearly?.percentOff ?? null,
    monthly_offer_yearly_kind: yearly?.kind ?? null,
  };
}

/**
 * The review bonus (`review-bonus.ts`) as the "trial ends soon" email prints
 * it: whether it is open to this reader, its days, and the external review
 * sites (`REVIEW_BONUS_SITES`, name and page) beside the testimonial. Once
 * per account, as the grant: someone already granted is not `available`.
 */
export function reviewBonusFacts(available: boolean): Record<string, unknown> {
  return {
    review_bonus_available: available,
    review_bonus_days: REVIEW_BONUS_DAYS,
    review_bonus_sites: available ? reviewBonusSites().map(({ name, url }) => ({ name, url })) : [],
  };
}

/** `trial_offer_shown` for an email that carries the offer. */
async function captureOfferEmail(userId: string, email: 'trial_ending' | 'trial_ended', facts: Record<string, unknown>, nowMs: number) {
  if (facts.monthly_offer_active !== true) return;
  const yearly = facts.monthly_offer_yearly_kind === 'trial_end';
  await captureServer(userId, EVENTS.TRIAL_OFFER_SHOWN, {
    placement: 'email',
    email,
    // The options the email showed: the first month off, and the first year off when it is on.
    offers: yearly ? [TRIAL_END_MONTHLY_OFFER_KIND, TRIAL_END_YEARLY_OFFER_KIND] : [TRIAL_END_MONTHLY_OFFER_KIND],
    percent_off: facts.monthly_offer_percent,
    ...(yearly ? { yearly_percent_off: facts.monthly_offer_yearly_percent } : {}),
    hours_to_deadline: Math.max(0, Math.round((Date.parse(String(facts.monthly_offer_ends_at)) - nowMs) / 3_600_000)),
  });
}

/**
 * The "your trial ends soon" moment, in days before the end: day 5 of a
 * 7-day trial. A trial shorter than this gets the notice on its first sweep.
 */
export const ENDING_NOTICE_DAYS = 2;

/**
 * The founding offer's reminder, in days before `foundingOfferEndsAt`. For
 * the migrated users the offer ends with their 30-day trial, so this comes
 * six days before the trial's own notice. 8, not 7, so the 2026-11-23 release
 * sends it that day instead of on the 24th (the copy reads `days_left`, and
 * the `foundingOfferEndingNotifiedAt` latch keeps it to one per user).
 */
export const FOUNDING_OFFER_NOTICE_DAYS = 8;

/**
 * The grace's two notices (`sweepFreeGrace`), in time before `freeGraceEndsAt`.
 * The migration's grace ends at 23:59:59 UTC, so "3 days and 10 hours" puts
 * the first on the afternoon of the third day before in Europe and the
 * morning in the Americas (Nov 27, 14:07 UTC), and 14 hours puts the second
 * on the day itself (Nov 30, 10:07 UTC). The sweep runs at :07.
 */
export const FREE_GRACE_NOTICE_MS = 3 * DAY + 10 * 60 * 60 * 1000;
export const FREE_GRACE_TODAY_MS = 14 * 60 * 60 * 1000;

/** "October 2026" / "octubre de 2026": the month someone started using Antwork, for the grace emails. */
function sinceFacts(createdAtMs: number): Record<string, string> {
  const month = (locale: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(createdAtMs);
  return { using_since_en: month('en-US'), using_since_es: month('es-ES') };
}

/**
 * Posts scheduled after the trial's end on the accounts Free would pause
 * (`scheduledPostsOnPausingAccounts`). No read at all when nothing is above Free's accounts.
 */
async function scheduledOnPaused(userId: string, accountsOverFree: number, trialEndMs: number): Promise<number> {
  return accountsOverFree > 0 ? scheduledPostsOnPausingAccounts(userId, trialEndMs) : 0;
}

/** When the trial began: `proTrialStartedAt`, else the document's birth (a sign-up trial). */
function trialStartMs(user: FirebaseFirestore.DocumentData, createdAtMs: number | null): number | null {
  const started = user.proTrialStartedAt as Timestamp | undefined;
  return typeof started?.toMillis === 'function' ? started.toMillis() : createdAtMs;
}

/**
 * What the emails say about posts against Free's monthly cap.
 *
 * `posts_in_trial` counts the trial, not the calendar month: a trial that
 * started on Oct 30 and is reminded on Nov 4 had its first two days in
 * October, and "you published 3 posts this month" from someone who published
 * 14 in the trial argues for Free. `posts_reset_on_*` is when the month's
 * count starts over, which is when a Free user past the cap can post again.
 */
async function postFacts(
  userId: string,
  trialWindow: { startMs: number | null; endMs: number }
): Promise<Record<string, number | string>> {
  const [snapshot, inTrial] = await Promise.all([
    getPostQuotaSnapshot(userId),
    trialWindow.startMs !== null && trialWindow.startMs < trialWindow.endMs
      ? countCommittedPosts(userId, { start: new Date(trialWindow.startMs), end: new Date(trialWindow.endMs) })
      : Promise.resolve(null),
  ]);
  const postsInTrial = inTrial ?? snapshot.used;
  const free = PLANS.free.postsPerMonth;
  return {
    posts_this_month: snapshot.used,
    posts_in_trial: postsInTrial,
    posts_over_free: Math.max(0, postsInTrial - free),
    free_posts_per_month: free,
    ...(snapshot.cycle ? emailDates('posts_reset_on', snapshot.cycle.end.getTime()) : {}),
  };
}

/**
 * What the trial emails say about the trial itself: which plan it gave, and
 * how long it was. The length is from `proTrialStartedAt` when it is stored
 * (every trial stamped since the trial could be any plan, and the migration's
 * 30 days), else from the document's birth, which is when a sign-up trial
 * started. `null` when neither is known; the emails then leave it out.
 */
function trialFacts(
  user: FirebaseFirestore.DocumentData,
  endMs: number,
  createdAtMs: number | null
): { trial_plan: string; trial_plan_id: string; trial_plan_name: string; trial_days: number | null } {
  const plan = trialPlanOf(user);
  const startMs = trialStartMs(user, createdAtMs);
  const days = startMs !== null && startMs < endMs ? Math.round((endMs - startMs) / DAY) : null;
  // `trial_plan` is the internal id analytics group by; `trial_plan_id` is the
  // public one (`pro`) the emails' links carry.
  return { trial_plan: plan, trial_plan_id: publicPlanId(plan), trial_plan_name: PAID_PLAN_NAMES[plan], trial_days: days };
}

/**
 * Which paid plan holds every account this user has connected (owner-level,
 * every workspace: `countBillableAccounts`). A trial is Pro's 5 accounts by
 * default, and someone with 7 who pays for Pro still has 2 paused, so the
 * emails name the smallest plan that keeps them all (`trialPlanFit`), with
 * its accounts and price from `plans.json`. While the trial's plan holds them
 * (`fits_trial_plan`), the emails keep pitching it.
 */
export function planFitFacts(accounts: number, trialPlan: PaidPlan): Record<string, string | number | boolean> {
  const { plan, fitsTrialPlan } = trialPlanFit(accounts, trialPlan);
  const p = PLANS[plan];
  return {
    accounts_connected: accounts,
    trial_plan_accounts: PLANS[trialPlan].accounts,
    accounts_over_trial_plan: Math.max(0, accounts - PLANS[trialPlan].accounts),
    fits_trial_plan: fitsTrialPlan,
    recommended_plan: PAID_PLAN_NAMES[plan],
    recommended_plan_id: publicPlanId(plan),
    recommended_plan_accounts: p.accounts,
    recommended_plan_price_monthly: p.monthlyUsd,
    recommended_plan_price_yearly: p.yearlyUsd,
  };
}

/**
 * No update this close to the end: the "you're on Free now" email follows
 * within hours and says what actually happened.
 */
export const UPDATE_CUTOFF_MS = 3 * 60 * 60 * 1000;

/** What the notice told the user, stored on `proTrialEndingStakes`. */
export interface EndingStakes {
  accounts: number;
  scheduledAfterEnd: number;
  accountsOverFree: number;
  postsToDrafts: number;
}

/** Posts still scheduled for after the trial's end: one aggregation, read every hour. */
export async function countScheduledAfter(userId: string, endMs: number): Promise<number> {
  const snapshot = await getAdminDb()
    .collection('posts')
    .where('ownerId', '==', userId)
    .where('status', '==', 'scheduled')
    .where('scheduledFor', '>=', Timestamp.fromMillis(endMs))
    .count()
    .get();
  return snapshot.data().count;
}

/**
 * Everything the notice (and its update) prints about this user's drop to
 * Free, plus the stakes to compare a later run against.
 */
async function noticeFacts(
  userId: string,
  user: FirebaseFirestore.DocumentData,
  endMs: number,
  nowMs: number,
  createdAtMs: number | null
): Promise<{ props: Record<string, unknown>; stakes: EndingStakes }> {
  const [accounts, posts, pausing, timeZone, scheduledAfterEnd, split] = await Promise.all([
    countBillableAccounts(userId),
    postFacts(userId, { startMs: trialStartMs(user, createdAtMs), endMs }),
    accountIdsPausedOnFree(userId),
    userTimeZone(user, userId),
    countScheduledAfter(userId, endMs),
    // Which accounts Free would keep and pause, by name, so the email says
    // which rather than "your newest".
    freeAccountSplitFacts(userId),
  ]);
  // Exactly what the drop will do to this user's queue, so the email
  // can name the number rather than describe the rule.
  const hold = await planFreePostHold({ userId, user, fromMs: endMs, pausingAccountIds: new Set(pausing) });
  const overFree = Math.max(0, accounts - PLANS.free.accounts);
  // The offer a yearly checkout would take now: the founding offer, or inside
  // the Black Friday window any trial (not paying), or a launch offer, so a
  // trial ending then leads with it. The copy quotes the offer's own
  // percentage (`offer_percent`), which differs between them.
  const offer = activeYearlyOffer(user, nowMs);
  const offerEnd = offer?.endsAt ?? null;
  // The first month off, open in the trial's last 2 days, next to any yearly offer.
  const monthly = await trialEndOfferFacts(userId, user, nowMs, timeZone);
  return {
    props: {
      days_left: Math.ceil((endMs - nowMs) / DAY),
      trial_ends_at: new Date(endMs).toISOString(),
      ...emailDates('trial_ends_on', endMs),
      // The exact end on the reader's clock: the sweep runs hourly, so
      // the queue is cut within the hour after this.
      ...localMomentFacts('trial_end', endMs, timeZone),
      // The day alone, on the same clock, for the subject line.
      ...localDayFacts('trial_end', endMs, timeZone),
      accounts,
      accounts_over_free: overFree,
      ...split,
      ...planFitFacts(accounts, trialPlanOf(user)),
      scheduled_on_paused: hold.onPausedAccounts,
      posts_to_drafts: hold.hold.length,
      posts_to_drafts_over_cap: hold.overCap,
      posts_to_drafts_paused: hold.onPausedAccounts,
      posts_kept_after_trial: hold.kept,
      ...posts,
      // The email leads with the offer's last call when it is still open.
      founding_offer_active: offerEnd !== null,
      founding_offer_days_left: offerEnd !== null ? Math.ceil((offerEnd - nowMs) / DAY) : null,
      offer_percent: offer?.percentOff ?? null,
      ...monthly,
    },
    stakes: { accounts, scheduledAfterEnd, accountsOverFree: overFree, postsToDrafts: hold.hold.length },
  };
}

/**
 * After the notice: if more accounts would now pause, or more posts go back
 * to drafts, than the notice said, fire `pro_trial_ending_updated` with the
 * new numbers. Once per user (`proTrialEndingUpdatedAt`), never inside
 * `UPDATE_CUTOFF_MS` of the end, never when things only got better.
 *
 * Cheap when nothing moved, which is nearly every run: one account count and
 * one post aggregation. The full plan (every queued post) is read only when
 * either changed.
 *
 * No stored stakes means no baseline: store today's and send nothing.
 * Comparing against zero would send each notice an "update" that only
 * restated it, under a "you have added to your setup" line that was not true.
 */
async function maybeSendUpdate(
  doc: FirebaseFirestore.QueryDocumentSnapshot,
  user: FirebaseFirestore.DocumentData,
  endMs: number,
  nowMs: number,
  facts: Record<string, unknown>,
  createdAtMs: number | null
): Promise<boolean> {
  if (user.proTrialEndingUpdatedAt) return false;
  if (endMs - nowMs < UPDATE_CUTOFF_MS) return false;
  const was = user.proTrialEndingStakes as EndingStakes | undefined;
  if (!was) {
    const { stakes } = await noticeFacts(doc.id, user, endMs, nowMs, createdAtMs);
    await doc.ref.update({ proTrialEndingStakes: stakes });
    return false;
  }
  const [accounts, scheduledAfterEnd] = await Promise.all([
    countBillableAccounts(doc.id),
    countScheduledAfter(doc.id, endMs),
  ]);
  if (accounts <= was.accounts && scheduledAfterEnd <= was.scheduledAfterEnd) return false;
  const { props, stakes } = await noticeFacts(doc.id, user, endMs, nowMs, createdAtMs);
  const worse = stakes.accountsOverFree > was.accountsOverFree || stakes.postsToDrafts > was.postsToDrafts;
  if (!worse) {
    // More accounts or posts, but within what Free keeps: move the baseline
    // so the next run compares against today.
    await doc.ref.update({ proTrialEndingStakes: stakes });
    return false;
  }
  await captureServer(doc.id, EVENTS.PRO_TRIAL_ENDING_UPDATED, {
    ...facts,
    ...props,
    accounts_over_free_before: was.accountsOverFree,
    posts_to_drafts_before: was.postsToDrafts,
  });
  await doc.ref.update({ proTrialEndingUpdatedAt: Timestamp.fromMillis(nowMs), proTrialEndingStakes: stakes });
  return true;
}

/**
 * The hourly trial sweep (Free/Pro plans).
 *
 * The trial is a date on the user document, so nothing in Stripe marks its
 * end. This does, once per user:
 *   - `ENDING_NOTICE_DAYS` before the end, `pro_trial_ending` with what the
 *     user used, which triggers the "your trial ends soon" email;
 *   - once it has ended, the accounts above Free's are paused, the queued
 *     posts Free would not allow go back to draft (`holdPostsOverFree`), and
 *     `pro_trial_ended` triggers the "you're on Free now" email.
 * Both carry the trial's plan and length (`trialFacts`), which the emails name;
 * the notice also counts exactly which queued posts the drop will move to
 * draft (`posts_to_drafts`, from `planFreePostHold`) and says whether the founding offer is
 * still open, and the move says whether it ran out with the trial.
 * A user who paid is skipped, and so is a comp (`accountAllowance: null`):
 * the migration stamps its 30-day trial on comped users too, and they never
 * drop to Free, so "your trial ends" and "you're on Free now" would both be
 * false. Latched by `proTrialEndingNotifiedAt` and
 * `proTrialEndedAt`, so a re-run sends nothing twice.
 *
 * Between the notice and the end, each run also checks whether the stakes
 * grew (`maybeSendUpdate`): more accounts to pause or more posts to move than
 * the notice said fires `pro_trial_ending_updated`, once.
 */
export async function sweepProTrials(nowMs: number = Date.now()): Promise<{
  ending: number;
  ended: number;
  updated: number;
}> {
  const db = getAdminDb();
  // One single-field range, so no composite index: trials ending from two
  // days ago (missed runs) to the notice horizon. Hourly, so the window is
  // read 24 times a day; two days of lookback bounds those reads while still
  // catching a day of missed runs.
  const snapshot = await db
    .collection('users')
    .where('proTrialEndsAt', '>', Timestamp.fromMillis(nowMs - 2 * DAY))
    .where('proTrialEndsAt', '<=', Timestamp.fromMillis(nowMs + ENDING_NOTICE_DAYS * DAY))
    .get();

  let ending = 0;
  let ended = 0;
  let updated = 0;
  for (const doc of snapshot.docs) {
    const user = doc.data();
    // `none` is paying or comped: no trial to end.
    if (trialStatus(user, nowMs) === 'none') continue;
    const endMs = (user.proTrialEndsAt as Timestamp).toMillis();
    const createdAtMs = doc.createTime ? doc.createTime.toMillis() : null;
    const facts = trialFacts(user, endMs, createdAtMs);
    try {
      if (endMs > nowMs) {
        if (user.proTrialEndingNotifiedAt) {
          if (await maybeSendUpdate(doc, user, endMs, nowMs, facts, createdAtMs)) updated += 1;
          continue;
        }
        const [{ props, stakes }, review] = await Promise.all([
          noticeFacts(doc.id, user, endMs, nowMs, createdAtMs),
          // The review bonus, still open to them: the email offers it in one line.
          reviewBonusEligibilityFor(doc.id, user, nowMs),
        ]);
        await captureServer(doc.id, EVENTS.PRO_TRIAL_ENDING, {
          ...facts,
          ...props,
          ...reviewBonusFacts(review === 'eligible'),
        });
        await captureOfferEmail(doc.id, 'trial_ending', props, nowMs);
        if (review === 'eligible') {
          await captureServer(doc.id, EVENTS.REVIEW_OFFER_SHOWN, {
            placement: 'email',
            email: 'trial_ending',
            days: REVIEW_BONUS_DAYS,
            sites: reviewBonusSites().length,
          });
        }
        await doc.ref.update({
          proTrialEndingNotifiedAt: Timestamp.fromMillis(nowMs),
          // What the notice told them, so a later sweep can tell whether it got worse.
          proTrialEndingStakes: stakes,
        });
        ending += 1;
      } else {
        if (user.proTrialEndedAt) continue;
        // Hourly, so this runs within the hour after the end the notice
        // printed to the minute.
        const moved = await enforcePlanAccountLimit(doc.id);
        // After the pause, so posts on the paused accounts go to draft too.
        const held = await holdPostsOverFree({ userId: doc.id, user, fromMs: nowMs });
        // Read after the move, so the count is against Free's cap: the email
        // says when posting resumes for someone already past it this month.
        const [posts, active, split, timeZone] = await Promise.all([
          getPostQuotaSnapshot(doc.id),
          countBillableAccounts(doc.id),
          // After the pause: the accounts it kept and paused, by name.
          freeAccountSplitFacts(doc.id),
          userTimeZone(user, doc.id),
        ]);
        // The first month off, still open for 48 hours after the end.
        const monthlyOffer = await trialEndOfferFacts(doc.id, user, nowMs, timeZone);
        await captureServer(
          doc.id,
          EVENTS.PRO_TRIAL_ENDED,
          {
            ...facts,
            posts_this_month: posts.used,
            free_posts_per_month: PLANS.free.postsPerMonth,
            ...(posts.cycle ? emailDates('posts_reset_on', posts.cycle.end.getTime()) : {}),
            // Every connected account, active or paused: zero means the email
            // asks them to connect one rather than to pick a plan.
            accounts: active + moved.paused,
            accounts_paused: moved.paused,
            ...(moved.paused > 0 ? split : {}),
            // The plan that brings every paused account back, not only the trial's.
            ...planFitFacts(active + moved.paused, trialPlanOf(user)),
            posts_moved_to_drafts: held.moved,
            posts_moved_over_cap: held.overCap,
            posts_moved_paused: held.onPausedAccounts,
            posts_kept_scheduled: held.kept,
            // Had the founding offer, and it has run out (it ends with the
            // migration's trial): the email says so in one line.
            founding_offer_ended: Boolean(user.foundingOfferEndsAt) && activeFoundingOfferEnd(user, nowMs) === null,
            ...monthlyOffer,
          },
          { set: { billing_model: 'plans', plan_tier: 'free' } }
        );
        await captureOfferEmail(doc.id, 'trial_ended', monthlyOffer, nowMs);
        await doc.ref.update({ proTrialEndedAt: Timestamp.fromMillis(nowMs) });
        ended += 1;
      }
    } catch (error) {
      await reportServerError(error, 'billing.pro_trial_sweep', { distinctId: doc.id });
    }
  }
  return { ending, ended, updated };
}

/**
 * The founding offer's reminder, once per user, `FOUNDING_OFFER_NOTICE_DAYS`
 * before `foundingOfferEndsAt`: `founding_offer_ending`, which triggers the
 * "your 50% off ends soon" email.
 *
 * Everyone whose offer is still open and who could still use it: a user on
 * the migration's trial, and a monthly payer (a kept price, or someone who
 * bought monthly during the trial), who takes it by switching to yearly.
 * Skipped: a comp (nothing to buy) and a yearly payer (already has it, and
 * the webhook clears the field then anyway). Latched by
 * `foundingOfferEndingNotifiedAt`.
 *
 * Reads: one user document per open offer inside the window, every day of
 * it, plus the accounts of those not yet notified.
 */
export async function sweepFoundingOffers(nowMs: number = Date.now()): Promise<{ offersEnding: number }> {
  const db = getAdminDb();
  const snapshot = await db
    .collection('users')
    .where('foundingOfferEndsAt', '>', Timestamp.fromMillis(nowMs))
    .where('foundingOfferEndsAt', '<=', Timestamp.fromMillis(nowMs + FOUNDING_OFFER_NOTICE_DAYS * DAY))
    .get();

  let offersEnding = 0;
  for (const doc of snapshot.docs) {
    const user = doc.data();
    if (user.foundingOfferEndingNotifiedAt || isComped(user)) continue;
    const paying = hasPaidPro(user);
    if (paying && user.proInterval === 'year') continue;
    const offerEnd = activeFoundingOfferEnd(user, nowMs);
    if (offerEnd === null) continue;
    try {
      const onTrial = trialStatus(user, nowMs) === 'active';
      const trialEndMs = onTrial ? (user.proTrialEndsAt as Timestamp).toMillis() : null;
      const accounts = await countBillableAccounts(doc.id);
      const overFree = Math.max(0, accounts - PLANS.free.accounts);
      const paid = paidPlanOf(user);
      await captureServer(doc.id, EVENTS.FOUNDING_OFFER_ENDING, {
        days_left: Math.ceil((offerEnd - nowMs) / DAY),
        offer_ends_at: new Date(offerEnd).toISOString(),
        ...emailDates('offer_ends_on', offerEnd),
        percent_off: PLANS.foundingOffer.percentOff,
        on_trial: onTrial,
        // Moved from the old model: unlimited posts until the offer ends.
        on_grace: !paying && activeGraceEnd(user, nowMs) !== null,
        paying,
        paid_plan: paid,
        paid_plan_name: paid ? PAID_PLAN_NAMES[paid] : null,
        ...(trialEndMs !== null
          ? { trial_ends_at: new Date(trialEndMs).toISOString(), ...emailDates('trial_ends_on', trialEndMs) }
          : {}),
        accounts,
        accounts_over_free: overFree,
        // Only a trial drops to Free; a payer's accounts stay live.
        scheduled_on_paused: trialEndMs !== null ? await scheduledOnPaused(doc.id, overFree, trialEndMs) : 0,
      });
      await doc.ref.update({ foundingOfferEndingNotifiedAt: Timestamp.fromMillis(nowMs) });
      offersEnding += 1;
    } catch (error) {
      await reportServerError(error, 'billing.founding_offer_sweep', { distinctId: doc.id });
    }
  }
  return { offersEnding };
}

/**
 * The end of the old model for the users the plans migration moved
 * (`freeGraceEndsAt`, set by the plans migration): until then they have
 * Free's accounts and unlimited posts; after it, Free's posts a month. Their
 * trial was spent and latched at the migration (`proTrialEndedAt`), so
 * `sweepProTrials` never writes to them, and without this nothing would say
 * the day it happens. Two events, once each per user:
 *   - `free_grace_ending`, `FREE_GRACE_NOTICE_MS` before the end;
 *   - `free_grace_ending_today`, `FREE_GRACE_TODAY_MS` before it.
 * A run that finds a user already inside the last 14 hours sends only the
 * second and latches both, so a missed day never sends the two together.
 *
 * Every qualifying user gets them, active or not (Iker, 2026-11-19): the
 * stakes (`posts_last_30d`, `scheduled_after_grace`, `scheduled_over_free`)
 * let the copy drop the numbers for someone with none. Skipped: a payer and a
 * comp (they never drop to Free), and anyone on a running trial (the trial
 * emails speak for that). Latched by `freeGraceEndingNotifiedAt` and
 * `freeGraceEndsTodayNotifiedAt`.
 *
 * At the end the queue goes the way a trial's end takes it (Iker,
 * 2026-11-19): within the hour after `freeGraceEndsAt`, the queued posts past
 * Free's posts in their month (and any on an account Free pauses) go back to
 * draft through `holdPostsOverFree`, stamped `trialHeldAt`, so an upgrade
 * puts them back (`restoreTrialHeldPosts`, from `syncProSubscription`).
 * `free_grace_ended` records it; latched by `freeGraceEndedAt`. A user on a
 * running trial is left to the trial's end, which does the same. The notices'
 * `posts_to_drafts` is that same hold, planned from the end with the accounts
 * Free pauses, so the number in the email is the number that moves.
 *
 * Reads: one user document per grace inside the window (the last 2 days to
 * ~3 days ahead), 24 times a day, plus two post reads per notified user and
 * the queue of each user whose grace ends.
 */
export async function sweepFreeGrace(
  nowMs: number = Date.now()
): Promise<{ graceEnding: number; graceEndsToday: number; graceEnded: number }> {
  const db = getAdminDb();
  // Ended up to two days ago (a missed run), like the trial sweep.
  const snapshot = await db
    .collection('users')
    .where('freeGraceEndsAt', '>', Timestamp.fromMillis(nowMs - 2 * DAY))
    .where('freeGraceEndsAt', '<=', Timestamp.fromMillis(nowMs + FREE_GRACE_NOTICE_MS))
    .get();

  let graceEnding = 0;
  let graceEndsToday = 0;
  let graceEnded = 0;
  for (const doc of snapshot.docs) {
    const user = doc.data();
    if (hasPaidPro(user) || isComped(user)) continue;
    if (trialStatus(user, nowMs, doc.createTime ? doc.createTime.toMillis() : null) === 'active') continue;
    const endMs = activeGraceEnd(user, nowMs);
    if (endMs === null) {
      if (user.freeGraceEndedAt) continue;
      try {
        // Within the hour after the end: what a trial's end does to the queue.
        const held = await holdPostsOverFree({ userId: doc.id, user, fromMs: nowMs });
        await captureServer(doc.id, EVENTS.FREE_GRACE_ENDED, {
          grace_ended_at: new Date((user.freeGraceEndsAt as Timestamp).toMillis()).toISOString(),
          free_posts_per_month: PLANS.free.postsPerMonth,
          posts_moved_to_drafts: held.moved,
          posts_moved_over_cap: held.overCap,
          posts_moved_paused: held.onPausedAccounts,
          posts_kept_scheduled: held.kept,
        });
        await doc.ref.update({ freeGraceEndedAt: Timestamp.fromMillis(nowMs) });
        graceEnded += 1;
      } catch (error) {
        await reportServerError(error, 'billing.free_grace_end', { distinctId: doc.id });
      }
      continue;
    }
    if (endMs - nowMs > FREE_GRACE_NOTICE_MS) continue;
    const today = endMs - nowMs <= FREE_GRACE_TODAY_MS;
    if (today ? user.freeGraceEndsTodayNotifiedAt : user.freeGraceEndingNotifiedAt) continue;
    try {
      const createdAtMs = doc.createTime ? doc.createTime.toMillis() : null;
      // The trial notice's facts, from the grace's end: accounts (and which
      // Free keeps or pauses, by name), the plan that holds them all, and the
      // exact hold the end will run (`posts_to_drafts`), so the email is as
      // specific as the trial's.
      const [{ props }, recent, total, timeZone] = await Promise.all([
        noticeFacts(doc.id, user, endMs, nowMs, createdAtMs),
        countCommittedPosts(doc.id, { start: new Date(nowMs - 30 * DAY), end: new Date(nowMs) }),
        createdAtMs !== null
          ? countCommittedPosts(doc.id, { start: new Date(createdAtMs), end: new Date(nowMs) })
          : Promise.resolve(0),
        userTimeZone(user, doc.id),
      ]);
      const free = PLANS.free.postsPerMonth;
      const offerEnd = activeFoundingOfferEnd(user, nowMs);
      const yearly = Number(props.recommended_plan_price_yearly);
      await captureServer(doc.id, today ? EVENTS.FREE_GRACE_ENDING_TODAY : EVENTS.FREE_GRACE_ENDING, {
        ...props,
        grace_ends_at: new Date(endMs).toISOString(),
        ...emailDates('grace_ends_on', endMs),
        ...localMomentFacts('grace_end', endMs, timeZone),
        free_posts_per_month: free,
        free_accounts: PLANS.free.accounts,
        // How they have used Antwork: since when, and how much.
        ...(createdAtMs !== null ? sinceFacts(createdAtMs) : {}),
        posts_total: total,
        posts_last_30d: recent,
        posts_last_30d_over_free: Math.max(0, recent - free),
        // Queued for after the end, and the part of it the end moves to draft.
        scheduled_after_grace: Number(props.posts_kept_after_trial) + Number(props.posts_to_drafts),
        scheduled_over_free: props.posts_to_drafts_over_cap,
        // The recommended plan's first year with the founding offer.
        recommended_plan_price_first_year: (yearly * (100 - PLANS.foundingOffer.percentOff)) / 100,
        founding_offer_active: offerEnd !== null,
        // Only the founding offer here, so the trial facts' offer gives way to it.
        offer_percent: offerEnd !== null ? PLANS.foundingOffer.percentOff : null,
        percent_off: PLANS.foundingOffer.percentOff,
        ...(offerEnd !== null ? { offer_ends_at: new Date(offerEnd).toISOString(), ...emailDates('offer_ends_on', offerEnd) } : {}),
      });
      const stamp = Timestamp.fromMillis(nowMs);
      await doc.ref.update(
        today ? { freeGraceEndsTodayNotifiedAt: stamp, freeGraceEndingNotifiedAt: user.freeGraceEndingNotifiedAt ?? stamp } : { freeGraceEndingNotifiedAt: stamp }
      );
      if (today) graceEndsToday += 1;
      else graceEnding += 1;
    } catch (error) {
      await reportServerError(error, 'billing.free_grace_sweep', { distinctId: doc.id });
    }
  }
  return { graceEnding, graceEndsToday, graceEnded };
}
