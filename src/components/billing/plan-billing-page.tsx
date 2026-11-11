'use client';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';
import { PLANS, billsExtraAccounts, isPaidPlan, type PaidPlan } from '@/lib/billing/entitlements';
import { PLAN_COPY_VARS, usd } from '@/lib/billing/plan-copy-vars';
import { hasBillingToManage } from '@/lib/billing/billing-portal-access';
import { readBillingFocus, unlockPlanFor } from '@/lib/billing/billing-link';
import { accountLimitNotice } from '@/lib/billing/account-limit-notice';
import { startProCheckout } from '@/lib/billing/start-pro-checkout';
import { startPlanTrial } from '@/lib/billing/start-plan-trial';
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure';
import type { PlansSummary } from '@/lib/billing/plans-summary';
import { cn } from '@/lib/utils';
import { PageShell } from '@/components/ui/app-page';
import { BracketLabel, IntervalToggle, PlanBadge, planButtonClass } from '@/components/pricing/plan-card';
import { usePlanCopy } from '@/components/pricing/plan-copy';
import { PlanCompare } from '@/components/pricing/plan-compare';
import { PlanGroupsGrid, type PlanParts } from '@/components/pricing/plan-groups-grid';
import { PlanMark } from '@/components/pricing/plan-mark';
import { planCardPrice, type CardPlan, type Interval } from '@/components/pricing/plan-prices';
import { formatMinor, useSwitchPreview } from './use-switch-preview';
import { UsageTiles } from './usage-tiles';
import { XLinkCreditsSection } from './x-link-credits-section';
import { ReferralSection } from './referral-section';

/**
 * `/billing` for anyone on the Free / Pro / Business / Scale / Agency plans,
 * built from the Pencil frames `n5Hh7c` (a payer), `nQ8UT` (a trial with the
 * founding offer) and `fKP4U` (the switch confirm): the plan they are on, what
 * they have used, then the same cards as `/pricing` (`PlanGroupsGrid`) with
 * the actions that act on this account.
 *
 * A first purchase goes straight to Stripe Checkout, which is its own confirm
 * step. A live subscription changing plan or period confirms in the one
 * dialog, with Stripe's prorated amount, because the switch charges the saved
 * card at once. Moving to Free confirms in the same dialog and cancels at the
 * end of the paid period. The card, invoices and receipts stay in Stripe's
 * portal.
 *
 * Every plan prompt in the app links here (`billingHref`): `?plan=` rings and
 * scrolls to that card, `?reason=` says why they were sent.
 */
export function PlanBillingPage({ initial }: { initial: PlansSummary }) {
  const t = useTranslations('plans.page');
  const tUpgrade = useTranslations('plans.upgrade');
  const copy = usePlanCopy();
  const tCard = copy.t;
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
  /** The plan a live subscription pays for. */
  const paid: PaidPlan | null = isPaidPlan(tier) && compPlan === null ? tier : null;
  /** The plan the running trial gives (Pro unless another was chosen). */
  const trialPlan: PaidPlan | null = tier === 'trial' ? (plans.trialPlan ?? 'builder') : null;
  const offer = plans.yearlyOffer ?? null;
  const offerPercent = offer?.percentOff ?? null;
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
  // way out, ahead of the plan comparison. A trial's way out is a free switch.
  const limitNotice = accountLimitNotice(focus.reason, plans);
  // Read once: the days left and the reset date need a clock, and a render must not.
  const [nowMs] = useState(() => Date.now());
  const canManage = hasBillingToManage(subscription);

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
        if (cancelled) return;
        await refreshSubscription();
        if (success === 'pro_started' || success === 'plan_changed') toast.success(t('toast.updated'));
      } catch (error) {
        // The webhook remains the backstop; the page shows what it has.
        reportClientFailure(error, 'billing.plan_page_refresh');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, [user?.uid]);

  /**
   * The plan a limit or a named plan sent them to (#2642): shown first, with
   * what it unlocks and its own checkout button, so the way out is one click
   * from landing. The link's plan, else the plan that answers its reason
   * (`recommendedPlan`). Never the plan they already pay for, and nothing
   * for a comp, which has nothing to buy.
   */
  const unlockPlan = unlockPlanFor(focus, { tier, comped: compPlan !== null, paid, trialPlan, accountsHeld });

  // A link that named a plan lands on its card, unless the panel above already offers it.
  useEffect(() => {
    if (!focus.plan || unlockPlan) return;
    document.getElementById(`plan-${focus.plan}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

  const choose = async (plan: PaidPlan) => {
    if (!user) return;
    setBusy(plan);
    try {
      await startProCheckout(user, plan, interval, '/billing');
    } catch (error) {
      if (error instanceof ApiResponseError && error.code === 'card_declined') {
        // The card, not us: say so, keep the plan, offer the card page.
        toast.error(t('toast.declined'));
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
      toast.success(tUpgrade('trialOn', { plan: t(`tier.${trial.trialPlan}`), date: date(trial.trialEndsAt, false) }));
    } catch (error) {
      reportClientFailure(error, 'billing.plan_page_trial');
      toast.error(tUpgrade('trialFailed'));
    } finally {
      setBusy(null);
    }
  };

  const setCancellation = async (cancel: boolean) => {
    if (!user) return;
    setBusy(cancel ? 'cancel' : 'resume');
    try {
      const response = await fetch('/api/billing/pro/cancel', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await user.getIdToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ resume: !cancel }),
      });
      if (!response.ok) throw await apiResponseError(response, 'Could not change the plan');
      await refreshSubscription();
      toast.success(cancel ? t('toast.cancelled') : t('toast.resumed'));
      setConfirming(null);
    } catch (error) {
      reportClientFailure(error, 'billing.plan_page_cancel');
      toast.error(t('toast.failed'));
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
      toast.error(t('toast.portalFailed'));
      setBusy(null);
    }
  };

  /** "Pro", or "Pro trial" for a trial's plan. */
  const tierName = trialPlan ? t('tier.trial', { plan: t(`tier.${trialPlan}`) }) : t(`tier.${tier}`);
  // Choosing still has to happen for Free; anyone with a plan manages it.
  const title = tier === 'free' ? t('title') : t('titleManage');

  // --- Plan cards -----------------------------------------------------------

  /** The one dark card: the plan they pay for, or the one their trial gives. */
  const featured: CardPlan | null = paid ?? trialPlan ?? compPlan;
  const arrow = <ArrowRight className="h-4 w-4" aria-hidden />;
  /** Lines under the buttons: none for a payer (as drawn), a slot on every card otherwise. */
  const withSubs = paid === null && compPlan === null;
  const offerHint =
    offerPercent !== null ? (
      <button
        type="button"
        onClick={() => setBillingInterval('year')}
        className="font-semibold text-flame underline-offset-2 hover:underline"
      >
        {t('cards.offerOnYearly', { percent: offerPercent })}
      </button>
    ) : null;

  const freeAction = (): { button: ReactNode; sub?: ReactNode } => {
    if (tier === 'comped' || compPlan) return { button: null };
    if (tier === 'free') {
      return { button: <span className={planButtonClass('current')}>{t('cards.current')}</span> };
    }
    if (tier === 'trial') {
      return {
        button: <span className={planButtonClass('current')}>{t('cards.freeFrom', { date: date(plans.trialEndsAt, false) })}</span>,
        sub: t('cards.nothingToDo'),
      };
    }
    if (plans.cancelAtPeriodEnd) {
      return {
        button: (
          <span className={planButtonClass('current')}>{t('cards.movingToFree', { date: date(plans.currentPeriodEnd, false) })}</span>
        ),
      };
    }
    return {
      button: (
        <button
          type="button"
          onClick={() => setConfirming('free')}
          disabled={busy !== null}
          className={planButtonClass('outline')}
        >
          {t('cards.moveToFree')}
        </button>
      ),
    };
  };

  /** `onDarkPanel`: drawn on the dark unlock panel, so the buttons take the dark card's styles. */
  const paidAction = (plan: PaidPlan, discounted: boolean, onDarkPanel = false): { button: ReactNode; sub?: ReactNode } => {
    const name = t(`tier.${plan}`);
    const onDark = onDarkPanel || plan === featured;
    const isCurrent = paid === plan;
    // A comp: its own plan is current at either period, and nothing else is for sale.
    if (compPlan) {
      return { button: plan === compPlan ? <span className={planButtonClass('currentDark')}>{t('cards.current')}</span> : null };
    }
    if (isCurrent && plans.proInterval === interval) {
      return { button: <span className={planButtonClass('currentDark')}>{t('cards.current')}</span> };
    }
    if (plans.scheduledPlan === plan && plans.scheduledInterval === interval) {
      return {
        button: (
          <span className={planButtonClass(onDark ? 'currentDark' : 'current')}>
            {t('cards.movingToFree', { date: date(plans.currentPeriodEnd, false) })}
          </span>
        ),
      };
    }
    if (paid) {
      // A live subscription: the switch is confirmed in the dialog.
      return {
        button: (
          <button
            type="button"
            onClick={() => setConfirming(plan)}
            disabled={busy !== null || !user}
            className={planButtonClass(onDark ? 'currentDark' : 'outline', onDark ? 'cursor-pointer hover:bg-[#34322E]' : undefined)}
          >
            {isCurrent
              ? t(interval === 'year' ? 'cards.switchToYearly' : 'cards.switchToMonthly')
              : t('cards.switchTo', { plan: name })}
            {arrow}
          </button>
        ),
      };
    }
    const checkout = (label: string, sub: ReactNode) => ({
      button: (
        <button
          type="button"
          onClick={() => choose(plan)}
          disabled={busy !== null || !user}
          className={planButtonClass(onDark ? 'flame' : 'outline')}
        >
          {busy === plan ? tUpgrade('starting') : label}
          {busy !== plan && arrow}
        </button>
      ),
      sub,
    });
    // The founding offer is bought, never tried: every paid card goes to
    // checkout, which applies the coupon on yearly (`createProCheckoutSession`).
    if (offerPercent !== null) {
      const own = plan === trialPlan;
      if (discounted) {
        return checkout(
          t(own ? 'cards.keepOffer' : 'cards.getOffer', { plan: name, percent: offerPercent }),
          t('cards.checkoutSub')
        );
      }
      return checkout(own ? t('cards.keep', { plan: name }) : t('cards.get', { plan: name }), offerHint);
    }
    // The account's one trial still open: another paid plan is tried, not
    // bought. Inside the trial it moves the trial there, same end date.
    if (plans.canTrial && plan !== trialPlan) {
      return {
        button: (
          <button
            type="button"
            onClick={() => tryPlan(plan)}
            disabled={busy !== null || !user}
            className={planButtonClass('outline')}
          >
            {busy === plan ? t('working') : trialPlan ? t('cards.switchTrial', { plan: name }) : t('cards.startTrial', PLAN_COPY_VARS)}
            {busy !== plan && arrow}
          </button>
        ),
        sub: trialPlan
          ? t('cards.switchTrialSub', { date: date(plans.trialEndsAt, false) })
          : t('cards.startTrialSub', PLAN_COPY_VARS),
      };
    }
    // No paid plan yet: Stripe Checkout is the confirm step.
    return checkout(
      plan === trialPlan ? t('cards.keep', { plan: name }) : t('cards.upgrade', { plan: name }),
      t('cards.checkoutSub')
    );
  };

  const parts = (plan: CardPlan, onDarkPanel = false): PlanParts => {
    const discounted = plan !== 'free' && interval === 'year' && offerPercent !== null;
    const price = planCardPrice(plan, interval, discounted ? offerPercent : null);
    const { button, sub } = plan === 'free' ? freeAction() : paidAction(plan, discounted, onDarkPanel);
    let note: string;
    if (plan === 'free') {
      note = tier === 'trial' ? tCard('free.landOn', { date: date(plans.trialEndsAt, false) }) : tCard('free.noCard');
    } else if (discounted) {
      note = tCard('firstYear', { saved: price.saved ?? '' });
    } else {
      note = interval === 'year' ? tCard('billedYearly', { total: price.yearTotal }) : tCard('orYearly', { total: price.yearTotal });
    }
    return {
      dark: plan === featured,
      price: `$${price.price}`,
      was: price.was ? `$${price.was}` : null,
      note,
      noteAccent: discounted,
      // The panel above says which plan is theirs; the card does not repeat it.
      badge: null,
      button,
      sub: withSubs ? (sub ?? null) : undefined,
      highlighted: focus.plan === plan,
      // Someone leaving a plan for Free hears what happens to their accounts.
      features: plan === 'free' && tier !== 'free' && compPlan === null ? copy.features('free', interval, { accounts: false, freePaused: true }) : undefined,
    };
  };

  // --- Your plan ------------------------------------------------------------

  const trialDaysLeft = plans.trialEndsAt
    ? Math.max(0, Math.ceil((Date.parse(plans.trialEndsAt) - nowMs) / 86_400_000))
    : 0;

  /** What keeping the trial's plan costs at the period the toggle shows. */
  const keepLine = (plan: PaidPlan): string => {
    const figures = PLANS[plan];
    if (interval === 'month') return t('short.paidMonthly', { price: usd(figures.monthlyUsd) });
    if (offerPercent !== null) {
      const price = planCardPrice(plan, 'year', offerPercent);
      return tCard('firstYear', { saved: price.saved ?? '' });
    }
    return t('short.paidYearly', { price: usd(figures.yearlyUsd) });
  };

  // --- Usage ----------------------------------------------------------------

  const now = new Date(nowMs);
  // The server meters posts per calendar month in UTC, and dates print in UTC.
  const resets = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();

  return (
    <PageShell>
      {/* /billing sits outside any workspace, so it has no sidebar to leave by.
          `/home` opens the workspace the user was last in. */}
      <div className="-mx-4 flex items-center justify-between gap-4 border-b border-rule px-4 pb-4 sm:-mx-6 sm:px-6">
        <Link href="/home" className="inline-flex items-center gap-1.5 font-sans text-[14px] text-ink-soft hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {t('back')}
        </Link>
        {canManage && (
          <button
            type="button"
            onClick={openPortal}
            disabled={busy !== null}
            className="inline-flex items-center gap-1 font-sans text-[14px] text-ink-soft hover:text-ink"
          >
            {busy === 'portal' ? t('working') : t('portal')}
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </div>

      <div className="mx-auto flex w-full min-w-0 max-w-[1240px] flex-col pt-8 pb-16 md:pt-12">
        {plans.pastDue && (
          <div className="mb-8 flex flex-col justify-between gap-3 border-[1.5px] border-flame bg-flame-tint px-4 py-3 sm:flex-row sm:items-center">
            <p className="font-sans text-[13px] text-ink">{t('pastDue')}</p>
            <button type="button" onClick={openPortal} disabled={busy !== null} className={planButtonClass('dark', 'w-auto shrink-0 px-4 py-2 text-[13px]')}>
              {t('updateCard')}
            </button>
          </div>
        )}

        {/* The eyebrow would only repeat a "Plan and billing" title. */}
        {tier === 'free' && <BracketLabel>{t('eyebrow')}</BracketLabel>}
        <h1 className="pt-3 font-ibm-plex text-[36px] font-light leading-[1.1] text-ink md:text-[48px]">{title}</h1>
        {limitNotice && (
          <div className="mt-4 flex max-w-[620px] flex-col items-start gap-3 border-l-[3px] border-flame pl-3">
            <p className="font-sans text-[14px] font-semibold leading-[1.5] text-ink" data-testid="account-limit-notice">
              {limitNotice.kind === 'switch_trial'
                ? tUpgrade('accountUsageTrial', {
                    used: limitNotice.used,
                    limit: limitNotice.limit,
                    plan: t(`tier.${limitNotice.plan}`),
                    next: t(`tier.${limitNotice.next}`),
                    nextLimit: limitNotice.nextLimit,
                  })
                : tUpgrade('accountUsage', {
                    used: limitNotice.used,
                    limit: limitNotice.limit,
                    plan: t(`tier.${limitNotice.plan}`),
                  })}
            </p>
            {limitNotice.kind === 'switch_trial' && (
              <button
                type="button"
                onClick={() => void tryPlan(limitNotice.next)}
                disabled={busy !== null || !user}
                className={planButtonClass('flame', 'w-auto px-4 py-2 text-[13px]')}
              >
                {busy === limitNotice.next
                  ? t('working')
                  : tUpgrade('accountUsageTrialAction', { next: t(`tier.${limitNotice.next}`) })}
              </button>
            )}
          </div>
        )}
        {unlockPlan ? (
          <UnlockPanel
            reason={focus.reason ? tUpgrade(`reason.${focus.reason}`, PLAN_COPY_VARS) : null}
            label={
              unlockPlan === trialPlan
                ? tUpgrade('unlock.keeps', { plan: t(`tier.${unlockPlan}`) })
                : tUpgrade('unlock.unlocks', { plan: t(`tier.${unlockPlan}`) })
            }
            features={copy.features(unlockPlan, interval)}
            parts={parts(unlockPlan, true)}
            perMonth={t('panel.perMonth')}
          />
        ) : (
          focus.reason && (
            <p className="mt-4 max-w-[620px] border-l-[3px] border-flame pl-3 font-sans text-[14px] leading-[1.5] text-ink">
              {tUpgrade(`reason.${focus.reason}`, PLAN_COPY_VARS)}
            </p>
          )
        )}

        {/* --- Your plan --- */}
        <div className="pt-9">
          <div className="flex flex-col gap-6 rounded-[4px] border-[1.5px] border-ink bg-[#FAF7F1] px-5 py-6 shadow-[4px_4px_0_0_theme(colors.ink.DEFAULT)] sm:px-9 sm:py-8 md:flex-row md:items-center md:justify-between md:gap-12">
            <div className="flex min-w-0 flex-col">
              <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                {tier !== 'comped' && <PlanMark plan={paid ?? trialPlan ?? compPlan ?? 'free'} size={28} />}
                <span className="font-sans text-[22px] font-semibold text-ink">{tierName}</span>
                {tier !== 'free' && <PlanBadge tone="flame">{tier === 'trial' ? t('cards.yourTrial') : t('cards.badge')}</PlanBadge>}
              </span>
              {paid && <PaidFigures plans={plans} plan={paid} date={date} />}
              {compPlan && (
                <>
                  <BigFigure figure="$0" unit={t('panel.perMonth')} />
                  <PanelLine>{t('panel.onTheHouse')}</PanelLine>
                </>
              )}
              {tier === 'trial' && plans.trialEndsAt && (
                <>
                  <BigFigure figure={String(trialDaysLeft)} unit={t('panel.daysLeft', { count: trialDaysLeft })} />
                  <PanelLine>{t('panel.trialEnds', { date: date(plans.trialEndsAt, false) })}</PanelLine>
                </>
              )}
              {tier === 'free' && (
                <span className="pt-2 font-sans text-[15px] text-ink-soft">
                  {plans.graceEndsAt
                    ? t('panel.freeGraceFacts', { ...PLAN_COPY_VARS, date: date(plans.graceEndsAt, false) })
                    : t('panel.freeFacts', PLAN_COPY_VARS)}
                </span>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-stretch gap-3.5 md:w-[240px] md:items-center">
              {trialPlan && (
                <>
                  <button
                    type="button"
                    onClick={() => choose(trialPlan)}
                    disabled={busy !== null || !user}
                    className={planButtonClass('dark')}
                  >
                    {busy === trialPlan ? tUpgrade('starting') : t('keepPlan', { plan: t(`tier.${trialPlan}`) })}
                    {busy !== trialPlan && arrow}
                  </button>
                  <span className="text-center font-sans text-[12px] text-ink-soft">{keepLine(trialPlan)}</span>
                </>
              )}
              {paid && (plans.cancelAtPeriodEnd || plans.scheduledPlan) && (
                <button
                  type="button"
                  onClick={() => setCancellation(false)}
                  disabled={busy !== null}
                  className={planButtonClass('dark')}
                >
                  {busy === 'resume' ? t('working') : t('keepPlan', { plan: tierName })}
                </button>
              )}
              {canManage && (
                <button type="button" onClick={openPortal} disabled={busy !== null} className={planButtonClass('outline')}>
                  {busy === 'portal' ? t('working') : t('portal')}
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
              {paid && !plans.cancelAtPeriodEnd && !plans.scheduledPlan && (
                <button
                  type="button"
                  onClick={() => setConfirming('free')}
                  disabled={busy !== null}
                  className="text-center font-sans text-[13px] text-ink-soft hover:text-ink"
                >
                  {t('panel.cancel')}
                </button>
              )}
            </div>
          </div>
        </div>

        {offerPercent !== null && (
          <div className="mt-6 flex flex-col gap-1.5 rounded-[3px] border border-flame px-[18px] py-3 sm:flex-row sm:items-center sm:gap-3.5">
            <span className="shrink-0 font-mono text-[11px] font-semibold uppercase tracking-[0.13em] text-flame">
              [{t(offer?.kind === 'launch' ? 'offer.launchLabel' : 'offer.label')}]
            </span>
            <span className="min-w-0 flex-1 font-sans text-[14px] font-medium text-ink">
              {t('offer.text', { percent: offerPercent, date: date(offer?.endsAt ?? null, false) })}
            </span>
            <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.08em] text-[#8C857D]">{t('offer.applied')}</span>
          </div>
        )}

        <UsageTiles plans={plans} resetsOn={date(resets, false)} />

        <XLinkCreditsSection />
        <ReferralSection />

        {/* --- Change plan --- */}
        <section className="flex min-w-0 flex-col pt-14">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-6">
            <BracketLabel>{t('changePlan')}</BracketLabel>
            <IntervalToggle
              value={interval}
              onChange={(value) => {
                // A confirm is for one plan at one period; changing the period closes it.
                setBillingInterval(value);
                setConfirming(null);
              }}
              label={tCard('intervalLabel')}
              monthly={tCard('monthly')}
              yearly={tCard('yearly')}
              save={
                offerPercent !== null
                  ? tCard('yearlyOffer', { percent: offerPercent, date: date(offer?.endsAt ?? null, false) })
                  : tCard('yearlySave', PLAN_COPY_VARS)
              }
            />
          </div>
          <PlanGroupsGrid interval={interval} copy={copy} parts={parts} footnote={t('footnote')} />
          {/* The full table from /pricing, closed by default so the cards stay the first thing here. */}
          <details className="group mt-10">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-mono text-[12px] font-semibold uppercase tracking-[0.13em] text-ink [&::-webkit-details-marker]:hidden">
              {t('compareAll')}
              <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <PlanCompare interval={interval} embedded />
          </details>
        </section>
      </div>

      {confirming === 'free' && (
        <ConfirmDialog
          plan="free"
          eyebrow={t('confirmFree.eyebrow')}
          lines={[
            t('confirmFree.body', { ...PLAN_COPY_VARS, date: date(plans.currentPeriodEnd), plan: tierName }),
            ...(plans.accountsUsed > PLANS.free.accounts
              ? [t('confirmFree.paused', { count: plans.accountsUsed - PLANS.free.accounts, free: PLANS.free.accounts })]
              : []),
          ]}
          confirmLabel={busy === 'cancel' ? t('working') : t('confirmFree.confirm')}
          cancelLabel={t('confirmFree.keep', { plan: tierName })}
          busy={busy !== null}
          onConfirm={() => setCancellation(true)}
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
          busy={busy === confirming}
          onConfirm={() => choose(confirming)}
          onCancel={() => setConfirming(null)}
        />
      )}
    </PageShell>
  );
}

/** The payer's figures: what Stripe bills them a period, and the renewal (or the move to Free). */
function PaidFigures({
  plans,
  plan,
  date,
}: {
  plans: PlansSummary;
  plan: PaidPlan;
  date: (iso: string | null, withYear?: boolean) => string;
}) {
  const t = useTranslations('plans.page');
  const figures = PLANS[plan];
  const yearly = plans.proInterval === 'year';
  // The amount Stripe bills them (a grandfathered discount included),
  // falling back to the list price before the first sync records it.
  const price =
    plans.amountCents !== null ? usd(plans.amountCents / 100) : usd(yearly ? figures.yearlyUsd : figures.monthlyUsd);
  return (
    <>
      <BigFigure figure={`$${price}`} unit={t(yearly ? 'panel.perYear' : 'panel.perMonth')} />
      {plans.cancelAtPeriodEnd ? (
        <PanelLine accent>{t('panel.movesToFree', { date: date(plans.currentPeriodEnd) })}</PanelLine>
      ) : plans.scheduledPlan ? (
        <PanelLine accent>
          {t('panel.movesTo', {
            plan: t(`tier.${plans.scheduledPlan}`),
            period: plans.scheduledInterval ?? 'month',
            date: date(plans.currentPeriodEnd),
          })}
        </PanelLine>
      ) : (
        plans.currentPeriodEnd && <PanelLine>{t('panel.renews', { date: date(plans.currentPeriodEnd) })}</PanelLine>
      )}
    </>
  );
}

function BigFigure({ figure, unit }: { figure: string; unit: string }) {
  return (
    <span className="flex flex-wrap items-end gap-x-2 pt-3.5 pb-1.5">
      <span className="font-ibm-plex text-[44px] font-light leading-[1.08] text-ink tabular-nums sm:text-[52px]">{figure}</span>
      <span className="pb-2 font-sans text-[16px] text-ink-soft">{unit}</span>
    </span>
  );
}

function PanelLine({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return (
    <span className={cn('font-mono text-[11px] uppercase tracking-[0.06em]', accent ? 'text-flame' : 'text-[#8C857D]')}>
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
}) {
  const tCard = useTranslations('aiNative.pricingPage.plans');
  const accounts = PLANS[plan].accounts;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="max-w-[440px] gap-0 rounded-[4px] border-[1.5px] border-ink bg-paper p-0 shadow-[0_6px_0_0_theme(colors.lift)]">
        <div className="flex flex-col gap-4 px-6 pt-6 pb-5 text-left text-ink">
          <DialogTitle className="pr-8 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-flame">
            [{eyebrow}]
          </DialogTitle>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5">
              <PlanMark plan={plan} size={20} />
              <span className="font-sans text-[17px] font-semibold">{tCard(`${plan}.name`)}</span>
            </span>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#8C857D]">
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
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-rule bg-band px-6 py-4">
          <button type="button" onClick={onCancel} disabled={busy} className="font-sans text-[13px] text-ink-soft hover:text-ink">
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
            className={planButtonClass('dark', 'w-auto px-4 py-2 text-[13px]')}
          >
            {confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The confirm before a live subscription changes plan or period. It
 * says what Stripe takes today, from its proration preview (a downgrade takes
 * nothing and waits for the renewal),
 * what the plan costs after, and what a move to a plan with fewer included
 * accounts pauses (plans that bill extra accounts pause nothing).
 */
function SwitchConfirm({
  plan,
  currentPlan,
  interval,
  intervalOnly,
  accountsHeld,
  periodEnd,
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
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('plans.switch');
  const tPage = useTranslations('plans.page');
  const locale = useLocale();
  const preview = useSwitchPreview(true, plan, interval);
  const figures = PLANS[plan];
  const price = usd(interval === 'year' ? figures.yearlyUsd : figures.monthlyUsd);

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

/**
 * The plan a limit sent them to, first on the page: why they are here, what
 * that plan unlocks (its card's checklist), its price, and the card's own
 * button (checkout, a trial switch, or the switch confirm for a payer).
 */
function UnlockPanel({
  reason,
  label,
  features,
  parts,
  perMonth,
}: {
  reason: string | null;
  label: string;
  features: string[];
  parts: PlanParts;
  perMonth: string;
}) {
  return (
    <div
      className="mt-6 flex max-w-[860px] flex-col gap-6 rounded-[4px] border-[1.5px] border-ink bg-ink px-5 py-6 sm:px-8 md:flex-row md:items-center md:justify-between md:gap-10"
      data-testid="plan-unlock"
    >
      <div className="flex min-w-0 flex-col gap-3">
        {reason && <p className="font-sans text-[15px] font-semibold leading-[1.5] text-paper">{reason}</p>}
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.13em] text-flame">[{label}]</span>
        <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          {features.map((feature) => (
            <li key={feature} className="flex items-start gap-2 font-sans text-[14px] leading-[1.45] text-[#E8E3DA]">
              <Check className="mt-[3px] h-3.5 w-3.5 shrink-0 text-flame" aria-hidden />
              {feature}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex shrink-0 flex-col items-stretch gap-2.5 md:w-[240px]">
        <span className="flex items-baseline gap-1.5">
          {parts.was && <span className="font-sans text-[16px] text-[#6F6A62] line-through">{parts.was}</span>}
          <span className="font-ibm-plex text-[32px] font-light leading-none text-paper">{parts.price}</span>
          <span className="font-sans text-[13px] text-[#A8A39A]">{perMonth}</span>
        </span>
        <span className={cn('font-sans text-[12px]', parts.noteAccent ? 'text-flame' : 'text-[#A8A39A]')}>{parts.note}</span>
        {parts.button}
        {parts.sub && <span className="text-center font-sans text-[12px] text-[#A8A39A]">{parts.sub}</span>}
      </div>
    </div>
  );
}
