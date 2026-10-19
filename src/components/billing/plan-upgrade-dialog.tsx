'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { PLANS } from '@/lib/billing/entitlements';
import { startProCheckout } from '@/lib/billing/start-pro-checkout';
import { reportClientFailure } from '@/lib/client-failure';
import { RaisedButton } from '@/components/ui/raised-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export type UpgradeReason =
  | 'account_limit'
  | 'trial_account_limit'
  | 'post_limit'
  | 'paused'
  | 'trial';

/**
 * The Free/Pro plans' one way to Pro: says why it opened, the price both ways,
 * and goes straight to Checkout. Opened by a refused connect
 * (`?error=plan_account_limit`), a post over Free's monthly 10, paused
 * accounts, or the trial meter.
 */
export function PlanUpgradeDialog({
  open,
  onOpenChange,
  reason,
  returnPath,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason: UpgradeReason;
  returnPath?: string;
}) {
  const t = useTranslations('plans.upgrade');
  const { user } = useAuth();
  const [interval, setBillingInterval] = useState<'month' | 'year'>('month');
  const [busy, setBusy] = useState(false);

  const go = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await startProCheckout(user, interval, returnPath);
    } catch (error) {
      reportClientFailure(error, 'billing.pro_checkout');
      toast.error(t('failed'));
      setBusy(false);
    }
  };

  const option = (value: 'month' | 'year') => {
    const selected = interval === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => setBillingInterval(value)}
        className={`flex-1 flex flex-col items-start gap-0.5 px-3 py-2.5 text-left border-[1.5px] border-ink rounded-[4px] ${selected ? 'bg-flame-tint' : 'bg-paper hover:bg-band'}`}
      >
        <span className="font-sans text-[13px] font-semibold text-ink">
          {value === 'month' ? t('monthly') : t('yearly')}
        </span>
        <span className="font-mono text-[12px] text-ink-soft">
          {value === 'month'
            ? t('perMonth', { price: PLANS.pro.monthlyUsd })
            : t('perYear', { price: PLANS.pro.yearlyUsd })}
        </span>
        {value === 'year' && (
          <span className="font-mono text-[11px] text-ink-muted">{t('yearlySaving')}</span>
        )}
      </button>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t(`reason.${reason}`, { limit: PLANS.free.postsPerMonth })}
          </DialogDescription>
        </DialogHeader>
        <div role="radiogroup" className="flex gap-2">
          {option('month')}
          {option('year')}
        </div>
        <ul className="font-sans text-[13px] leading-[1.5] text-ink list-disc pl-5">
          <li>{t('features.accounts')}</li>
          <li>{t('features.posts')}</li>
          <li>{t('features.caps')}</li>
        </ul>
        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          <RaisedButton
            variant="primary"
            className="w-full justify-center px-4 py-2.5 text-[14px] font-semibold"
            disabled={busy || !user}
            onClick={go}
          >
            {busy ? t('starting') : t('cta')}
          </RaisedButton>
          <button
            type="button"
            className="font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink py-1"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t('notNow')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
