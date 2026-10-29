'use client';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';
import { PLANS, billsExtraAccounts, isPaidPlan, type PaidPlan } from '@/lib/billing/entitlements';
import { PLAN_COPY_VARS, usd } from '@/lib/billing/plan-copy-vars';
import { hasBillingToManage } from '@/lib/billing/billing-portal-access';
import { readBillingFocus } from '@/lib/billing/billing-link';
import { startProCheckout } from '@/lib/billing/start-pro-checkout';
import { startPlanTrial } from '@/lib/billing/start-plan-trial';
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure';
import type { PlansSummary } from '@/lib/billing/plans-summary';
import { cn } from '@/lib/utils';
import { BYTES_PER_GB, formatStorageGb } from '@/lib/media/storage-format';
import { PageShell } from '@/components/ui/app-page';
import { BracketLabel, IntervalToggle, PlanBadge, PlanCard, planButtonClass } from '@/components/pricing/plan-card';
import { CARD_PLANS, usePlanCopy } from '@/components/pricing/plan-copy';
import { planCardPrice, type CardPlan, type Interval } from '@/components/pricing/plan-prices';
import { formatMinor, useSwitchPreview } from './use-switch-preview';

/**
 * `/billing` for anyone on the Free / Pro / Business / Scale / Agency plans, built
 * from the Pencil frames `sU1VM` (trial, founding offer) and `xggvz` (a payer
 * switching plan): which plan they are on, the same four cards as
 * `/pricing`, and what they have used this month.
 *
 * Nothing here opens a dialog. A first purchase goes straight to Stripe
 * Checkout, which is its own confirm step. A live subscription changing plan
 * or period confirms inside the card it is moving to, with Stripe's prorated
 * amount, because the switch charges the saved card at once. Moving to Free
 * confirms inside the Free card and cancels at the end of the paid period.
 * The card, invoices and receipts stay in Stripe's portal.
 *
 * Every plan prompt in the app links here (`billingHref`): `?plan=` rings and
 * scrolls to that card, `?reason=` says why they were sent.
 */
export function PlanBillingPage({ initial }: { initial: PlansSummary }) {
  const t = useTranslations('plans.page');
  const tUpgrade = useTranslations('plans.upgrade');
  const copy = usePlanCopy();
  const tCard = useTranslations('aiNative.pricingPage.plans');
  const locale = useLocale();
  const { user } = useAuth();
  const { subscription, refreshSubscription } = useSubscription();
  const params = useSearchParams();
  const focus = readBillingFocus(params);
  // The context's copy once it has one, so a cancel or resume shows at once.
  const plans = subscription?.plans ?? initial;
  const tier = plans.tier;
  const paid: PaidPlan | null = isPaidPlan(tier) ? tier : null;
  /** The plan the running trial gives (Pro unless another was chosen). */
  const trialPlan: PaidPlan | null = tier === 'trial' ? (plans.trialPlan ?? 'builder') : null;
  const offerPercent = plans.foundingOfferEndsAt !== null ? PLANS.foundingOffer.percentOff : null;
  const [interval, setBillingInterval] = useState<Interval>(
    // Monthly first, as on /pricing; a payer opens on their own period.
    focus.interval ?? plans.proInterval ?? 'month'
  );
  const [busy, setBusy] = useState<string | null>(null);
  /** The card showing its inline confirm: a paid plan to switch to, or Free. */
  const [confirming, setConfirming] = useState<CardPlan | null>(null);
  const accountsHeld = plans.accountsUsed + plans.accountsPaused;
  // Read once: the days left and the reset date need a clock, and a render must not.
  const [nowMs] = useState(() => Date.now());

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

  // A link that named a plan lands on its card.
  useEffect(() => {
    if (!focus.plan) return;
    document.getElementById(`plan-${focus.plan}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focus.plan]);

  const date = (iso: string | null, withYear = true) =>
    iso
      ? new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' } : {}) })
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

  // --- Current plan ---------------------------------------------------------

  /** The plan's name in "No limit on Pro": a trial's is the plan it gives. */
  const planName = trialPlan ? t(`tier.${trialPlan}`) : t(`tier.${tier}`);
  const tierName = trialPlan ? t('tier.trial', { plan: planName }) : planName;
  const details: string[] = [];
  if (paid && plans.cancelAtPeriodEnd) {
    details.push(t('short.cancelling', { date: date(plans.currentPeriodEnd) }));
  } else if (paid) {
    const figures = PLANS[paid];
    // The amount Stripe bills them (a grandfathered discount included),
    // falling back to the list price before the first sync records it.
    const price =
      plans.amountCents !== null
        ? usd(plans.amountCents / 100)
        : usd(plans.proInterval === 'year' ? figures.yearlyUsd : figures.monthlyUsd);
    details.push(t(plans.proInterval === 'year' ? 'short.paidYearly' : 'short.paidMonthly', { price }));
    if (plans.currentPeriodEnd) details.push(t('short.renews', { date: date(plans.currentPeriodEnd) }));
  } else if (tier === 'trial' && plans.trialEndsAt) {
    details.push(t('short.trial', { date: date(plans.trialEndsAt, false) }));
    const days = Math.max(0, Math.ceil((Date.parse(plans.trialEndsAt) - nowMs) / 86_400_000));
    details.push(t('daysLeft', { count: days }));
  }

  // --- Plan cards -----------------------------------------------------------

  const freeAction = (): { action: ReactNode; sub?: ReactNode } => {
    if (tier === 'comped') return { action: null };
    if (tier === 'free') {
      return { action: <span className={planButtonClass('current')}>{t('cards.current')}</span> };
    }
    if (tier === 'trial') {
      return {
        action: <span className={planButtonClass('current')}>{t('cards.freeFrom', { date: date(plans.trialEndsAt, false) })}</span>,
        sub: t('cards.nothingToDo'),
      };
    }
    if (plans.cancelAtPeriodEnd) {
      return {
        action: (
          <span className={planButtonClass('current')}>{t('cards.movingToFree', { date: date(plans.currentPeriodEnd, false) })}</span>
        ),
      };
    }
    const freeConfirm =
      confirming === 'free' ? (
          <ConfirmDialog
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
      ) : null;
    return {
      action: (
        <>
          <button
            type="button"
            onClick={() => setConfirming('free')}
            disabled={busy !== null}
            className={planButtonClass('outline')}
          >
            {t('cards.moveToFree')}
          </button>
          {freeConfirm}
        </>
      ),
      sub: t('cards.moveToFreeSub', { period: plans.proInterval ?? 'month' }),
    };
  };

  // The one dark card is the plan they pay for; before that, no plan is pushed.
  const featured: CardPlan | null = paid;

  const paidAction = (plan: PaidPlan, discounted: boolean): { action: ReactNode; sub?: ReactNode } => {
    const name = t(`tier.${plan}`);
    const onDark = plan === featured;
    const isCurrent = paid === plan;
    if (isCurrent && plans.proInterval === interval) {
      return { action: <span className={planButtonClass(onDark ? 'currentDark' : 'current')}>{t('cards.current')}</span> };
    }
    if (paid) {
      // A live subscription: the switch is confirmed in a dialog over the card.
      const switchConfirm =
        confirming === plan ? (
            <SwitchConfirm
              plan={plan}
              interval={interval}
              intervalOnly={isCurrent}
              accountsHeld={accountsHeld}
              periodEnd={plans.currentPeriodEnd}
              busy={busy === plan}
              onConfirm={() => choose(plan)}
              onCancel={() => setConfirming(null)}
            />
        ) : null;
      return {
        action: (
          <>
          <button
            type="button"
            onClick={() => setConfirming(plan)}
            disabled={busy !== null || !user}
            className={planButtonClass(onDark ? 'currentDark' : 'outline', onDark ? 'cursor-pointer hover:bg-[#34322E]' : undefined)}
          >
            {isCurrent
              ? t(interval === 'year' ? 'cards.switchToYearly' : 'cards.switchToMonthly')
              : t('cards.switchTo', { plan: name })}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
          {switchConfirm}
          </>
        ),
      };
    }
    // The account's one trial still open: another paid plan is tried, not
    // bought. Inside the trial it moves the trial there, same end date.
    if (plans.canTrial && plan !== trialPlan) {
      return {
        action: (
          <button
            type="button"
            onClick={() => tryPlan(plan)}
            disabled={busy !== null || !user}
            className={planButtonClass('dark')}
          >
            {busy === plan
              ? t('working')
              : trialPlan
                ? t('cards.switchTrial', { plan: name })
                : t('cards.startTrial', PLAN_COPY_VARS)}
            {busy !== plan && <ArrowRight className="h-4 w-4" aria-hidden />}
          </button>
        ),
        sub: trialPlan
          ? t('cards.switchTrialSub', { date: date(plans.trialEndsAt, false) })
          : t('cards.startTrialSub', PLAN_COPY_VARS),
      };
    }
    // No paid plan yet: Stripe Checkout is the confirm step.
    const label =
      plan === trialPlan
        ? discounted
          ? t('cards.keepOffer', { plan: name, percent: PLANS.foundingOffer.percentOff })
          : t('cards.keep', { plan: name })
        : t('cards.upgrade', { plan: name });
    return {
      action: (
        <button
          type="button"
          onClick={() => choose(plan)}
          disabled={busy !== null || !user}
          className={planButtonClass('dark')}
        >
          {busy === plan ? tUpgrade('starting') : label}
          {busy !== plan && <ArrowRight className="h-4 w-4" aria-hidden />}
        </button>
      ),
      sub: t('cards.checkoutSub'),
    };
  };

  const card = (plan: CardPlan) => {
    const discounted = plan !== 'free' && interval === 'year' && offerPercent !== null;
    const price = planCardPrice(plan, interval, discounted ? offerPercent : null);
    const current = plan === 'free' ? tier === 'free' : paid === plan || plan === trialPlan;
    const { action, sub } = plan === 'free' ? freeAction() : paidAction(plan, discounted);
    let note: string;
    if (plan === 'free') {
      note = tier === 'trial' ? tCard('free.landOn', { date: date(plans.trialEndsAt, false) }) : tCard('free.noCard');
    } else if (discounted) {
      note = tCard('firstYear', { first: price.firstYear ?? '', total: price.yearTotal });
    } else {
      note = interval === 'year' ? tCard('billedYearly', { total: price.yearTotal }) : tCard('orYearly', { total: price.yearTotal });
    }
    return (
      <PlanCard
        key={plan}
        id={`plan-${plan}`}
        name={copy.name(plan)}
        badge={
          current ? (
            <PlanBadge tone="flame">{tier === 'trial' ? t('cards.yourTrial') : t('cards.badge')}</PlanBadge>
          ) : plan === 'agency' ? (
            <PlanBadge tone="ink">{tCard('newBadge')}</PlanBadge>
          ) : null
        }
        dark={plan === featured}
        highlighted={focus.plan === plan}
        was={price.was ? `$${price.was}` : null}
        price={`$${price.price}`}
        unit={tCard('perMonth')}
        note={note}
        noteAccent={plan !== 'free'}
        tagline={copy.tagline(plan)}
        features={copy.features(plan, interval, { freePaused: tier !== 'free' })}
        action={action}
        sub={sub}
      />
    );
  };

  // --- Usage ----------------------------------------------------------------

  const now = new Date(nowMs);
  const resets = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();

  return (
    <PageShell>
      {/* /billing sits outside any workspace, so it has no sidebar to leave by.
          `/home` opens the workspace the user was last in. */}
      <div className="-mx-4 flex items-center justify-between gap-4 border-b border-rule px-4 pb-4 sm:-mx-6 sm:px-6">
        <Link href="/home" className="inline-flex items-center gap-1.5 font-sans text-[14px] text-ink-soft hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {t('back')}
        </Link>
        {hasBillingToManage(subscription) && (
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

      {plans.pastDue && (
        <div className="mx-auto mt-6 flex w-full max-w-[1240px] flex-col justify-between gap-3 border-[1.5px] border-flame bg-flame-tint px-4 py-3 sm:flex-row sm:items-center">
          <p className="font-sans text-[13px] text-ink">{t('pastDue')}</p>
          <button type="button" onClick={openPortal} disabled={busy !== null} className={planButtonClass('dark', 'w-auto shrink-0 px-4 py-2 text-[13px]')}>
            {t('updateCard')}
          </button>
        </div>
      )}

      <div className="mx-auto flex w-full max-w-[1240px] flex-col items-center pt-12 pb-16">
        <BracketLabel>{t('eyebrow')}</BracketLabel>
        <h1 className="pt-4 text-center font-ibm-plex text-[36px] font-light text-ink md:text-[48px]">{t('title')}</h1>
        <p className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 pt-3 text-center font-sans text-[15px] text-ink-soft">
          <span>{t('currentLabel')}</span>
          <span className="bg-ink px-2 py-0.5 font-sans text-[13px] font-semibold text-paper">{tierName}</span>
          {details.map((part) => (
            <span key={part}>· {part}</span>
          ))}
        </p>
        {paid && plans.cancelAtPeriodEnd && (
          <button
            type="button"
            onClick={() => setCancellation(false)}
            disabled={busy !== null}
            className="pt-2 font-sans text-[13px] font-semibold text-flame underline underline-offset-2"
          >
            {busy === 'resume' ? t('working') : t('keepPlan', { plan: tierName })}
          </button>
        )}
        {focus.reason && (
          <p className="mt-4 max-w-[620px] border-l-[3px] border-flame pl-3 text-left font-sans text-[14px] leading-[1.5] text-ink">
            {tUpgrade(`reason.${focus.reason}`, PLAN_COPY_VARS)}
          </p>
        )}

        <div className="pt-6 pb-10">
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
            save={tCard('yearlySave', PLAN_COPY_VARS)}
          />
        </div>

        <div className="flex w-full flex-col gap-5">
          {offerPercent !== null && (
            <div className="flex items-center justify-between gap-4 border-[1.5px] border-flame bg-flame-tint px-5 py-4">
              <div className="flex flex-col gap-1">
                <span className="font-sans text-[15px] font-semibold text-ink">
                  {t('foundingOffer.title', { percent: offerPercent, date: date(plans.foundingOfferEndsAt, false) })}
                </span>
                <span className="font-sans text-[13px] text-ink-soft">{t('foundingOffer.body')}</span>
              </div>
              <span className="shrink-0 bg-flame px-3 py-1.5 font-mono text-[12px] font-semibold tracking-[0.12em] text-white">
                {t('foundingOffer.pill', { percent: offerPercent })}
              </span>
            </div>
          )}
          {/* Five cards break out of the 1240px column so each keeps a readable width. */}
          <div className="grid w-[min(1560px,calc(100vw-2rem))] grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 xl:gap-4">
            {CARD_PLANS.map(card)}
          </div>
        </div>

        <section className="w-full pt-16">
          <div className="flex items-end justify-between gap-4 pb-5">
            <div className="flex flex-col gap-2">
              <BracketLabel>{t('usage.eyebrow')}</BracketLabel>
              <h2 className="font-ibm-plex text-[28px] font-light text-ink md:text-[32px]">{t('usage.title')}</h2>
            </div>
            <span className="font-mono text-[12px] tracking-[0.06em] text-[#8C857D]">
              {t('usage.resets', { date: date(resets, false) })}
            </span>
          </div>
          <div className="flex flex-col gap-2">
            <UsageRow
              label={t('usage.accounts')}
              value={
                plans.accountLimit === null
                  ? String(plans.accountsUsed)
                  : t('usage.ofLimit', { used: plans.accountsUsed, limit: plans.accountLimit })
              }
              meter={plans.accountLimit !== null ? { used: plans.accountsUsed, limit: plans.accountLimit } : null}
              hint={plans.accountLimit !== null ? t('usage.hint.limit', { plan: tierName }) : null}
            />
            <UsageRow
              label={t('usage.posts')}
              value={
                plans.postsPerMonth === null
                  ? String(plans.postsUsed)
                  : t('usage.ofLimit', { used: plans.postsUsed, limit: plans.postsPerMonth })
              }
              hint={
                plans.postsPerMonth === null
                  ? t('usage.hint.noLimit', { plan: planName })
                  : t('usage.hint.limit', { plan: planName })
              }
            />
            <UsageRow
              label={t('usage.analytics')}
              value={plans.analytics ? t('usage.included') : t('usage.notIncluded')}
              hint={plans.analytics ? t('usage.hint.freeNoAnalytics') : t('usage.hint.paidOnly')}
            />
            <UsageRow
              label={t('usage.workspaces')}
              value={
                plans.workspaceLimit === null
                  ? String(plans.workspacesOwned)
                  : t('usage.ofLimit', { used: plans.workspacesOwned, limit: plans.workspaceLimit })
              }
              hint={
                plans.workspaceLimit === null
                  ? t('usage.hint.unlimited', { plan: planName })
                  : t('usage.hint.limit', { plan: planName })
              }
            />
            <UsageRow
              label={t('usage.storage')}
              value={
                plans.mediaStorageGb === null
                  ? t('usage.gbNoLimit', { used: formatStorageGb(plans.mediaStorageUsedBytes) })
                  : t('usage.ofGb', { used: formatStorageGb(plans.mediaStorageUsedBytes), limit: plans.mediaStorageGb })
              }
              meter={
                plans.mediaStorageGb !== null
                  ? { used: plans.mediaStorageUsedBytes / BYTES_PER_GB, limit: plans.mediaStorageGb }
                  : null
              }
              hint={t('usage.hint.storage')}
            />
            <UsageRow
              label={t('usage.teammates')}
              value={plans.teammatesAllowed ? String(plans.teammatesUsed) : t('usage.notIncluded')}
              hint={plans.teammatesAllowed ? t('usage.hint.teammatesFree') : t('usage.hint.paidOnly')}
            />
          </div>
          {plans.accountsPaused > 0 && (
            <p className="pt-3 font-sans text-[12.5px] text-ink-soft">{t('usage.paused', { count: plans.accountsPaused })}</p>
          )}
          <p className="pt-5 font-sans text-[12.5px] text-[#8C857D]">{t('usage.footnote')}</p>
        </section>
      </div>
    </PageShell>
  );
}

/** A row of "Your usage": the label, then the figure, an optional meter and a hint. */
function UsageRow({
  label,
  value,
  meter,
  hint,
}: {
  label: string;
  value: string;
  meter?: { used: number; limit: number } | null;
  hint?: string | null;
}) {
  // One segment per included account, as drawn; past ~30 segments a bar reads better.
  const segments = meter ? Math.min(meter.limit, 30) : 0;
  const filled = meter ? Math.round((Math.min(meter.used, meter.limit) / meter.limit) * segments) : 0;
  return (
    <div className="grid grid-cols-1 items-center gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] md:gap-6">
      <span className="font-sans text-[14px] text-ink">{label}</span>
      <div className="flex min-h-[52px] items-center gap-4 border border-rule bg-band px-5 py-3">
        <span className="shrink-0 font-mono text-[13px] font-semibold text-ink">{value}</span>
        <div className="flex min-w-0 flex-1 items-center gap-[3px]" aria-hidden>
          {Array.from({ length: segments }, (_, i) => (
            <span key={i} className={cn('h-[5px] flex-1', i < filled ? 'bg-ink' : 'bg-[#E5E2DC]')} />
          ))}
        </div>
        {hint && <span className="shrink-0 text-right font-sans text-[12.5px] text-ink-soft">{hint}</span>}
      </div>
    </div>
  );
}

/**
 * The confirm before a plan change or a move to Free: a small dialog over the
 * card, closed by Cancel, Escape or a click outside (never mid-request).
 */
function ConfirmDialog({
  eyebrow,
  lines,
  confirmLabel,
  cancelLabel,
  busy,
  confirmDisabled,
  onConfirm,
  onCancel,
}: {
  eyebrow: string;
  lines: string[];
  confirmLabel: string;
  cancelLabel: string;
  busy: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="max-w-[440px] gap-0 rounded-[4px] border-[1.5px] border-ink bg-paper p-0 shadow-[0_6px_0_0_theme(colors.lift)] [&>button:last-child]:hidden">
        <div className="flex flex-col gap-3 px-6 pt-6 pb-5 text-left text-ink">
          <DialogTitle className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-flame">
            [{eyebrow}]
          </DialogTitle>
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
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="font-sans text-[13px] text-ink-soft hover:text-ink"
          >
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
 * says what Stripe takes (or credits) today, from its proration preview,
 * what the plan costs after, and what a move to a plan with fewer included
 * accounts pauses (plans that bill extra accounts pause nothing).
 */
function SwitchConfirm({
  plan,
  interval,
  intervalOnly,
  accountsHeld,
  periodEnd,
  busy,
  onConfirm,
  onCancel,
}: {
  plan: PaidPlan;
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

  let charge: string;
  let amount: string | null = null;
  if (preview.state === 'ready') {
    const formatted = formatMinor(preview.amountDue, preview.currency, locale);
    if (preview.amountDue > 0) amount = formatted;
    charge =
      preview.amountDue > 0
        ? t('chargeToday', { amount: formatted, period: interval })
        : preview.amountDue < 0
          ? t('creditToday', { amount: formatted, period: interval })
          : t('nothingToday');
  } else if (preview.state === 'failed') {
    charge = t('chargeUnknown');
  } else {
    charge = t('working');
  }
  // A period change moves the renewal date, so only a plan change can name it.
  const then =
    !intervalOnly && periodEnd
      ? t('then', {
          price,
          period: interval,
          date: new Date(periodEnd).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }),
        })
      : t('thenNoDate', { price, period: interval });
  const paused = billsExtraAccounts(plan) ? 0 : Math.max(0, accountsHeld - figures.accounts);

  return (
    <ConfirmDialog
      eyebrow={
        intervalOnly
          ? t(interval === 'year' ? 'eyebrowYearly' : 'eyebrowMonthly')
          : t('eyebrow', { plan: tPage(`tier.${plan}`) })
      }
      lines={[
        `${charge} ${then}`,
        ...(paused > 0 ? [t('paused', { count: paused, limit: figures.accounts })] : []),
      ]}
      confirmLabel={busy ? t('working') : amount ? t('confirmPay', { amount }) : t('confirm')}
      cancelLabel={t('cancel')}
      busy={busy}
      confirmDisabled={preview.state === 'loading' || preview.state === 'idle'}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
