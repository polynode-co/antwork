'use client';

import { OfferCountdown } from '@/components/pricing/offer-countdown';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowDownUp, ArrowUpRight, Check, CircleX, CreditCard, Hourglass } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';
import { PLANS, PAID_PLANS, billsExtraAccounts, isPaidPlan, isPlanDowngrade, type PaidPlan } from '@/lib/billing/entitlements';
import { PLAN_COPY_VARS, money, planMoneyVars, usd } from '@/lib/billing/plan-copy-vars';
import { planPrice, type PlanCurrency } from '@/lib/billing/currency';
import { hasBillingToManage } from '@/lib/billing/billing-portal-access';
import { readBillingFocus, unlockPlanFor } from '@/lib/billing/billing-link';
import { accountLimitNotice, isAccountLimitCleared } from '@/lib/billing/account-limit-notice';
import { startProCheckout } from '@/lib/billing/start-pro-checkout';
import { startPlanTrial } from '@/lib/billing/start-plan-trial';
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure';
import type { PlansSummary } from '@/lib/billing/plans-summary';
import { CANCEL_FEEDBACK_MAX, CANCEL_REASONS, type CancelAnswer, type CancelReason } from '@/lib/billing/cancel-reason';
import { cn } from '@/lib/utils';
import { SettingsCard, SettingsSection } from '@/components/settings/settings-ui';
import { flatButtonClass } from '@/components/ui/flat-button';
import { usePlanCopy } from '@/components/pricing/plan-copy';
import { PlanMark } from '@/components/pricing/plan-mark';
import { planCardPrice, type CardPlan, type Interval } from '@/components/pricing/plan-prices';
import { formatTrialEnd, useTrialConsequence, useTrialEnding, useTrialTitle } from './trial-ending-banner';
import { monthlyOfferPrice } from '@/lib/billing/trial-end-offer';
import { useTrialPriceCopy, yearlySaving } from '@/lib/billing/trial-price-copy';
import { formatMinor, useSwitchPreview } from './use-switch-preview';
import { BillingUsage } from './billing-usage';
import { IntervalSwitch, PlanActionButton, PlanChangeTable, type PlanAction } from './plan-change-table';
import { ReferralSection } from './referral-section';
import { useHasInvoices } from './invoices-section';
import { goToSection } from '@/lib/reveal-in-scroller';

/** The moment's ring on the plan table when a button takes you there (`goToSection`). */
const TABLE_RING = ['ring-2', 'ring-flame', 'ring-offset-8', 'ring-offset-paper', 'rounded-[8px]', 'transition-shadow', 'duration-300'];

/**
 * Settings · Plan & billing (`?section=billing`), from the Pencil frames
 * dGxDU (a payer), E2xkIC (Free near its limits), w3qBo (a trial ending) and
 * Kb5SV (phone): the plan box (what they are on, what it costs or when it
 * ends, the one action, what the plan includes or what the next one adds),
 * then usage, the plan table, Refer a friend, and Cancel plan for a payer.
 *
 * A first purchase goes straight to Stripe Checkout, which is its own confirm
 * step. A live subscription changing plan or period confirms in the one
 * dialog, with Stripe's prorated amount, because the switch charges the saved
 * card at once. Moving to Free confirms in the same dialog and cancels at the
 * end of the paid period. The card, invoices and receipts stay in Stripe's
 * portal ("Card and invoices").
 *
 * Every plan prompt in the app, and every AI refusal, links here
 * (`billingHref`, `billingUrl`): `?plan=` makes that plan the box's action
 * and marks its column, `?reason=` says why they were sent, `?interval=`
 * opens on that period, `?success=` (back from checkout) says it worked.
 */
export function PlanBillingSection({ initial }: { initial: PlansSummary }) {
  const t = useTranslations('plans.billing');
  const tPage = useTranslations('plans.page');
  const tUpgrade = useTranslations('plans.upgrade');
  const copy = usePlanCopy();
  const locale = useLocale();
  const { user } = useAuth();
  const { subscription, refreshSubscription } = useSubscription();
  const params = useSearchParams();
  const focus = readBillingFocus(params);
  // The context's copy once it has one, so a cancel or resume shows at once.
  const plans = subscription?.plans ?? initial;
  const tier = plans.tier;
  /** A comp at a plan (`compPlan`): shown as that plan, on the house, with nothing to buy, switch or cancel. */
  const compPlan: PaidPlan | null = isPaidPlan(tier) && plans.comped === true ? tier : null;
  /** A lifetime plan (AppSumo codes, #2878): read as a comp at the plan it is named after, with its own lines and checklist. */
  const lifetime = compPlan !== null && plans.lifetime === true;
  /** The plan a live subscription pays for. */
  const paid: PaidPlan | null = isPaidPlan(tier) && compPlan === null ? tier : null;
  /** The plan the running trial gives (Pro unless another was chosen). */
  const trialPlan: PaidPlan | null = tier === 'trial' ? (plans.trialPlan ?? 'builder') : null;
  const offer = plans.yearlyOffer ?? null;
  const offerPercent = offer?.percentOff ?? null;
  /** The first month off a monthly plan after the trial; never shown next to a yearly offer. */
  const monthlyOffer = plans.monthlyOffer ?? null;
  const [interval, setBillingInterval] = useState<Interval>(
    // A payer opens on their own period; the founding offer, which only
    // yearly takes, opens on yearly; anyone else on monthly, as on /pricing.
    focus.interval ?? plans.proInterval ?? (offerPercent !== null ? 'year' : 'month')
  );
  const [busy, setBusy] = useState<string | null>(null);
  /** The open confirm: a paid plan to switch to, or Free. */
  const [confirming, setConfirming] = useState<CardPlan | null>(null);
  const accountsHeld = plans.accountsUsed + plans.accountsPaused;
  // Sent here by a connect refused at the account limit: the usage, and the
  // way out, at the top of the plan box. A trial's way out is a free switch.
  const limitNotice = accountLimitNotice(focus.reason, plans);
  // Read once: the days left and the reset date need a clock, and a render must not.
  const [nowMs] = useState(() => Date.now());
  const livePlan = hasBillingToManage(subscription);
  // After cancelling there is no plan to manage, but billing details and past
  // invoices are still the portal's (#3321): keep the button once the Stripe
  // customer has an invoice.
  const pastInvoices = useHasInvoices(!livePlan && Boolean(subscription?.stripeCustomerId));
  const canManage = livePlan || pastInvoices === true;
  const trialEnding = useTrialEnding({ announce: false });
  const trialConsequence = useTrialConsequence();
  const trialTitle = useTrialTitle();
  // `trial-price-copy`: the yearly saving in money, per plan, in place of the bare percent.
  const priceCopy = useTrialPriceCopy();
  const savingOf = (plan: PaidPlan) => copy.money(usd(yearlySaving(plan, copy.currency)));
  /** The plan the toggle's saving names: the one paid for, the trial's, else the first paid plan. */
  const togglePlan: PaidPlan = paid ?? trialPlan ?? compPlan ?? 'builder';
  // Off while the yearly offer applies: its own first-year line says what it takes off.
  const yearlySavingLine =
    priceCopy && offerPercent === null
      ? (plan: CardPlan) => (isPaidPlan(plan) ? t('change.yearlySavesPlan', { amount: savingOf(plan) }) : null)
      : undefined;

  // Ask Stripe on every visit rather than trusting the webhook to have
  // landed: back from Checkout it usually has not yet, and on dev it never
  // does (IAP answers Stripe with a 401). Then read the summary again.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const success = params.get('success');
    (async () => {
      try {
        const response = await fetch('/api/billing/pro/refresh', {
          method: 'POST',
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        if (!response.ok) throw await apiResponseError(response, 'Could not refresh the plan');
        const { live } = (await response.json()) as { live?: boolean };
        if (cancelled) return;
        await refreshSubscription();
        // A switch (`plan_changed`) is done before the redirect. A new plan
        // is only claimed once Stripe shows it in force; until then the
        // payment is received but not yet on the account.
        if (success === 'plan_changed' || (success === 'pro_started' && live)) toast.success(tPage('toast.updated'));
        else if (success === 'pro_started') toast.message(tPage('toast.confirming'));
      } catch (error) {
        // The webhook remains the backstop; the section shows what it has.
        reportClientFailure(error, 'billing.plan_page_refresh');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, [user?.uid]);

  /**
   * The plan a limit or a named plan sent them to (#2642): the plan box's
   * action and what it unlocks, so the way out is one click from landing.
   * The link's plan, else the plan that answers its reason
   * (`recommendedPlan`). Never the plan they already pay for, and nothing
   * for a comp, which has nothing to buy.
   */
  const unlockPlan = unlockPlanFor(focus, { tier, comped: compPlan !== null, paid, trialPlan, accountsHeld });

  // A link that named a plan the box does not already offer lands on its column.
  useEffect(() => {
    if (!focus.plan || unlockPlan) return;
    document.getElementById(`plan-col-${focus.plan}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focus.plan, unlockPlan]);

  const date = (iso: string | null, withYear = true) =>
    iso
      ? new Date(iso).toLocaleDateString(locale, {
          day: 'numeric',
          month: 'long',
          ...(withYear ? { year: 'numeric' } : {}),
          // Every stored end is UTC, as the emails print it: 23:59 UTC on
          // November 30 must not read as December 1 in Madrid.
          timeZone: 'UTC',
        })
      : '';
  /** "3 Dec": the mono lines and the table's subs. */
  const shortDate = (iso: string | null, withYear = false) =>
    iso
      ? new Date(iso).toLocaleDateString(locale, {
          day: 'numeric',
          month: 'short',
          ...(withYear ? { year: 'numeric' } : {}),
          timeZone: 'UTC',
        })
      : '';

  const choose = async (plan: PaidPlan) => {
    if (!user) return;
    setBusy(plan);
    try {
      // `/billing` is the stable return: it forwards `success` here.
      await startProCheckout(user, plan, interval, '/billing');
    } catch (error) {
      if (error instanceof ApiResponseError && error.code === 'card_declined') {
        // The card, not us: say so, keep the plan, offer the card page.
        toast.error(tPage('toast.declined'));
        setConfirming(null);
      } else {
        reportClientFailure(error, 'billing.plan_page_checkout');
        toast.error(tUpgrade('failed'));
      }
      setBusy(null);
    }
  };

  /** Try a plan with no card: the account's one trial, or the running one moved to it (same end). */
  const tryPlan = async (plan: PaidPlan) => {
    if (!user) return;
    setBusy(plan);
    try {
      const trial = await startPlanTrial(user, plan);
      await refreshSubscription();
      toast.success(tUpgrade('trialOn', { plan: tPage(`tier.${trial.trialPlan}`), date: date(trial.trialEndsAt, false) }));
    } catch (error) {
      reportClientFailure(error, 'billing.plan_page_trial');
      toast.error(tUpgrade('trialFailed'));
    } finally {
      setBusy(null);
    }
  };

  const setCancellation = async (cancel: boolean, answer?: CancelAnswer) => {
    if (!user) return;
    setBusy(cancel ? 'cancel' : 'resume');
    try {
      const response = await fetch('/api/billing/pro/cancel', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await user.getIdToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          resume: !cancel,
          ...(cancel && answer?.reason ? { reason: answer.reason } : {}),
          ...(cancel && answer?.feedback ? { feedback: answer.feedback } : {}),
        }),
      });
      if (!response.ok) throw await apiResponseError(response, 'Could not change the plan');
      await refreshSubscription();
      toast.success(cancel ? tPage('toast.cancelled') : tPage('toast.resumed'));
      setConfirming(null);
    } catch (error) {
      reportClientFailure(error, 'billing.plan_page_cancel');
      toast.error(tPage('toast.failed'));
    } finally {
      setBusy(null);
    }
  };

  const openPortal = async () => {
    if (!user || !subscription?.stripeCustomerId) return;
    setBusy('portal');
    try {
      const { StripeService } = await import('@/services/stripe-service');
      const { url } = await StripeService.createCustomerPortalSession(
        { customerId: subscription.stripeCustomerId, returnUrl: `${window.location.origin}/billing` },
        await user.getIdToken()
      );
      window.location.href = url;
    } catch (error) {
      reportClientFailure(error, 'billing.plan_page_portal');
      toast.error(tPage('toast.portalFailed'));
      setBusy(null);
    }
  };

  /**
   * "Change plan" and "Switch to yearly" take you to the plan table. Not
   * `scrollIntoView`: on desktop it recorded as a dead click, no scroll at all
   * (#3684). `goToSection` sets the Settings scroller's `scrollTop`, then
   * focuses and rings the table, so the press shows even when it is on screen.
   */
  const scrollToTable = () => {
    const table = document.getElementById('change-plan');
    if (table) goToSection(table, TABLE_RING);
  };

  /** "Pro", or "Pro trial" for a trial's plan. */
  const tierName = trialPlan ? tPage('tier.trial', { plan: tPage(`tier.${trialPlan}`) }) : tPage(`tier.${tier}`);
  const working = tPage('working');

  // --- What each plan's button does ------------------------------------------

  /** The one action for a plan, as the table's foot and the plan box show it. */
  const actionFor = (plan: CardPlan): PlanAction | null => {
    const tone: PlanAction['tone'] = focus.plan === plan ? 'primary' : 'neutral';
    const disabled = busy !== null || !user;
    if (plan === 'free') {
      if (tier === 'comped' || compPlan) return null;
      if (tier === 'free') return { kind: 'current', tone: 'current', label: tPage('cards.current') };
      if (tier === 'trial') {
        return {
          kind: 'current',
          tone: 'current',
          label: tPage('cards.freeFrom', { date: shortDate(plans.trialEndsAt) }),
          sub: tPage('cards.nothingToDo'),
        };
      }
      if (plans.cancelAtPeriodEnd) {
        return { kind: 'current', tone: 'current', label: tPage('cards.movingToFree', { date: shortDate(plans.currentPeriodEnd) }) };
      }
      return {
        kind: 'free',
        tone: 'neutral',
        label: tPage('cards.moveToFree'),
        sub: plans.currentPeriodEnd ? t('change.fromDate', { date: shortDate(plans.currentPeriodEnd) }) : null,
        onClick: () => setConfirming('free'),
        disabled: busy !== null,
      };
    }
    const name = tPage(`tier.${plan}`);
    // A comp: its own plan is current at either period, and nothing else is for sale.
    if (compPlan) {
      return plan === compPlan ? { kind: 'current', tone: 'current', label: tPage('cards.current') } : null;
    }
    if (paid === plan && plans.proInterval === interval) {
      return { kind: 'current', tone: 'current', label: tPage('cards.current') };
    }
    if (plans.scheduledPlan === plan && plans.scheduledInterval === interval) {
      return { kind: 'current', tone: 'current', label: tPage('cards.movingToFree', { date: shortDate(plans.currentPeriodEnd) }) };
    }
    if (paid) {
      // A live subscription: the switch is confirmed in the dialog.
      const down = isPlanDowngrade({ plan: paid, interval: plans.proInterval ?? 'month' }, { plan, interval });
      return {
        kind: 'switch',
        tone,
        label:
          paid === plan
            ? tPage(interval === 'year' ? 'cards.switchToYearly' : 'cards.switchToMonthly')
            : tPage('cards.switchTo', { plan: name }),
        sub: down && plans.currentPeriodEnd ? t('change.fromDate', { date: shortDate(plans.currentPeriodEnd) }) : t('change.differenceToday'),
        onClick: () => setConfirming(plan),
        disabled,
      };
    }
    if (plan === trialPlan && focus.plan !== plan) {
      return { kind: 'current', tone: 'current', label: t('change.yourTrial') };
    }
    const checkout = (label: string): PlanAction => ({
      kind: 'checkout',
      tone,
      label: busy === plan ? tUpgrade('starting') : label,
      sub: t('change.stripeCheckout'),
      onClick: () => void choose(plan),
      disabled,
    });
    // The founding offer is bought, never tried: every paid plan goes to
    // checkout, which applies the coupon on yearly (`createProCheckoutSession`).
    if (offerPercent !== null) {
      const own = plan === trialPlan;
      if (interval === 'year') {
        return checkout(tPage(own ? 'cards.keepOffer' : 'cards.getOffer', { plan: name, percent: offerPercent }));
      }
      return checkout(own ? tPage('cards.keep', { plan: name }) : tPage('cards.get', { plan: name }));
    }
    // Inside the trial another plan is bought straight away, the way the
    // trial's own plan is (a limit sends people here mid-purchase); moving the
    // trial there for free, same end date, is the link under the button.
    if (plans.canTrial && trialPlan && plan !== trialPlan) {
      return {
        ...checkout(tPage('cards.get', { plan: name })),
        alt: {
          label: tPage('cards.switchTrialAlt', { date: shortDate(plans.trialEndsAt) }),
          onClick: () => void tryPlan(plan),
          disabled,
        },
      };
    }
    // The account's one trial not started yet: another paid plan is tried, not bought.
    if (plans.canTrial && plan !== trialPlan) {
      return {
        kind: 'trial',
        tone,
        label: busy === plan ? working : trialPlan ? tPage('cards.switchTrial', { plan: name }) : tPage('cards.startTrial', PLAN_COPY_VARS),
        sub: trialPlan
          ? tPage('cards.switchTrialSub', { date: shortDate(plans.trialEndsAt) })
          : tPage('cards.startTrialSub', PLAN_COPY_VARS),
        onClick: () => void tryPlan(plan),
        disabled,
      };
    }
    // No paid plan yet: Stripe Checkout is the confirm step.
    return checkout(plan === trialPlan ? tPage('cards.keep', { plan: name }) : tPage('cards.get', { plan: name }));
  };

  /** The per-month price a plan's button quotes at the period shown, with its currency sign. */
  const perMonth = (plan: PaidPlan) =>
    copy.money(planCardPrice(plan, interval, interval === 'year' ? offerPercent : null, copy.currency).price);
  /**
   * The box button's words: the price a month, or with a yearly offer the
   * whole first year ("Upgrade to Pro · $90 first year"), so the 50% never
   * reads as a monthly price.
   */
  const buttonLabel = (key: 'upgradeTo' | 'keepTo', plan: PaidPlan) => {
    const first = interval === 'year' ? planCardPrice(plan, interval, offerPercent, copy.currency).firstYear : null;
    return first
      ? t(key === 'upgradeTo' ? 'plan.upgradeToFirstYear' : 'plan.keepToFirstYear', { plan: tPage(`tier.${plan}`), price: copy.money(first) })
      : t(`plan.${key}`, { plan: tPage(`tier.${plan}`), price: perMonth(plan) });
  };

  /**
   * The plan box's one action: a payer changes plan (or keeps it, when it is
   * ending); a trial keeps its plan; Free upgrades to the next plan. A link's
   * plan, or the plan its reason needs, takes the place of the default.
   */
  const boxAction = (): { action: PlanAction; target: PaidPlan | null } | null => {
    if (compPlan || tier === 'comped') return null;
    if (paid) {
      if (plans.cancelAtPeriodEnd || plans.scheduledPlan) {
        return {
          target: null,
          action: {
            kind: 'resume',
            tone: 'neutral',
            label: busy === 'resume' ? working : tPage('keepPlan', { plan: tierName }),
            onClick: () => void setCancellation(false),
            disabled: busy !== null,
          },
        };
      }
      const switchTo = unlockPlan ? actionFor(unlockPlan) : null;
      if (unlockPlan && switchTo && switchTo.kind !== 'current') return { target: unlockPlan, action: { ...switchTo, tone: 'primary' } };
      return { target: null, action: { kind: 'scroll', tone: 'neutral', label: t('plan.changePlan'), onClick: scrollToTable } };
    }
    const target: PaidPlan = unlockPlan ?? trialPlan ?? 'builder';
    if (target === trialPlan) {
      return {
        target,
        action: {
          kind: 'checkout',
          tone: 'primary',
          label: busy === target ? tUpgrade('starting') : buttonLabel('keepTo', target),
          sub: t('change.stripeCheckout'),
          onClick: () => void choose(target),
          disabled: busy !== null || !user,
        },
      };
    }
    const action = actionFor(target);
    if (!action) return null;
    return {
      target,
      action: {
        ...action,
        tone: 'primary',
        label:
          action.kind === 'checkout' && busy !== target
            ? buttonLabel('upgradeTo', target)
            : action.label,
      },
    };
  };
  const box = boxAction();

  // --- The plan box's top rows -------------------------------------------------

  const notices: Array<{ key: string; icon: ReactNode; body: ReactNode; action?: ReactNode }> = [];
  const warnIcon = <AlertTriangle className="mt-[1px] h-4 w-4 shrink-0 text-flame" aria-hidden />;
  if (plans.pastDue) {
    notices.push({
      key: 'past-due',
      icon: warnIcon,
      body: tPage('pastDue'),
      action: (
        <button type="button" onClick={openPortal} disabled={busy !== null} className={flatButtonClass('neutral', 'sm')}>
          {tPage('updateCard')}
        </button>
      ),
    });
  }
  // A trial's last days, or a cancelled plan's (#3399): the same drop to Free.
  if (trialEnding?.showBanner && (trialEnding.kind === 'plan' ? plans.cancelAtPeriodEnd : tier === 'trial')) {
    notices.push({
      key: 'trial',
      icon: <Hourglass className="mt-[1px] h-4 w-4 shrink-0 text-flame" aria-hidden />,
      body: (
        <>
          <span className="block font-semibold">{trialTitle(trialEnding)}</span>
          <span className="text-ink-soft">{trialConsequence(trialEnding)}</span>
        </>
      ),
    });
  }
  // A trial whose plan can move up for free: said in its own row below, with the button.
  const switchTrialNext: PaidPlan | null =
    tier === 'trial' && trialPlan && plans.canTrial && plans.accountLimit !== null
      ? limitNotice?.kind === 'switch_trial'
        ? limitNotice.next
        : accountsHeld >= plans.accountLimit - 1
          ? (PAID_PLANS[PAID_PLANS.indexOf(trialPlan) + 1] ?? null)
          : null
      : null;
  if (limitNotice && limitNotice.kind === 'upgrade') {
    notices.push({
      key: 'limit',
      icon: warnIcon,
      body: (
        <span data-testid="account-limit-notice">
          {tUpgrade('accountUsage', { used: limitNotice.used, limit: limitNotice.limit, plan: tPage(`tier.${limitNotice.plan}`) })}
        </span>
      ),
    });
  } else if (focus.reason && !limitNotice && !isAccountLimitCleared(focus.reason, plans)) {
    notices.push({ key: 'reason', icon: warnIcon, body: tUpgrade(`reason.${focus.reason}`, planMoneyVars(copy.currency, locale)) });
  } else if (tier === 'free' && notices.length === 0) {
    // Free near its limits (E2xkIC): the usage, and the two ways on.
    const accountsFull = plans.accountLimit !== null && plans.accountsUsed >= plans.accountLimit;
    const postsNear = plans.postsPerMonth !== null && plans.postsUsed >= Math.ceil(plans.postsPerMonth * 0.8);
    const vars = {
      accounts: plans.accountsUsed,
      accountLimit: plans.accountLimit ?? 0,
      posts: plans.postsUsed,
      postLimit: plans.postsPerMonth ?? 0,
      plan: tierName,
    };
    const line = accountsFull && postsNear
      ? t('plan.nearLimit', vars)
      : accountsFull
        ? t('plan.nearLimitAccounts', vars)
        : postsNear
          ? t('plan.nearLimitPosts', vars)
          : null;
    if (line) notices.push({ key: 'near', icon: warnIcon, body: line });
  }

  // --- The plan box ------------------------------------------------------------

  const trialDaysLeft = plans.trialEndsAt
    ? Math.max(0, Math.ceil((Date.parse(plans.trialEndsAt) - nowMs) / 86_400_000))
    : 0;
  /** The plan whose checklist the box shows, and how it is introduced. */
  const listPlan: PaidPlan = paid ?? compPlan ?? box?.target ?? trialPlan ?? 'builder';
  const listLabel =
    paid || compPlan
      ? t('plan.includes', { plan: tPage(`tier.${listPlan}`) })
      : trialPlan && listPlan === trialPlan
        ? t('plan.keepOn', { plan: tPage(`tier.${listPlan}`) })
        : t('plan.unlocks', { plan: tPage(`tier.${listPlan}`) });
  // A lifetime tier has its own accounts and storage, X through credits and
  // no billed extras, so not the plan card it is named after. Lifetime Agency
  // adds the Agency features.
  const features = lifetime
    ? [
        t('plan.lifetimeFeatures.accounts', { count: plans.accountLimit ?? 0 }),
        t('plan.lifetimeFeatures.storage', { gb: plans.mediaStorageGb ?? 0 }),
        t('plan.lifetimeFeatures.posts'),
        t('plan.lifetimeFeatures.tools'),
        t('plan.lifetimeFeatures.team'),
        ...(tier === 'agency' ? [t('plan.lifetimeFeatures.agency')] : []),
      ]
    : copy.features(listPlan, interval);
  const description = paid
    ? t('plan.descPaid')
    : lifetime
      ? t('plan.descLifetime')
      : compPlan || tier === 'comped'
      ? t('plan.descComped')
      : tier === 'trial'
        ? t('plan.descTrial')
        : t('plan.descFree');

  /** The founding offer's plan line: the plan they pay for, try or are pointed at. */
  const offerPlan: PaidPlan = paid ?? box?.target ?? trialPlan ?? 'builder';
  const offerFirst = offerPercent !== null ? planCardPrice(offerPlan, 'year', offerPercent, copy.currency).firstYear : null;
  const switchToYearly = () => {
    setBillingInterval('year');
    if (paid && plans.proInterval === 'month') setConfirming(paid);
    else scrollToTable();
  };

  // --- Usage -----------------------------------------------------------------

  const now = new Date(nowMs);
  // The server meters posts per calendar month in UTC, and dates print in UTC.
  const resets = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();

  const currentColumn: CardPlan | null = paid ?? trialPlan ?? compPlan ?? (tier === 'free' ? 'free' : null);
  const showsCancel = paid !== null && !plans.cancelAtPeriodEnd && !plans.scheduledPlan;
  const pausedOnFree = Math.max(0, plans.accountsUsed - PLANS.free.accounts);

  return (
    <>
      <SettingsSection
        id="billing"
        title={t('plan.title')}
        description={description}
        action={
          canManage ? (
            <button type="button" onClick={openPortal} disabled={busy !== null} className={flatButtonClass('neutral', 'sm')}>
              <CreditCard className="h-3.5 w-3.5" aria-hidden />
              {busy === 'portal' ? working : tPage('portal')}
              <ArrowUpRight className="h-3 w-3 text-ink-warm" aria-hidden />
            </button>
          ) : undefined
        }
      >
        <SettingsCard>
          {notices.map((notice) => (
            <div
              key={notice.key}
              role="status"
              className="flex flex-col gap-3 bg-flame-tint px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="flex min-w-0 items-start gap-3 font-sans text-[13px] leading-[19px] text-ink">
                {notice.icon}
                <span className="min-w-0">{notice.body}</span>
              </p>
              {notice.action}
            </div>
          ))}

          <div className="grid gap-5 px-4 py-5 md:grid-cols-[1fr_1fr_auto] md:items-end md:gap-6">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-flame">
                [{tier === 'trial' ? t('plan.yourTrial') : t('plan.yourPlan')}]
              </span>
              <span className="flex items-center gap-2.5 pt-1">
                {tier !== 'comped' && (
                  <span className="md:hidden">
                    <PlanMark plan={paid ?? trialPlan ?? compPlan ?? 'free'} size={22} />
                  </span>
                )}
                <span className="font-ibm-plex text-[30px] font-light leading-[1.1] tracking-[-0.5px] text-ink md:text-[34px]">
                  {tierName}
                </span>
              </span>
              <span className="font-sans text-[12.5px] text-ink-muted">
                {paid
                  ? t('plan.billed', { period: plans.proInterval ?? 'month', count: PLANS[paid].accounts })
                  : trialPlan
                    ? t('plan.trialSub', { count: PLANS[trialPlan].accounts })
                    : lifetime
                      ? t('plan.lifetimeSub', { codes: plans.lifetimeCodes ?? 1, max: PLANS.lifetime.maxCodes })
                      : compPlan || tier === 'comped'
                        ? t('plan.compedSub')
                        : t('plan.freeSub')}
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              {paid && <PaidFigures plans={plans} plan={paid} shortDate={shortDate} />}
              {trialPlan && (
                <>
                  <BigFigure figure={String(trialDaysLeft)} unit={t('plan.daysLeft', { count: trialDaysLeft })} />
                  <MonoLine>{t('plan.trialEnds', { date: shortDate(plans.trialEndsAt) })}</MonoLine>
                </>
              )}
              {(compPlan || tier === 'comped') && <BigFigure figure={copy.money('0')} unit={t('plan.perMonth')} />}
              {lifetime && <MonoLine>{t('plan.lifetimeX')}</MonoLine>}
              {tier === 'free' && (
                <>
                  <BigFigure figure={copy.money('0')} unit={t('plan.perMonth')} />
                  <MonoLine>
                    {plans.graceEndsAt
                      ? t('plan.freeGraceFacts', { ...PLAN_COPY_VARS, date: shortDate(plans.graceEndsAt) })
                      : t('plan.freeFacts', PLAN_COPY_VARS)}
                  </MonoLine>
                </>
              )}
            </div>

            {box && (
              <div className="flex flex-col items-stretch gap-1.5 md:items-end">
                <PlanActionButton
                  // The trial row below already offers the free switch to this plan.
                  action={switchTrialNext === box.target ? { ...box.action, alt: undefined } : box.action}
                  className={cn(box.action.tone === 'primary' && 'h-9 px-4 text-[13px]')}
                />
                {box.action.sub && <MonoLine className="md:text-right">{box.action.sub}</MonoLine>}
              </div>
            )}
          </div>

          {switchTrialNext && trialPlan && plans.accountLimit !== null && (
            <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex min-w-0 items-start gap-3 font-sans text-[13px] leading-[19px] text-ink">
                <ArrowDownUp className="mt-[2px] h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                <span data-testid={limitNotice?.kind === 'switch_trial' ? 'account-limit-notice' : undefined}>
                  {/* Sent here by a refused connect: the limit is reached, said as the connect said it. */}
                  {tUpgrade(limitNotice?.kind === 'switch_trial' ? 'accountUsageTrial' : 'accountUsageTrialNear', {
                    used: plans.accountsUsed,
                    limit: plans.accountLimit,
                    plan: tPage(`tier.${trialPlan}`),
                    next: tPage(`tier.${switchTrialNext}`),
                    nextLimit: PLANS[switchTrialNext].accounts,
                  })}
                </span>
              </p>
              <button
                type="button"
                onClick={() => void tryPlan(switchTrialNext)}
                disabled={busy !== null || !user}
                className={flatButtonClass('neutral', 'sm', 'self-start sm:self-auto')}
              >
                {busy === switchTrialNext ? working : tUpgrade('accountUsageTrialAction', { next: tPage(`tier.${switchTrialNext}`) })}
              </button>
            </div>
          )}

          <div className="flex flex-col gap-3 px-4 py-4">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-ink-warm">{listLabel}</span>
            <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <li key={feature} className="flex items-start gap-2 font-sans text-[13px] leading-[18px] text-ink">
                  <Check className="mt-[2px] h-3.5 w-3.5 shrink-0 text-[#3F7D58]" aria-hidden />
                  {feature}
                </li>
              ))}
            </ul>
          </div>

          {offerPercent !== null && offer && (
            <div className="flex flex-col gap-3 bg-flame-tint px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="min-w-0 font-sans text-[13px] leading-[19px] text-ink">
                <span className="mr-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-flame">
                  [{t(
                    offer.kind === 'launch'
                      ? 'offer.launchLabel'
                      : offer.kind === 'black_friday'
                        ? 'offer.blackFridayLabel'
                        : offer.kind === 'holiday'
                          ? 'offer.holidayLabel'
                        : offer.kind === 'trial_end'
                          ? 'offer.monthlyLabel'
                          : 'offer.label'
                  )}]
                </span>
                {offerFirst &&
                  t('offer.plan', {
                    plan: tPage(`tier.${offerPlan}`),
                    first: copy.money(offerFirst),
                    full: copy.money(usd(planPrice(offerPlan, 'year', copy.currency))),
                  })}{' '}
                {t('offer.text', { percent: offerPercent, date: shortDate(offer.endsAt) })}{' '}
                <OfferCountdown
                  endsAt={offer.endsAt}
                  className="font-mono text-[11px] text-flame"
                  format={(left) => t('offer.endsIn', { ...left })}
                />
              </p>
              {interval !== 'year' || (paid && plans.proInterval === 'month') ? (
                <button
                  type="button"
                  onClick={switchToYearly}
                  disabled={busy !== null}
                  className={flatButtonClass('neutral', 'sm', 'self-start sm:self-auto')}
                >
                  {paid ? t('offer.switchToYearly') : t('offer.seeYearly')}
                </button>
              ) : null}
            </div>
          )}

          {monthlyOffer && (
            <div className="flex flex-col gap-3 bg-flame-tint px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="min-w-0 font-sans text-[13px] leading-[19px] text-ink">
                <span className="mr-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-flame">
                  [{t('offer.monthlyLabel')}]
                </span>
                {t('offer.monthlyText', {
                  plan: tPage('tier.builder'),
                  percent: monthlyOffer.percentOff,
                  price: copy.money(usd(monthlyOfferPrice(monthlyOffer.percentOff, copy.currency))),
                  full: copy.money(usd(planPrice('builder', 'month', copy.currency))),
                  date: formatTrialEnd(monthlyOffer.endsAt, locale),
                })}{' '}
                <OfferCountdown
                  endsAt={monthlyOffer.endsAt}
                  className="font-mono text-[11px] text-flame"
                  format={(left) => t('offer.endsIn', { ...left })}
                />
              </p>
              {interval !== 'month' ? (
                <button
                  type="button"
                  onClick={() => {
                    setBillingInterval('month');
                    scrollToTable();
                  }}
                  disabled={busy !== null}
                  className={flatButtonClass('neutral', 'sm', 'self-start sm:self-auto')}
                >
                  {t('offer.seeMonthly')}
                </button>
              ) : null}
            </div>
          )}
        </SettingsCard>
      </SettingsSection>

      <BillingUsage plans={plans} postsResetOn={shortDate(resets)} shortDate={(iso) => shortDate(iso)} />

      <SettingsSection
        id="change-plan"
        focusable
        title={t('change.title')}
        description={paid ? t('change.descPaid') : t('change.descFree')}
        action={
          <IntervalSwitch
            value={interval}
            onChange={(value) => {
              // A confirm is for one plan at one period; changing the period closes it.
              setBillingInterval(value);
              setConfirming(null);
            }}
            save={
              offerPercent !== null
                ? t('change.yearlyOffer', { percent: offerPercent })
                : priceCopy
                  ? t('change.yearlySaveMoney', { amount: savingOf(togglePlan) })
                  : t('change.yearlySave', { percent: PLAN_COPY_VARS.yearlySave })
            }
          />
        }
      >
        <PlanChangeTable
          interval={interval}
          offerPercent={offerPercent}
          current={currentColumn}
          highlighted={focus.plan}
          actionFor={actionFor}
          yearlySavingLine={yearlySavingLine}
        />
      </SettingsSection>

      <ReferralSection />

      {showsCancel && paid && (
        <SettingsSection id="cancel-plan" title={t('cancel.title')}>
          <SettingsCard danger>
            <div className="flex flex-col gap-3 px-4 py-3.5 md:flex-row md:items-center md:justify-between md:gap-8">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-sans text-[13.5px] font-medium text-ink">{t('cancel.rowTitle')}</span>
                <span className="font-sans text-[12px] leading-[17px] text-ink-muted">
                  {[
                    t('cancel.body', { ...PLAN_COPY_VARS, plan: tierName, date: date(plans.currentPeriodEnd) }),
                    pausedOnFree > 0 ? t('cancel.paused', { count: pausedOnFree }) : null,
                    t('cancel.mind'),
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setConfirming('free')}
                disabled={busy !== null}
                className={flatButtonClass('neutral', 'sm', 'shrink-0 self-start border-danger text-danger hover:border-danger md:self-auto')}
              >
                <CircleX className="h-3.5 w-3.5" aria-hidden />
                {t('cancel.button')}
              </button>
            </div>
          </SettingsCard>
        </SettingsSection>
      )}

      {confirming === 'free' && (
        <CancelConfirm
          lines={[
            tPage('confirmFree.body', { ...PLAN_COPY_VARS, date: date(plans.currentPeriodEnd), plan: tierName }),
            ...(pausedOnFree > 0 ? [tPage('confirmFree.paused', { count: pausedOnFree, free: PLANS.free.accounts })] : []),
          ]}
          confirmLabel={busy === 'cancel' ? working : tPage('confirmFree.confirm')}
          cancelLabel={tPage('confirmFree.keep', { plan: tierName })}
          busy={busy !== null}
          onConfirm={(answer) => setCancellation(true, answer)}
          onCancel={() => setConfirming(null)}
        />
      )}
      {paid && confirming !== null && confirming !== 'free' && (
        <SwitchConfirm
          plan={confirming}
          currentPlan={paid}
          interval={interval}
          intervalOnly={confirming === paid}
          accountsHeld={accountsHeld}
          periodEnd={plans.currentPeriodEnd}
          currency={plans.currency ?? 'usd'}
          busy={busy === confirming}
          onConfirm={() => choose(confirming)}
          onCancel={() => setConfirming(null)}
        />
      )}
    </>
  );
}

/** The payer's figures: what Stripe bills them a period, and the renewal (or the move away). */
function PaidFigures({
  plans,
  plan,
  shortDate,
}: {
  plans: PlansSummary;
  plan: PaidPlan;
  shortDate: (iso: string | null, withYear?: boolean) => string;
}) {
  const t = useTranslations('plans.billing.plan');
  const tPage = useTranslations('plans.page');
  const locale = useLocale();
  const yearly = plans.proInterval === 'year';
  // In the subscription's own currency (#3411).
  const currency = plans.currency ?? 'usd';
  // The amount Stripe bills them (a grandfathered discount included),
  // falling back to the list price before the first sync records it.
  const price =
    plans.amountCents !== null ? usd(plans.amountCents / 100) : usd(planPrice(plan, yearly ? 'year' : 'month', currency));
  return (
    <>
      <BigFigure figure={money(price, locale, currency)} unit={t(yearly ? 'perYear' : 'perMonth')} />
      {plans.cancelAtPeriodEnd ? (
        <MonoLine accent>{tPage('panel.movesToFree', { date: shortDate(plans.currentPeriodEnd, true) })}</MonoLine>
      ) : plans.scheduledPlan ? (
        <MonoLine accent>
          {tPage('panel.movesTo', {
            plan: tPage(`tier.${plans.scheduledPlan}`),
            period: plans.scheduledInterval ?? 'month',
            date: shortDate(plans.currentPeriodEnd, true),
          })}
        </MonoLine>
      ) : (
        plans.currentPeriodEnd && <MonoLine>{t('renews', { date: shortDate(plans.currentPeriodEnd, true) })}</MonoLine>
      )}
    </>
  );
}

function BigFigure({ figure, unit }: { figure: string; unit: string }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-1.5">
      <span className="font-ibm-plex text-[30px] font-light leading-[1.1] text-ink tabular-nums md:text-[34px]">{figure}</span>
      <span className="font-sans text-[12.5px] text-ink-soft">{unit}</span>
    </span>
  );
}

function MonoLine({ children, accent = false, className }: { children: ReactNode; accent?: boolean; className?: string }) {
  return (
    <span className={cn('font-mono text-[9.5px] uppercase tracking-[0.14em]', accent ? 'text-flame' : 'text-ink-warm', className)}>
      {children}
    </span>
  );
}

/**
 * The confirm before a plan change or a move to Free, as the Pencil frame
 * `fKP4U`: the plan it moves to with its accounts, what happens, then Cancel
 * and the confirm. Closed by Cancel, the close button, Escape or a click
 * outside (never mid-request).
 */
function ConfirmDialog({
  plan,
  eyebrow,
  lines,
  confirmLabel,
  cancelLabel,
  busy,
  confirmDisabled,
  onConfirm,
  onCancel,
  children,
}: {
  plan: CardPlan;
  eyebrow: string;
  lines: string[];
  confirmLabel: string;
  cancelLabel: string;
  busy: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Shown under the lines, before the buttons. */
  children?: ReactNode;
}) {
  const tCard = useTranslations('aiNative.pricingPage.plans');
  const accounts = PLANS[plan].accounts;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="max-w-[440px] gap-0 rounded-[8px] border border-rule bg-paper p-0">
        <div className="flex flex-col gap-4 px-6 pt-6 pb-5 text-left text-ink">
          <DialogTitle className="pr-8 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-flame">
            [{eyebrow}]
          </DialogTitle>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5">
              <PlanMark plan={plan} size={20} />
              <span className="font-sans text-[17px] font-semibold">{tCard(`${plan}.name`)}</span>
            </span>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-warm">
              {accounts} {tCard('accountsUnit', { count: accounts })}
            </span>
          </div>
          {lines.map((line, i) =>
            i === 0 ? (
              <DialogDescription key={line} className="font-sans text-[14px] leading-[1.55] text-ink">
                {line}
              </DialogDescription>
            ) : (
              <p key={line} className="font-sans text-[14px] leading-[1.55]">
                {line}
              </p>
            )
          )}
          {children}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 rounded-b-[8px] border-t border-rule bg-band px-6 py-4">
          <button type="button" onClick={onCancel} disabled={busy} className={flatButtonClass('neutral', 'sm')}>
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
            className={flatButtonClass('neutral', 'sm', 'border-ink bg-ink text-paper hover:bg-ink/90 hover:border-ink')}
          >
            {confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The move to Free's confirm, with one optional question: why, as one choice,
 * and an optional line of text. Confirming without answering cancels the same
 * way; the answer is only sent along.
 */
function CancelConfirm({
  lines,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  lines: string[];
  confirmLabel: string;
  cancelLabel: string;
  busy: boolean;
  onConfirm: (answer: CancelAnswer) => void;
  onCancel: () => void;
}) {
  const tPage = useTranslations('plans.page');
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [feedback, setFeedback] = useState('');
  return (
    <ConfirmDialog
      plan="free"
      eyebrow={tPage('confirmFree.eyebrow')}
      lines={lines}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      busy={busy}
      onConfirm={() => onConfirm({ reason, feedback: feedback.trim() || null })}
      onCancel={onCancel}
    >
      <fieldset className="flex flex-col gap-2 border-t border-rule pt-4" disabled={busy}>
        <legend className="mb-2 font-sans text-[13.5px] font-medium text-ink">
          {tPage('cancelReason.question')}{' '}
          <span className="font-normal text-ink-muted">{tPage('cancelReason.optional')}</span>
        </legend>
        {CANCEL_REASONS.map((option) => (
          <label key={option} className="flex cursor-pointer items-center gap-2.5 font-sans text-[13.5px] text-ink">
            <input
              type="radio"
              name="cancel-reason"
              value={option}
              checked={reason === option}
              onChange={() => setReason(option)}
              className="h-3.5 w-3.5 accent-ink"
            />
            {tPage(`cancelReason.options.${option}`)}
          </label>
        ))}
        <label className="mt-2 flex flex-col gap-1.5 font-sans text-[13px] text-ink-muted">
          {tPage('cancelReason.feedbackLabel')}
          <textarea
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
            maxLength={CANCEL_FEEDBACK_MAX}
            rows={2}
            className="resize-none rounded-[6px] border border-rule bg-paper px-3 py-2 font-sans text-[13.5px] text-ink focus:border-ink focus:outline-none"
          />
        </label>
      </fieldset>
    </ConfirmDialog>
  );
}

/**
 * The confirm before a live subscription changes plan or period. It says
 * what Stripe takes today, from its proration preview (a downgrade takes
 * nothing and waits for the renewal), what the plan costs after, and what a
 * move to a plan with fewer included accounts pauses (plans that bill extra
 * accounts pause nothing).
 */
function SwitchConfirm({
  plan,
  currentPlan,
  interval,
  intervalOnly,
  accountsHeld,
  periodEnd,
  currency,
  busy,
  onConfirm,
  onCancel,
}: {
  plan: PaidPlan;
  /** The plan billed now, which a downgrade keeps until the renewal. */
  currentPlan: PaidPlan;
  interval: Interval;
  /** Same plan, other billing period. */
  intervalOnly: boolean;
  accountsHeld: number;
  periodEnd: string | null;
  /** The subscription's currency, which a plan change keeps. */
  currency: PlanCurrency;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('plans.switch');
  const tPage = useTranslations('plans.page');
  const locale = useLocale();
  const preview = useSwitchPreview(true, plan, interval);
  const figures = PLANS[plan];
  // A plan change bills in the subscription's currency, whatever the page shows a visitor.
  const price = money(usd(planPrice(plan, interval, currency)), locale, currency);

  const longDate = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const startsAt = preview.state === 'ready' ? preview.startsAt : null;
  let charge: string;
  let amount: string | null = null;
  if (preview.state === 'ready' && startsAt) {
    // A downgrade: nothing today, the smaller plan from the renewal.
    charge = t('atRenewal', { plan: tPage(`tier.${currentPlan}`), date: longDate(startsAt) });
  } else if (preview.state === 'ready') {
    const formatted = formatMinor(preview.amountDue, preview.currency, locale);
    if (preview.amountDue > 0) amount = formatted;
    charge = preview.amountDue > 0 ? t('chargeToday', { amount: formatted, period: interval }) : t('nothingToday');
  } else if (preview.state === 'failed') {
    charge = t('chargeUnknown');
  } else {
    charge = t('working');
  }
  // A period change moves the renewal date, so only a plan change can name it.
  const then = startsAt
    ? t('thenFrom', { price, period: interval })
    : !intervalOnly && periodEnd
      ? t('then', { price, period: interval, date: longDate(periodEnd) })
      : t('thenNoDate', { price, period: interval });
  const paused = billsExtraAccounts(plan) ? 0 : Math.max(0, accountsHeld - figures.accounts);

  return (
    <ConfirmDialog
      plan={plan}
      eyebrow={
        intervalOnly
          ? t(interval === 'year' ? 'eyebrowYearly' : 'eyebrowMonthly')
          : t('eyebrow', { plan: tPage(`tier.${plan}`) })
      }
      lines={[
        `${charge} ${then}`,
        ...(paused > 0
          ? [
              startsAt
                ? t('pausedAtRenewal', { count: paused, limit: figures.accounts })
                : t('paused', { count: paused, limit: figures.accounts }),
            ]
          : []),
      ]}
      confirmLabel={
        busy ? t('working') : amount ? t('confirmPay', { amount }) : startsAt ? t('confirmAtRenewal') : t('confirm')
      }
      cancelLabel={t('cancel')}
      busy={busy}
      confirmDisabled={preview.state === 'loading' || preview.state === 'idle'}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
