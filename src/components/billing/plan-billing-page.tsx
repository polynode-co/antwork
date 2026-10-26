'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, Layers, Zap } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';
import { PLANS, type PaidPlan } from '@/lib/billing/entitlements';
import { PLAN_COPY_VARS, usd } from '@/lib/billing/plan-copy-vars';
import { hasBillingToManage } from '@/lib/billing/billing-portal-access';
import { startProCheckout } from '@/lib/billing/start-pro-checkout';
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure';
import type { PlansSummary } from '@/lib/billing/plans-summary';
import { PageShell } from '@/components/ui/app-page';
import { IntervalPill, PlanCard, planButtonClass } from '@/components/pricing/plan-card';
import { RaisedButton } from '@/components/ui/raised-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PlanSwitchConfirm } from './plan-switch-confirm';

/**
 * `/billing` for anyone on the Free / Pro / Business plans: which plan
 * they are on, what they have used against it, and every way to change it.
 *
 * Upgrades and switches between Pro and Business, or between monthly and
 * yearly, go through `/api/billing/pro/checkout` (Checkout for a first plan,
 * an in-place prorated switch after). Moving to Free is a cancellation at the
 * end of the paid period, and can be taken back until then. The card,
 * invoices and receipts stay in Stripe's portal, which already does them.
 */
export function PlanBillingPage({ initial }: { initial: PlansSummary }) {
  const t = useTranslations('plans.page');
  const tUpgrade = useTranslations('plans.upgrade');
  const locale = useLocale();
  const { user } = useAuth();
  const { subscription, refreshSubscription } = useSubscription();
  // The context's copy once it has one, so a cancel or resume shows at once.
  const plans = subscription?.plans ?? initial;
  const paid: PaidPlan | null =
    plans.tier === 'builder' || plans.tier === 'business' ? plans.tier : null;
  const offer = plans.foundingOfferEndsAt !== null;
  const offerOff = 1 - PLANS.foundingOffer.percentOff / 100;
  const [interval, setBillingInterval] = useState<'month' | 'year'>(
    plans.proInterval ?? (offer ? 'year' : 'month')
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmFree, setConfirmFree] = useState(false);
  // A live plan switching in place charges the saved card, so it confirms first.
  const [switchTo, setSwitchTo] = useState<PaidPlan | null>(null);
  const params = useSearchParams();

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

  const date = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '';

  const choose = async (plan: PaidPlan) => {
    if (!user) return;
    setBusy(plan);
    try {
      await startProCheckout(user, plan, interval, '/billing');
    } catch (error) {
      if (error instanceof ApiResponseError && error.code === 'card_declined') {
        // The card, not us: say so, keep the plan, offer the card page.
        toast.error(t('toast.declined'));
        setSwitchTo(null);
      } else {
        reportClientFailure(error, 'billing.plan_page_checkout');
        toast.error(tUpgrade('failed'));
      }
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
      setConfirmFree(false);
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

  const tierName = t(`tier.${plans.tier}`);
  let detail: string | null = null;
  if (paid && plans.cancelAtPeriodEnd) {
    detail = t('short.cancelling', { date: date(plans.currentPeriodEnd) });
  } else if (paid) {
    const figures = PLANS[paid];
    detail = t(plans.proInterval === 'year' ? 'short.paidYearly' : 'short.paidMonthly', {
      // The amount Stripe bills them (a grandfathered discount included),
      // falling back to the list price before the first sync records it.
      price:
        plans.amountCents !== null
          ? usd(plans.amountCents / 100)
          : usd(plans.proInterval === 'year' ? figures.yearlyUsd : figures.monthlyUsd),
      date: date(plans.currentPeriodEnd),
    });
  } else if (plans.tier === 'trial') {
    detail = t('short.trial', { date: date(plans.trialEndsAt) });
  }

  // --- Plan cards -----------------------------------------------------------

  const cardAction = (key: PaidPlan) => {
    const isCurrent = paid === key;
    const variant = key === 'builder' ? 'light' : 'dark';
    if (isCurrent && plans.proInterval === interval) {
      return (
        <span className={planButtonClass(variant, 'cursor-default opacity-60 hover:opacity-60')}>{t('cards.current')}</span>
      );
    }
    const label = isCurrent
      ? t(interval === 'year' ? 'cards.switchToYearly' : 'cards.switchToMonthly')
      : paid
        ? t('cards.switchTo', { plan: t(`tier.${key}`) })
        : t('cards.upgrade', { plan: t(`tier.${key}`) });
    return (
      <button
        type="button"
        onClick={() => (paid ? setSwitchTo(key) : choose(key))}
        disabled={busy !== null || !user}
        className={planButtonClass(variant)}
      >
        {busy === key ? tUpgrade('starting') : label}
        {busy !== key && <ArrowRight className="h-4 w-4" aria-hidden />}
      </button>
    );
  };

  const card = (key: PaidPlan) => {
    const figures = PLANS[key];
    const yearly = interval === 'year';
    const discounted = yearly && offer;
    const current = paid === key || (key === 'builder' && plans.tier === 'trial');
    return (
      <PlanCard
        key={key}
        name={t(`tier.${key}`)}
        tagline={t(`cards.${key}.tagline`)}
        icon={key === 'builder' ? Zap : Layers}
        dark={key === 'builder'}
        badge={
          current ? (
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-flame">
              {plans.tier === 'trial' ? t('cards.yourTrial') : t('cards.current')}
            </span>
          ) : null
        }
        was={discounted ? `$${usd(figures.yearlyUsd / 12)}` : null}
        price={`$${usd(yearly ? (figures.yearlyUsd * (discounted ? offerOff : 1)) / 12 : figures.monthlyUsd)}`}
        unit={t('cards.perMonth')}
        note={
          discounted
            ? t('cards.billedFirstYear', { total: usd(figures.yearlyUsd * offerOff) })
            : yearly
              ? t('cards.billedYearly', { total: usd(figures.yearlyUsd) })
              : t('cards.orYearly', { total: usd(figures.yearlyUsd) })
        }
        extra={discounted ? t('foundingOffer.extra', { percent: PLANS.foundingOffer.percentOff }) : null}
        action={cardAction(key)}
        lead={t(`cards.${key}.lead`)}
        features={
          key === 'builder'
            ? (['accounts', 'posts', 'analytics', 'caps', 'workspaces'] as const).map((line) =>
                t(`cards.builder.${line}`, PLAN_COPY_VARS)
              )
            : (['accounts', 'extra'] as const).map((line) => t(`cards.business.${line}`, PLAN_COPY_VARS))
        }
      />
    );
  };

  const stat = (label: string, value: string) => (
    <div className="flex flex-col gap-0.5">
      <span className="font-sans text-[12px] text-ink-soft">{label}</span>
      <span className="font-sans text-[14px] font-medium text-ink tabular-nums">{value}</span>
    </div>
  );

  return (
    <PageShell>
      {/* /billing sits outside any workspace, so it has no sidebar to leave by.
          `/home` opens the workspace the user was last in. */}
      <Link
        href="/home"
        className="inline-flex w-fit items-center gap-1.5 font-sans text-[13px] font-semibold text-ink-soft hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        {t('back')}
      </Link>

      {plans.pastDue && (
        <div className="mx-auto w-full max-w-[800px] rounded-[12px] border border-flame bg-flame-tint px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="font-sans text-[13px] text-ink">{t('pastDue')}</p>
          <button type="button" onClick={openPortal} disabled={busy !== null} className={planButtonClass('dark', 'w-auto shrink-0 px-4 py-2 text-[13px]')}>
            {t('updateCard')}
          </button>
        </div>
      )}

      <div className="mx-auto flex w-full max-w-[800px] flex-col items-center pt-4 pb-12">
        <h1 className="font-ibm-plex text-[32px] font-light text-ink text-center">{t('title')}</h1>
        <p className="pt-2.5 font-sans text-[15px] text-ink-soft text-center">
          {t('currentLine', { plan: tierName })}
          {detail && `, ${detail}`}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-2">
          {paid && plans.cancelAtPeriodEnd && (
            <button
              type="button"
              onClick={() => setCancellation(false)}
              disabled={busy !== null}
              className="font-sans text-[13px] font-semibold text-flame underline underline-offset-2"
            >
              {busy === 'resume' ? t('working') : t('keepPlan', { plan: tierName })}
            </button>
          )}
          {hasBillingToManage(subscription) && (
            <button
              type="button"
              onClick={openPortal}
              disabled={busy !== null}
              className="font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink"
            >
              {busy === 'portal' ? t('working') : t('portal')}
            </button>
          )}
        </div>

        <div className="pt-6 pb-10">
          <IntervalPill
            value={interval}
            onChange={setBillingInterval}
            label={tUpgrade('intervalLabel')}
            monthly={tUpgrade('monthly')}
            yearly={tUpgrade('yearly')}
            save={tUpgrade('yearlySave', PLAN_COPY_VARS)}
          />
        </div>

        <div className="flex w-full flex-col gap-4">
          {offer && (
            <div className="flex items-center justify-between gap-4 rounded-[12px] bg-band px-5 py-[18px]">
              <div className="flex flex-col gap-1">
                <span className="font-sans text-[15px] font-semibold text-ink">
                  {t('foundingOffer.title', { percent: PLANS.foundingOffer.percentOff, date: date(plans.foundingOfferEndsAt) })}
                </span>
                <span className="font-sans text-[13px] text-ink-soft">{t('foundingOffer.body')}</span>
              </div>
              <span className="shrink-0 rounded-full bg-flame px-3 py-1.5 font-sans text-[13px] font-bold text-white">
                {t('foundingOffer.pill', { percent: PLANS.foundingOffer.percentOff })}
              </span>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">{(['builder', 'business'] as const).map(card)}</div>
        </div>

        <div className="pt-7 text-center font-sans text-[13px] text-ink-soft">
          {paid && !plans.cancelAtPeriodEnd ? (
            <button
              type="button"
              onClick={() => setConfirmFree(true)}
              disabled={busy !== null}
              className="underline underline-offset-2 hover:text-ink"
            >
              {t('cards.moveToFree')}
            </button>
          ) : plans.tier === 'trial' ? (
            t('cards.trialEnds', { date: date(plans.trialEndsAt), ...PLAN_COPY_VARS })
          ) : plans.tier === 'free' ? (
            t('cards.onFree', PLAN_COPY_VARS)
          ) : null}
        </div>

        <div className="mt-12 grid w-full grid-cols-3 gap-4 border-t border-rule pt-6">
          {stat(
            t('usage.accounts'),
            plans.accountLimit === null
              ? t('usage.unlimitedCount', { used: plans.accountsUsed })
              : t('usage.ofLimit', { used: plans.accountsUsed, limit: plans.accountLimit })
          )}
          {stat(
            t('usage.posts'),
            plans.postsPerMonth === null
              ? t('usage.unlimitedCount', { used: plans.postsUsed })
              : t('usage.ofLimit', { used: plans.postsUsed, limit: plans.postsPerMonth })
          )}
          {stat(t('usage.analytics'), plans.analytics ? t('usage.included') : t('usage.notIncluded'))}
        </div>
        {plans.accountsPaused > 0 && (
          <p className="w-full pt-3 font-sans text-[12px] text-ink-soft">{t('usage.paused', { count: plans.accountsPaused })}</p>
        )}
        <p className="w-full pt-4 font-sans text-[12px] text-ink-soft">{t('cards.note', PLAN_COPY_VARS)}</p>
      </div>

      {switchTo && (
        <PlanSwitchConfirm
          open
          onOpenChange={(open) => {
            if (!open) setSwitchTo(null);
          }}
          plan={switchTo}
          interval={interval}
          accountsHeld={plans.accountsUsed + plans.accountsPaused}
          busy={busy === switchTo}
          onConfirm={() => choose(switchTo)}
          currentPlan={paid}
        />
      )}

      <Dialog open={confirmFree} onOpenChange={setConfirmFree}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('confirmFree.title')}</DialogTitle>
            <DialogDescription>
              {t('confirmFree.body', { ...PLAN_COPY_VARS, date: date(plans.currentPeriodEnd), plan: tierName })}
            </DialogDescription>
          </DialogHeader>
          {plans.accountsUsed > PLANS.free.accounts && (
            <p className="font-sans text-[13px] text-ink">
              {t('confirmFree.paused', { count: plans.accountsUsed - PLANS.free.accounts, free: PLANS.free.accounts })}
            </p>
          )}
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <RaisedButton
              variant="primary"
              className="w-full justify-center px-4 py-2.5 text-[14px] font-semibold"
              disabled={busy !== null}
              onClick={() => setCancellation(true)}
            >
              {busy === 'cancel' ? t('working') : t('confirmFree.confirm')}
            </RaisedButton>
            <button
              type="button"
              className="font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink py-1"
              disabled={busy !== null}
              onClick={() => setConfirmFree(false)}
            >
              {t('confirmFree.keep', { plan: tierName })}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
