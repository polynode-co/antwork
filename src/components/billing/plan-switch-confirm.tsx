'use client';

import { useLocale, useTranslations } from 'next-intl';
import { PLANS, type PaidPlan } from '@/lib/billing/entitlements';
import { usd } from '@/lib/billing/plan-copy-vars';
import { RaisedButton } from '@/components/ui/raised-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatMinor, useSwitchPreview } from './use-switch-preview';

/**
 * The confirm step before a live subscription changes plan or billing period
 * in place. Unlike a first purchase, which Stripe Checkout confirms, this
 * charges the saved card at once, so it says the amount Stripe will take today
 * (or credit), and what moving down to Pro pauses.
 */
export function PlanSwitchConfirm({
  open,
  onOpenChange,
  plan,
  interval,
  accountsHeld,
  busy,
  onConfirm,
  currentPlan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PaidPlan;
  interval: 'month' | 'year';
  accountsHeld: number;
  busy: boolean;
  onConfirm: () => void;
  /** The plan they are on: the same plan here means only the billing period changes. */
  currentPlan?: PaidPlan | null;
}) {
  const t = useTranslations('plans.switch');
  const tUpgrade = useTranslations('plans.upgrade');
  const locale = useLocale();
  const preview = useSwitchPreview(open, plan, interval);
  const name = tUpgrade(`${plan}.name`);
  const figures = PLANS[plan];
  const price =
    interval === 'year'
      ? tUpgrade('perYear', { price: usd(figures.yearlyUsd / 12), total: usd(figures.yearlyUsd) })
      : tUpgrade('perMonth', { price: usd(figures.monthlyUsd) });

  let charge: string;
  if (preview.state === 'ready') {
    const amount = formatMinor(preview.amountDue, preview.currency, locale);
    charge =
      preview.amountDue > 0
        ? t('chargeToday', { amount })
        : preview.amountDue < 0
          ? t('creditToday', { amount })
          : t('nothingToday');
  } else if (preview.state === 'loading' || preview.state === 'idle') {
    charge = t('working');
  } else {
    charge = t('chargeUnknown');
  }
  const paused = plan === 'builder' ? Math.max(0, accountsHeld - PLANS.builder.accounts) : 0;
  const intervalOnly = currentPlan === plan;
  const title = intervalOnly
    ? t(interval === 'year' ? 'titleInterval' : 'titleIntervalMonthly')
    : t('title', { plan: name });
  const confirmLabel = intervalOnly
    ? t(interval === 'year' ? 'confirmInterval' : 'confirmIntervalMonthly')
    : t('confirm', { plan: name });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{price}</DialogDescription>
        </DialogHeader>
        <p className="font-sans text-[13px] leading-[1.5] text-ink">{charge}</p>
        {paused > 0 && (
          <p className="font-sans text-[13px] leading-[1.5] text-ink">
            {t('paused', { count: paused, limit: PLANS.builder.accounts })}
          </p>
        )}
        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          <RaisedButton
            variant="primary"
            className="w-full justify-center px-4 py-2.5 text-[14px] font-semibold"
            disabled={busy || preview.state === 'loading'}
            onClick={onConfirm}
          >
            {busy ? t('working') : confirmLabel}
          </RaisedButton>
          <button
            type="button"
            className="font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink py-1"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t('cancel')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
