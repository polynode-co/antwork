'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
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
import { PageHeader, PageShell } from '@/components/ui/app-page';
import { Panel, PanelHeader } from '@/components/ui/app-surface';
import { RaisedButton } from '@/components/ui/raised-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { PlanSwitchConfirm } from './plan-switch-confirm';

type PlanKey = 'free' | PaidPlan;
const PLAN_KEYS: PlanKey[] = ['free', 'builder', 'business'];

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
  const daysLeft = plans.trialEndsAt
    ? Math.max(0, Math.ceil((Date.parse(plans.trialEndsAt) - Date.now()) / 86_400_000))
    : null;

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
  let statusLine: string;
  if (paid && plans.cancelAtPeriodEnd) {
    statusLine = t('status.cancelling', { date: date(plans.currentPeriodEnd) });
  } else if (paid) {
    const figures = PLANS[paid];
    statusLine = t(plans.proInterval === 'year' ? 'status.paidYearly' : 'status.paidMonthly', {
      // The amount Stripe bills them (a grandfathered discount included),
      // falling back to the list price before the first sync records it.
      price:
        plans.amountCents !== null
          ? usd(plans.amountCents / 100)
          : usd(plans.proInterval === 'year' ? figures.yearlyUsd : figures.monthlyUsd),
      date: date(plans.currentPeriodEnd),
    });
  } else if (plans.tier === 'trial') {
    statusLine = t('status.trial', { days: daysLeft ?? 0, date: date(plans.trialEndsAt) });
  } else if (plans.tier === 'comped') {
    statusLine = t('status.comped');
  } else {
    statusLine = t('status.free');
  }

  // --- Usage ----------------------------------------------------------------

  const meter = (used: number, limit: number | null) =>
    limit === null ? null : (
      <div className="h-[6px] w-full rounded-[3px] bg-rule overflow-hidden" aria-hidden>
        <div
          className={cn('h-full', used >= limit ? 'bg-flame' : 'bg-ink')}
          style={{ width: `${Math.min(100, (used / Math.max(limit, 1)) * 100)}%` }}
        />
      </div>
    );

  // --- Plan cards -----------------------------------------------------------

  const cardAction = (key: PlanKey) => {
    if (key === 'free') {
      if (!paid) return null;
      if (plans.cancelAtPeriodEnd) {
        return <span className="font-sans text-[12px] text-ink-soft">{t('cards.freeFrom', { date: date(plans.currentPeriodEnd) })}</span>;
      }
      return (
        <button
          type="button"
          onClick={() => setConfirmFree(true)}
          disabled={busy !== null}
          className="font-sans text-[13px] font-semibold text-ink underline underline-offset-2 hover:text-flame"
        >
          {t('cards.moveToFree')}
        </button>
      );
    }
    const isCurrent = paid === key;
    if (isCurrent && plans.proInterval === interval) return null;
    const label = isCurrent
      ? t(interval === 'year' ? 'cards.switchToYearly' : 'cards.switchToMonthly')
      : paid
        ? t('cards.switchTo', { plan: t(`tier.${key}`) })
        : t('cards.choose', { plan: t(`tier.${key}`) });
    return (
      <RaisedButton
        variant={key === 'builder' && !paid ? 'primary' : 'neutral'}
        onClick={() => (paid ? setSwitchTo(key) : choose(key))}
        disabled={busy !== null || !user}
        className="w-full justify-center px-4 py-2.5 text-[13px] font-semibold"
      >
        {busy === key ? tUpgrade('starting') : label}
      </RaisedButton>
    );
  };

  const isCurrentCard = (key: PlanKey) =>
    key === paid || (key === 'free' && (plans.tier === 'free')) || (key === 'builder' && plans.tier === 'trial');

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
      <PageHeader title={t('title')} description={t('subtitle')} />

      {plans.pastDue && (
        <div className="rounded-[4px] border-[1.5px] border-ink bg-flame-tint px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="font-sans text-[13px] text-ink">{t('pastDue')}</p>
          <RaisedButton variant="primary" onClick={openPortal} disabled={busy !== null} className="shrink-0 px-4 py-2 text-[13px] font-semibold">
            {t('updateCard')}
          </RaisedButton>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader title={t('current.title')} />
          <div className="flex flex-col gap-3 p-4">
            <span className="font-sans text-[24px] font-semibold text-ink">{tierName}</span>
            <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{statusLine}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {paid && plans.cancelAtPeriodEnd && (
                <RaisedButton variant="primary" onClick={() => setCancellation(false)} disabled={busy !== null} className="px-4 py-2 text-[13px] font-semibold">
                  {busy === 'resume' ? t('working') : t('keepPlan', { plan: tierName })}
                </RaisedButton>
              )}
              {hasBillingToManage(subscription) && (
                <RaisedButton variant="neutral" onClick={openPortal} disabled={busy !== null} className="px-4 py-2 text-[13px] font-semibold">
                  {busy === 'portal' ? t('working') : t('portal')}
                </RaisedButton>
              )}
            </div>
          </div>
        </Panel>

        <Panel>
          <PanelHeader title={t('usage.title')} />
          <div className="flex flex-col gap-4 p-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between font-sans text-[13px] text-ink">
                <span>{t('usage.accounts')}</span>
                <span className="tabular-nums">
                  {plans.accountLimit === null
                    ? t('usage.unlimitedCount', { used: plans.accountsUsed })
                    : t('usage.ofLimit', { used: plans.accountsUsed, limit: plans.accountLimit })}
                </span>
              </div>
              {meter(plans.accountsUsed, plans.accountLimit)}
              {plans.accountsPaused > 0 && (
                <span className="font-sans text-[12px] text-ink-soft">{t('usage.paused', { count: plans.accountsPaused })}</span>
              )}
              {plans.tier === 'business' && (
                <span className="font-sans text-[12px] text-ink-soft">{t('usage.extras', PLAN_COPY_VARS)}</span>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between font-sans text-[13px] text-ink">
                <span>{t('usage.posts')}</span>
                <span className="tabular-nums">
                  {plans.postsPerMonth === null
                    ? t('usage.unlimitedCount', { used: plans.postsUsed })
                    : t('usage.ofLimit', { used: plans.postsUsed, limit: plans.postsPerMonth })}
                </span>
              </div>
              {meter(plans.postsUsed, plans.postsPerMonth)}
            </div>
            <div className="flex justify-between font-sans text-[13px] text-ink">
              <span>{t('usage.analytics')}</span>
              <span>{plans.analytics ? t('usage.included') : t('usage.notIncluded')}</span>
            </div>
          </div>
        </Panel>
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-sans text-[16px] font-semibold text-ink">{t('cards.title')}</h2>
          <div role="radiogroup" aria-label={tUpgrade('intervalLabel')} className="flex gap-1.5">
            {(['month', 'year'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={interval === value}
                onClick={() => setBillingInterval(value)}
                className={cn(
                  'px-3 py-1.5 font-sans text-[12px] font-semibold border-[1.5px] border-ink rounded-[4px]',
                  interval === value ? 'bg-ink text-paper' : 'bg-paper text-ink hover:bg-band'
                )}
              >
                {value === 'month' ? tUpgrade('monthly') : tUpgrade('yearly')}
                {value === 'year' && (
                  <span className={cn('ml-1.5', interval === 'year' ? 'text-paper' : 'text-flame')}>
                    {tUpgrade('yearlySave', PLAN_COPY_VARS)}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        {offer && (
          <p className="font-sans text-[13px] text-ink border-[1.5px] border-flame rounded-[4px] px-3 py-2">
            {t('foundingOffer.banner', {
              percent: PLANS.foundingOffer.percentOff,
              date: date(plans.foundingOfferEndsAt),
            })}
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-3">
          {PLAN_KEYS.map((key) => {
            const current = isCurrentCard(key);
            const figures = key === 'free' ? null : PLANS[key];
            return (
              <Panel key={key} className={cn('flex flex-col gap-3 p-4', current && 'border-flame')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-sans text-[15px] font-semibold text-ink">{t(`tier.${key}`)}</span>
                  {current && (
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-flame">
                      {plans.tier === 'trial' ? t('cards.yourTrial') : t('cards.current')}
                    </span>
                  )}
                </div>
                {figures && interval === 'year' && offer && (
                  <span className="font-sans text-[13px] text-ink-soft tabular-nums line-through">
                    {tUpgrade('perMonth', { price: usd(figures.yearlyUsd / 12) })}
                  </span>
                )}
                <span className="font-sans text-[20px] font-semibold text-ink tabular-nums">
                  {figures
                    ? interval === 'year'
                      ? offer
                        ? tUpgrade('perYear', {
                            price: usd((figures.yearlyUsd * offerOff) / 12),
                            total: usd(figures.yearlyUsd * offerOff),
                          })
                        : tUpgrade('perYear', { price: usd(figures.yearlyUsd / 12), total: usd(figures.yearlyUsd) })
                      : tUpgrade('perMonth', { price: usd(figures.monthlyUsd) })
                    : t('cards.freePrice')}
                </span>
                {figures && interval === 'year' && offer && (
                  <span className="font-sans text-[12px] font-semibold text-flame">
                    {t('foundingOffer.firstYear', {
                      percent: PLANS.foundingOffer.percentOff,
                      total: usd(figures.yearlyUsd),
                    })}
                  </span>
                )}
                <ul className="font-sans text-[13px] leading-[1.5] text-ink list-disc pl-4 flex-1">
                  {(['accounts', 'posts', 'analytics'] as const).map((line) => (
                    <li key={line}>{t(`cards.${key}.${line}`, PLAN_COPY_VARS)}</li>
                  ))}
                </ul>
                {cardAction(key)}
              </Panel>
            );
          })}
        </div>
        <p className="font-sans text-[12px] text-ink-soft">{t('cards.note', PLAN_COPY_VARS)}</p>
      </section>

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
