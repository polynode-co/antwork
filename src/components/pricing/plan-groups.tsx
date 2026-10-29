'use client';

import { Anty } from '@/components/brand/anty';
import { PlanMark } from './plan-mark';
import type { ReactNode } from 'react';
import { useLocale } from 'next-intl';
import { cn } from '@/lib/utils';
import { PLANS } from '@/lib/billing/entitlements';
import { usd } from '@/lib/billing/plan-copy-vars';
import { CheckBox, PlanBadge, planButtonClass } from './plan-card';
import {
  PlanActionButton,
  featuredButtonExtra,
  planAction,
  usePlanReader,
  useOpenOnPayerInterval,
  variantFor,
  type Reader,
} from './plan-cards';
import { BRAND_PLANS, usePlanCopy, planIndex } from './plan-copy';
import { planCardPrice, type CardPlan, type Interval } from './plan-prices';

type Copy = ReturnType<typeof usePlanCopy>;

/** The "2 to 30 accounts" the brand group spans, read from `PLANS`. */
const BRAND_ACCOUNTS = BRAND_PLANS.map((plan) => PLANS[plan].accounts);
const BRAND_RANGE = { min: Math.min(...BRAND_ACCOUNTS), max: Math.max(...BRAND_ACCOUNTS) };

/**
 * `/pricing`'s plans, from the Pencil frame "PRICING — Alt A · Two groups"
 * (`ikNom`): Free, Pro, Business and Scale as four equal cards "for your
 * brand", then Agency as one wide block "for agencies". Each plan leads with
 * its account count as a large number; the checklist under it is the rest.
 *
 * The reader-aware parts (the "your plan" badge, the payer's dark card, what
 * each button says and where it goes) are the ones `PlanCards` draws, from
 * the same `usePlanReader` / `planAction`.
 */
export function PlanGroups({
  interval,
  onIntervalChange,
}: {
  interval: Interval;
  onIntervalChange: (value: Interval) => void;
}) {
  const copy = usePlanCopy();
  const { t } = copy;
  const reader = usePlanReader();
  useOpenOnPayerInterval(reader, onIntervalChange);

  return (
    <div className="flex flex-col">
      <GroupLabel label={t('groups.brand')} aside={t('groups.brandRange', BRAND_RANGE)} />
      <div className="grid grid-cols-1 gap-6 pt-5 sm:grid-cols-2 xl:grid-cols-4 xl:gap-5">
        {BRAND_PLANS.map((plan) => (
          <BrandCard key={plan} plan={plan} interval={interval} reader={reader} copy={copy} />
        ))}
      </div>

      <div className="pt-14">
        <GroupLabel label={t('groups.agencies')} aside={t('groups.clientBrands')} />
      </div>
      <div className="pt-5">
        <AgencyBlock interval={interval} reader={reader} copy={copy} />
      </div>

      <p className="pt-8 text-center font-sans text-[12.5px] text-[#8C857D]">{t('taxNote')}</p>
    </div>
  );
}

/** `[FOR YOUR BRAND] ──────── 2 TO 30 ACCOUNTS`. */
function GroupLabel({ label, aside }: { label: string; aside: string }) {
  const mono = 'shrink-0 font-mono text-[11px] font-semibold uppercase tracking-[0.13em]';
  return (
    <div className="flex items-center gap-4">
      <span className={cn(mono, 'text-ink')}>[{label}]</span>
      <span aria-hidden className="h-px flex-1 bg-rule" />
      <span className={cn(mono, 'text-[#8C857D]')}>{aside}</span>
    </div>
  );
}

/** What a plan's price, note, badge and button are for this reader. */
function planParts(plan: CardPlan, interval: Interval, reader: Reader, copy: Copy) {
  const { t } = copy;
  const featured = reader.paidTier;
  const dark = plan === featured;
  const price = planCardPrice(plan, interval, null);
  const note =
    plan === 'free'
      ? t('free.noCard')
      : interval === 'year'
        ? t('billedYearly', { total: price.yearTotal })
        : t('orYearly', { total: price.yearTotal });
  const badge =
    reader.currentCard === plan ? (
      <PlanBadge tone="flame" hidden={reader.resolving}>
        {reader.tier === 'trial' ? t('current.trialBadge') : t('current.badge')}
      </PlanBadge>
    ) : null;
  const button = (
    <PlanActionButton
      action={planAction(plan, interval, reader, copy)}
      interval={interval}
      className={planButtonClass(
        variantFor(plan, featured),
        cn(featuredButtonExtra(plan, featured), reader.resolving && 'invisible')
      )}
    />
  );
  return { dark, price: `$${price.price}`, note, badge, button };
}

function PlanHead({
  plan,
  name,
  index,
  badge,
  price,
  unit,
  note,
  dark,
}: {
  plan: CardPlan;
  name: string;
  /** "01"… the plan's place on the ladder; the badge takes its spot when there is one. */
  index: string;
  badge: ReactNode;
  price: string;
  unit: string;
  note: string;
  dark: boolean;
}) {
  const muted = dark ? 'text-[#A8A39A]' : 'text-ink-soft';
  return (
    <>
      <div className="flex min-h-[22px] items-start justify-between gap-3">
        <span className="flex items-center gap-2">
          <PlanMark plan={plan} size={24} />
          <span className="font-sans text-[18px] font-semibold">{name}</span>
        </span>
        {badge ?? (
          <span className={cn('pt-1 font-mono text-[10.5px] tracking-[0.08em]', dark ? 'text-[#6F6A62]' : 'text-[#B5AFA6]')} aria-hidden>
            {index}
          </span>
        )}
      </div>
      <div className="flex items-end gap-1 pt-4 pb-1">
        <span className="font-ibm-plex text-[52px] font-light leading-[1.08] tabular-nums">{price}</span>
        <span className={cn('pb-[7px] font-sans text-[15px]', muted)}>{unit}</span>
      </div>
      <span
        className={cn(
          'min-h-[16px] font-mono text-[11px] uppercase tracking-[0.06em]',
          dark ? 'text-flame' : 'text-[#8C857D]'
        )}
      >
        {note}
      </span>
    </>
  );
}

function Checklist({ items, dark, size }: { items: string[]; dark: boolean; size: 'card' | 'block' }) {
  return (
    <ul className={cn('flex flex-col', size === 'card' ? 'gap-[11px]' : 'gap-3')}>
      {items.map((item) => (
        <li
          key={item}
          className={cn('flex items-start gap-2.5 font-sans leading-[1.35]', size === 'card' ? 'text-[14px]' : 'text-[15px]')}
        >
          <CheckBox flame={dark} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function cardShell(dark: boolean, light: string) {
  return cn(
    'border-[1.5px] border-ink',
    dark
      ? 'bg-ink text-paper shadow-[4px_4px_0_0_theme(colors.flame.DEFAULT)]'
      : cn(light, 'text-ink shadow-[4px_4px_0_0_theme(colors.ink.DEFAULT)]')
  );
}

function BrandCard({ plan, interval, reader, copy }: { plan: CardPlan; interval: Interval; reader: Reader; copy: Copy }) {
  const locale = useLocale();
  const { t } = copy;
  const parts = planParts(plan, interval, reader, copy);
  const accounts = PLANS[plan].accounts;
  return (
    <div className={cn('flex flex-col p-6 sm:p-[26px]', cardShell(parts.dark, 'bg-white'))}>
      <PlanHead
        plan={plan}
        name={copy.name(plan)}
        index={planIndex(plan)}
        badge={parts.badge}
        price={parts.price}
        unit={t('perMonth')}
        note={parts.note}
        dark={parts.dark}
      />
      <div
        className={cn(
          'flex items-end gap-2 border-b py-[18px]',
          parts.dark ? 'border-[#34322E]' : 'border-rule'
        )}
      >
        <span className="flex flex-col gap-1.5">
          <span className="font-ibm-plex text-[32px] leading-[1.08] tabular-nums">
            {new Intl.NumberFormat(locale).format(accounts)}
          </span>
          {/* The one touch of colour on a card: a short flame tick under its count. */}
          <span className="h-[2px] w-5 bg-flame" aria-hidden />
        </span>
        <span className={cn('pb-[3px] font-sans text-[14px]', parts.dark ? 'text-[#A8A39A]' : 'text-ink-soft')}>
          {t('accountsUnit', { count: accounts })}
        </span>
      </div>
      <div className="pt-[18px] pb-8">
        <Checklist items={copy.features(plan, interval, { accounts: false })} dark={parts.dark} size="card" />
      </div>
      <div className="mt-auto">{parts.button}</div>
    </div>
  );
}

/** Agency in three parts: the plan and its button | its accounts | what it adds to Scale. */
function AgencyBlock({ interval, reader, copy }: { interval: Interval; reader: Reader; copy: Copy }) {
  const locale = useLocale();
  const { t } = copy;
  const parts = planParts('agency', interval, reader, copy);
  const { accounts, extraAccountMonthlyUsd } = PLANS.agency;
  const divider = cn(
    'border-t pt-8 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10',
    parts.dark ? 'border-[#34322E]' : 'border-rule'
  );
  const muted = parts.dark ? 'text-[#A8A39A]' : 'text-ink-soft';
  return (
    <div className={cn('relative flex flex-col gap-8 p-6 sm:p-9 lg:flex-row lg:gap-12', cardShell(parts.dark, 'bg-band'))}>
      {/* Anty carrying a load, small and faded in the corner: a wink, not a feature. */}
      <Anty
        pose="carrying"
        height={40}
        className="pointer-events-none absolute right-6 bottom-5 hidden opacity-25 grayscale lg:block"
      />
      <div className="flex shrink-0 flex-col lg:w-[300px]">
        <PlanHead
          plan="agency"
          name={copy.name('agency')}
          index={planIndex('agency')}
          badge={parts.badge}
          price={parts.price}
          unit={t('perMonth')}
          note={parts.note}
          dark={parts.dark}
        />
        <div className="pt-7">{parts.button}</div>
      </div>
      <div className={cn('flex shrink-0 flex-col gap-1.5 lg:w-[260px]', divider)}>
        <span className="font-ibm-plex text-[72px] font-light leading-[1.08] tabular-nums">
          {new Intl.NumberFormat(locale).format(accounts)}
        </span>
        <span className="mb-1 h-[2px] w-7 bg-flame" aria-hidden />
        <span className={cn('font-sans text-[15px]', muted)}>{t('accountsUnit', { count: accounts })}</span>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-flame">
          {t('agency.thenEach', { extra: usd(extraAccountMonthlyUsd) })}
        </span>
      </div>
      <div className={cn('flex flex-1 flex-col gap-3.5', divider)}>
        <span className={cn('font-mono text-[11px] uppercase tracking-[0.08em]', parts.dark ? 'text-[#A8A39A]' : 'text-[#8C857D]')}>
          {t('agency.includes', { plan: copy.name('scale') })}
        </span>
        <Checklist items={copy.features('agency', interval, { accounts: false })} dark={parts.dark} size="block" />
      </div>
    </div>
  );
}
