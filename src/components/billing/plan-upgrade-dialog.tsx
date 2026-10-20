'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { PLANS, type PaidPlan, type PlanTier } from '@/lib/billing/entitlements';
import { PLAN_COPY_VARS, usd } from '@/lib/billing/plan-copy-vars';
import { startProCheckout } from '@/lib/billing/start-pro-checkout';
import { ApiResponseError, reportClientFailure } from '@/lib/client-failure';
import { RaisedButton } from '@/components/ui/raised-button';
import { useSubscription } from '@/hooks/use-subscription';
import { formatMinor, useSwitchPreview } from './use-switch-preview';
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
  | 'builder_account_limit'
  | 'post_limit'
  | 'paused'
  | 'trial'
  | 'analytics'
  | 'choose';

/**
 * The plan that answers why the dialog opened. Hitting Pro's (or the
 * trial's) account limit can only be answered by Business; everything else is
 * answered by Pro, the cheaper one, unless more accounts than Pro
 * holds are already connected or paused.
 */
function recommendedPlan(reason: UpgradeReason, accountsHeld: number): PaidPlan {
  if (reason === 'trial_account_limit' || reason === 'builder_account_limit') return 'business';
  return accountsHeld > PLANS.builder.accounts ? 'business' : 'builder';
}

/**
 * The plans' one way to a paid plan: says why it opened, offers Pro and
 * Business with the price both ways, and goes straight to Checkout. Opened by
 * a refused connect (`?error=plan_account_limit`), a post over Free's monthly
 * limit, paused accounts, the analytics page, the trial meter, or the pricing
 * cards.
 *
 * For someone already paying it is the confirm step of an in-place switch
 * instead: it offers only the other paid plan, keeps their billing period, and
 * says what Stripe will charge or credit today, because the switch takes the
 * saved card at once. The tier comes from the caller or, failing that, the
 * subscription context, so no opener can forget it.
 */
export function PlanUpgradeDialog({
  open,
  onOpenChange,
  reason,
  returnPath,
  currentTier,
  accountsHeld = 0,
  initialPlan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason: UpgradeReason;
  returnPath?: string;
  /** The user's tier now; read from the subscription context when omitted. */
  currentTier?: PlanTier;
  /** Connected plus paused accounts, to recommend a plan that holds them. */
  accountsHeld?: number;
  /** Preselect this plan instead of the one the reason recommends. */
  initialPlan?: PaidPlan;
}) {
  const t = useTranslations('plans.upgrade');
  const { user } = useAuth();
  const { subscription } = useSubscription();
  const tier = currentTier ?? subscription?.plans?.tier;
  const paidTier: PaidPlan | null = tier === 'builder' || tier === 'business' ? tier : null;
  /** The plan a payer would switch to: the other one. */
  const switchTarget: PaidPlan | null = paidTier ? (paidTier === 'builder' ? 'business' : 'builder') : null;
  const switching = switchTarget !== null;
  const offered: PaidPlan[] = switchTarget ? [switchTarget] : ['builder', 'business'];
  const pick = () => switchTarget ?? initialPlan ?? recommendedPlan(reason, accountsHeld);
  const [plan, setPlan] = useState<PaidPlan>(pick);
  // A payer switching plan keeps the billing period they are on: the switch
  // moves every item on the subscription to the interval it is sent.
  const currentInterval = subscription?.plans?.proInterval ?? null;
  const [interval, setBillingInterval] = useState<'month' | 'year'>(currentInterval ?? 'month');
  const tSwitch = useTranslations('plans.switch');
  const locale = useLocale();
  const [busy, setBusy] = useState(false);

  // The reason can change while the dialog stays mounted (the sidebar meter).
  useEffect(() => {
    if (open) setPlan(pick());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pick` reads exactly these
  }, [open, reason, accountsHeld, switchTarget, initialPlan]);

  const go = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await startProCheckout(user, plan, switching ? (currentInterval ?? interval) : interval, returnPath);
    } catch (error) {
      if (error instanceof ApiResponseError && error.code === 'card_declined') {
        toast.error(tSwitch('declined'));
      } else {
        reportClientFailure(error, 'billing.pro_checkout');
        toast.error(t('failed'));
      }
      setBusy(false);
    }
  };

  const planOption = (value: PaidPlan) => {
    const selected = plan === value;
    const figures = PLANS[value];
    return (
      <button
        key={value}
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => setPlan(value)}
        className={`flex-1 flex flex-col items-start gap-1 px-3 py-3 text-left border-[1.5px] border-ink rounded-[4px] ${selected ? 'bg-flame-tint' : 'bg-paper hover:bg-band'}`}
      >
        <span className="font-sans text-[14px] font-semibold text-ink">{t(`${value}.name`)}</span>
        <span className="font-mono text-[12px] text-ink-soft">
          {interval === 'month'
            ? t('perMonth', { price: usd(figures.monthlyUsd) })
            : t('perYear', { price: usd(figures.yearlyUsd / 12), total: usd(figures.yearlyUsd) })}
        </span>
        <ul className="mt-1 font-sans text-[12px] leading-[1.45] text-ink list-disc pl-4">
          <li>{t(`${value}.accounts`, PLAN_COPY_VARS)}</li>
          <li>{t('features.posts')}</li>
          <li>{t('features.analytics')}</li>
          <li>{t('features.caps')}</li>
        </ul>
      </button>
    );
  };

  // For a payer this dialog is the confirm step: the switch charges the saved
  // card at once, so it says what Stripe will take today.
  const preview = useSwitchPreview(open && switching, plan, currentInterval ?? interval);
  const pausedOnSwitch =
    switching && plan === 'builder' ? Math.max(0, accountsHeld - PLANS.builder.accounts) : 0;
  const SwitchCharge = () => {
    let text: string;
    if (preview.state === 'ready') {
      const amount = formatMinor(preview.amountDue, preview.currency, locale);
      text =
        preview.amountDue > 0
          ? tSwitch('chargeToday', { amount })
          : preview.amountDue < 0
            ? tSwitch('creditToday', { amount })
            : tSwitch('nothingToday');
    } else if (preview.state === 'failed') {
      text = tSwitch('chargeUnknown');
    } else {
      text = tSwitch('working');
    }
    return <p className="font-sans text-[12px] leading-[1.5] text-ink-soft">{text}</p>;
  };

  const intervalOption = (value: 'month' | 'year') => {
    const selected = interval === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => setBillingInterval(value)}
        className={`flex-1 px-3 py-1.5 font-sans text-[12px] font-semibold border-[1.5px] border-ink rounded-[4px] ${selected ? 'bg-ink text-paper' : 'bg-paper text-ink hover:bg-band'}`}
      >
        {value === 'month' ? t('monthly') : t('yearly')}
        {value === 'year' && <span className="ml-1.5 text-flame">{t('yearlySave', PLAN_COPY_VARS)}</span>}
      </button>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{switching ? t('titleSwitch', { plan: t(`${plan}.name`) }) : t('title')}</DialogTitle>
          <DialogDescription>
            {t(`reason.${switching && (reason === 'trial' || reason === 'choose') ? 'choose' : reason}`, PLAN_COPY_VARS)}
          </DialogDescription>
        </DialogHeader>
        {!switching && (
          <div role="radiogroup" aria-label={t('intervalLabel')} className="flex gap-2">
            {intervalOption('month')}
            {intervalOption('year')}
          </div>
        )}
        <div role="radiogroup" aria-label={t('planLabel')} className="flex flex-col gap-2 sm:flex-row">
          {offered.map(planOption)}
        </div>
        {interval === 'year' && !switching && (
          <p className="font-mono text-[11px] text-ink-muted">{t('yearlySaving', PLAN_COPY_VARS)}</p>
        )}
        {switching && <SwitchCharge />}
        {pausedOnSwitch > 0 && (
          <p className="font-sans text-[12px] leading-[1.5] text-ink">
            {tSwitch('paused', { count: pausedOnSwitch, limit: PLANS.builder.accounts })}
          </p>
        )}
        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          <RaisedButton
            variant="primary"
            className="w-full justify-center px-4 py-2.5 text-[14px] font-semibold"
            disabled={busy || !user || (switching && preview.state === 'loading')}
            onClick={go}
          >
            {busy
              ? t('starting')
              : switching
                ? t('switchCta', { plan: t(`${plan}.name`) })
                : t('cta', { plan: t(`${plan}.name`) })}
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
