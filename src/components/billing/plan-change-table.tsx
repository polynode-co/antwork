'use client';

import type { ReactNode } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { flatButtonClass } from '@/components/ui/flat-button';
import { CARD_PLANS } from '@/components/pricing/plan-copy';
import { planCardPrice, type CardPlan, type Interval } from '@/components/pricing/plan-prices';
import { PLANS, billsExtraAccounts } from '@/lib/billing/entitlements';
import { usd } from '@/lib/billing/plan-copy-vars';
import { cn } from '@/lib/utils';

/**
 * What one plan's button does here: `current` is the inert "Your current
 * plan", `primary` the one flame action (the plan a link or a limit pointed
 * at), `neutral` everything else. `sub` is the mono line under it.
 */
export interface PlanAction {
  label: string;
  sub?: string | null;
  tone: 'primary' | 'neutral' | 'current';
  onClick?: () => void;
  disabled?: boolean;
  /** What the click does: a checkout, a trial (switch), a plan switch to confirm, the move to Free. */
  kind: 'checkout' | 'trial' | 'switch' | 'free' | 'current' | 'resume' | 'scroll';
}

export function PlanActionButton({ action, className }: { action: PlanAction; className?: string }) {
  if (action.tone === 'current' || !action.onClick) {
    // A status, not a button: plain text that wraps ("Your plan from Nov 18"
    // does not fit a narrow column on one line).
    return (
      <span
        className={cn(
          'flex min-h-8 items-center justify-center rounded-[6px] border border-dashed border-rule px-2 py-1.5 text-center font-sans text-[12px] font-medium leading-[1.3] text-ink-muted',
          className,
        )}
      >
        {action.label}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={action.onClick}
      disabled={action.disabled}
      className={flatButtonClass(action.tone === 'primary' ? 'primary' : 'neutral', 'sm', className)}
    >
      {action.label}
    </button>
  );
}

/**
 * "Change plan" on Plan & billing (antwork.pen dGxDU / E2xkIC): the five
 * plans as one dense table, the monthly / yearly toggle above it, the plan
 * the person is on tinted, and each column's action at the foot. A phone gets
 * one row per plan (Kb5SV). Every figure is read from `PLANS` (plans.json).
 * The public /pricing page keeps its cards.
 */
export function PlanChangeTable({
  interval,
  offerPercent,
  current,
  highlighted,
  actionFor,
}: {
  interval: Interval;
  /** The yearly offer's percent, shown as the yearly first-year price. */
  offerPercent: number | null;
  /** The tinted column: the plan paid for, the trial's, the comp's, or Free. */
  current: CardPlan | null;
  /** The column a `?plan=` link pointed at. */
  highlighted: CardPlan | null;
  actionFor: (plan: CardPlan) => PlanAction | null;
}) {
  const t = useTranslations('plans.billing.change');
  const tTier = useTranslations('plans.page.tier');
  const price = (plan: CardPlan) =>
    planCardPrice(plan, interval, plan !== 'free' && interval === 'year' ? offerPercent : null);

  const rows: Array<{ key: string; label: string; cell: (plan: CardPlan) => ReactNode }> = [
    {
      key: 'accounts',
      label: t('rows.accounts'),
      cell: (plan) =>
        billsExtraAccounts(plan) ? (
          t('extraAccounts', {
            count: PLANS[plan].accounts,
            price: usd(interval === 'year' ? PLANS.agency.extraAccountYearlyUsd / 12 : PLANS.agency.extraAccountMonthlyUsd),
          })
        ) : (
          PLANS[plan].accounts
        ),
    },
    {
      key: 'posts',
      label: t('rows.posts'),
      cell: (plan) => PLANS[plan].postsPerMonth ?? t('unlimited'),
    },
    {
      key: 'analytics',
      label: t('rows.analytics'),
      cell: (plan) => <Mark on={PLANS[plan].analytics && PLANS[plan].comments} />,
    },
    {
      key: 'storage',
      label: t('rows.storage'),
      cell: (plan) => t('gb', { gb: PLANS[plan].mediaStorageGb }),
    },
    {
      key: 'x',
      label: t('rows.x'),
      cell: (plan) => {
        const x = PLANS[plan].x;
        if (x.linkPostsPerMonth === 0) return t('xNoLinks');
        return t('xCycle', { posts: x.fairUsePostsPerMonth ?? t('unlimited'), links: x.linkPostsPerMonth });
      },
    },
    {
      key: 'workspaces',
      label: t('rows.workspaces'),
      cell: (plan) =>
        PLANS[plan].workspaces !== null || !PLANS[plan].teammates
          ? t('solo', { count: PLANS[plan].workspaces ?? 1 })
          : t('unlimited'),
    },
    {
      key: 'approvals',
      label: t('rows.approvals'),
      cell: (plan) => <Mark on={PLANS[plan].features.approvals} />,
    },
  ];

  const colClass = (plan: CardPlan) =>
    cn(plan === current && 'bg-flame-tint/60', plan === highlighted && plan !== current && 'bg-band');

  return (
    <>
      {/* Desktop: the table. */}
      <div className="hidden overflow-x-auto rounded-[6px] border border-rule bg-white md:block">
        <table className="w-full min-w-[680px] table-fixed border-collapse">
          <colgroup>
            <col className="w-[160px]" />
            {CARD_PLANS.map((plan) => (
              <col key={plan} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-rule">
              <th scope="col" className="px-4 pb-3 pt-6 text-left align-bottom">
                <span className="font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-ink-warm">
                  {interval === 'year' ? t('pricesYearly') : t('pricesMonthly')}
                </span>
              </th>
              {CARD_PLANS.map((plan) => {
                const p = price(plan);
                return (
                  <th
                    key={plan}
                    id={`plan-col-${plan}`}
                    scope="col"
                    className={cn(
                      'scroll-mt-24 px-3 pb-3 pt-5 text-left align-bottom font-normal',
                      colClass(plan),
                      (plan === current || plan === highlighted) && 'border-t-2 border-t-flame'
                    )}
                  >
                    <span className="block font-sans text-[13.5px] font-semibold text-ink">{tTier(plan)}</span>
                    <span className="mt-1 flex flex-wrap items-baseline gap-x-1">
                      {p.was && <span className="font-sans text-[13px] text-ink-faint line-through">${p.was}</span>}
                      <span className="font-ibm-plex text-[22px] font-light leading-none text-ink">${p.price}</span>
                      <span className="font-sans text-[11.5px] text-ink-muted">{t('perMonthShort')}</span>
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-rule">
                <th scope="row" className="px-4 py-2.5 text-left font-sans text-[13px] font-normal text-ink-soft">
                  {row.label}
                </th>
                {CARD_PLANS.map((plan) => (
                  <td key={plan} className={cn('px-3 py-2.5 font-mono text-[12px] text-ink', colClass(plan))}>
                    {row.cell(plan)}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td />
              {CARD_PLANS.map((plan) => {
                const action = actionFor(plan);
                return (
                  <td key={plan} className={cn('px-2 pb-4 pt-3 align-top', colClass(plan))}>
                    {action && (
                      <div className="flex flex-col gap-1.5">
                        <PlanActionButton action={action} className="w-full px-2" />
                        {action.sub && (
                          <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink-warm">{action.sub}</span>
                        )}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Phone: one row per plan (Kb5SV). */}
      <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-[6px] border border-rule bg-white md:hidden">
        {CARD_PLANS.map((plan) => {
          const action = actionFor(plan);
          const p = price(plan);
          return (
            <div key={plan} className={cn('flex items-center gap-3 px-4 py-3', colClass(plan))}>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-sans text-[14px] font-semibold text-ink">{tTier(plan)}</span>
                  <span className="font-mono text-[11.5px] text-ink-soft">
                    ${p.price}
                    {t('perMonthShort')}
                  </span>
                </span>
                <span className="truncate font-sans text-[12px] text-ink-muted">
                  {[
                    `${PLANS[plan].accounts} ${t('rows.accounts').toLowerCase()}`,
                    t('gb', { gb: PLANS[plan].mediaStorageGb }),
                  ].join(' · ')}
                </span>
              </div>
              {action && action.tone !== 'current' && <PlanActionButton action={action} className="shrink-0" />}
              {action && action.tone === 'current' && (
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-flame">{action.label}</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between md:gap-8">
        <p className="max-w-[640px] font-sans text-[12px] leading-[17px] text-ink-muted">{t('footnote')}</p>
        <Link
          href="/pricing"
          className="inline-flex shrink-0 items-center gap-1 font-sans text-[13px] font-medium text-ink hover:underline"
        >
          {t('compareAll')}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
    </>
  );
}

function Mark({ on }: { on: boolean }) {
  return on ? <Check className="h-3.5 w-3.5 text-[#3F7D58]" aria-hidden /> : <span className="text-ink-faint" aria-hidden>–</span>;
}

/** Monthly / yearly as the design's segmented control, with the saving beside yearly. */
export function IntervalSwitch({
  value,
  onChange,
  save,
}: {
  value: Interval;
  onChange: (value: Interval) => void;
  save: string;
}) {
  const t = useTranslations('plans.billing.change');
  return (
    <div role="radiogroup" aria-label={t('title')} className="inline-flex items-center gap-0.5 rounded-[6px] border border-rule bg-band p-0.5">
      {(['month', 'year'] as const).map((option) => {
        const active = value === option;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option)}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-[5px] px-3 font-sans text-[12.5px] transition-colors',
              active ? 'border border-rule bg-white font-medium text-ink' : 'text-ink-soft hover:text-ink'
            )}
          >
            {option === 'month' ? t('monthly') : t('yearly')}
            {option === 'year' && <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-flame">{save}</span>}
          </button>
        );
      })}
    </div>
  );
}
