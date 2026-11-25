'use client';

import { Anty } from '@/components/brand/anty';
import type { ReactNode } from 'react';
import { useLocale } from 'next-intl';
import { cn } from '@/lib/utils';
import { PLANS } from '@/lib/billing/entitlements';
import { usd } from '@/lib/billing/plan-copy-vars';
import { extraAccountPrice } from '@/lib/billing/currency';
import { CheckBox } from './plan-card';
import { PlanMark } from './plan-mark';
import { BRAND_PLANS, planIndex, type usePlanCopy } from './plan-copy';
import type { CardPlan, Interval } from './plan-prices';

/**
 * The plans as the Pencil frame "PRICING — Alt A · Two groups" (`ikNom`)
 * draws them: Free, Pro, Business and Scale as four equal cards "for your
 * brand", then Agency as one wide block "for agencies". Each plan leads with
 * its account count as a large number; the checklist under it is the rest.
 *
 * Presentational: the caller decides each card's price, note, button and
 * line under it (`PlanParts`). `/pricing` (`PlanGroups`) and `/billing`
 * (`PlanBillingPage`) draw the same cards with their own actions.
 */

type Copy = ReturnType<typeof usePlanCopy>;

/** The "2 to 30 accounts" the brand group spans, read from `PLANS`. */
const BRAND_ACCOUNTS = BRAND_PLANS.map((plan) => PLANS[plan].accounts);
const BRAND_RANGE = { min: Math.min(...BRAND_ACCOUNTS), max: Math.max(...BRAND_ACCOUNTS) };

/**
 * What one card shows beyond the plan's own copy, decided by the caller, so
 * `/pricing` (reader-aware links) and `/billing` (checkout, trial and switch
 * actions) draw the same cards.
 */
export interface PlanParts {
  /** The ink card with the flame shadow: the reader's own plan. */
  dark: boolean;
  price: string;
  /** The list price, struck through, when a discount applies. */
  was?: string | null;
  note: string;
  /** Note in flame (a discount) rather than grey; always flame on the dark card. */
  noteAccent?: boolean;
  /** Beside the name; the plan's "01" index shows when there is none. */
  badge: ReactNode;
  button: ReactNode;
  /** The small line under the button. `undefined` draws no line; `null` keeps its space. */
  sub?: ReactNode;
  /** Ringed in flame: the card a `/billing?plan=` link pointed at. */
  highlighted?: boolean;
  /** The checklist, when it differs from the plan's own (Free's "paused, never deleted" for a payer). */
  features?: string[];
}

/** The two groups: Free to Scale as four cards "for your brand", Agency as one wide block. */
export function PlanGroupsGrid({
  interval,
  copy,
  parts,
  footnote,
}: {
  interval: Interval;
  copy: Copy;
  parts: (plan: CardPlan) => PlanParts;
  footnote: string;
}) {
  const { t } = copy;
  return (
    <div className="flex min-w-0 flex-col">
      <GroupLabel label={t('groups.brand')} aside={t('groups.brandRange', BRAND_RANGE)} />
      <div className="grid grid-cols-1 gap-6 pt-5 sm:grid-cols-2 xl:grid-cols-4 xl:gap-5">
        {BRAND_PLANS.map((plan) => (
          <BrandCard key={plan} plan={plan} interval={interval} parts={parts(plan)} copy={copy} />
        ))}
      </div>

      <div className="pt-14">
        <GroupLabel label={t('groups.agencies')} aside={t('groups.clientBrands')} />
      </div>
      <div className="pt-5">
        <AgencyBlock interval={interval} parts={parts('agency')} copy={copy} />
      </div>

      <p className="pt-8 text-center font-sans text-[12.5px] text-[#8C857D]">{footnote}</p>
    </div>
  );
}

/** `[FOR YOUR BRAND] ──────── 2 TO 30 ACCOUNTS`. */
function GroupLabel({ label, aside }: { label: string; aside: string }) {
  const mono = 'shrink-0 font-mono text-[11px] font-semibold uppercase tracking-[0.13em]';
  return (
    <div className="flex min-w-0 items-center gap-4">
      <span className={cn(mono, 'text-ink')}>[{label}]</span>
      <span aria-hidden className="h-px flex-1 bg-rule" />
      <span className={cn(mono, 'text-[#8C857D]')}>{aside}</span>
    </div>
  );
}

function PlanHead({
  plan,
  name,
  index,
  badge,
  price,
  was,
  unit,
  note,
  noteAccent,
  dark,
}: {
  plan: CardPlan;
  name: string;
  /** "01"… the plan's place on the ladder; the badge takes its spot when there is one. */
  index: string;
  badge: ReactNode;
  price: string;
  was?: string | null;
  unit: string;
  note: string;
  noteAccent?: boolean;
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
      <div className="flex flex-wrap items-end gap-x-1 pt-4 pb-1">
        {was && (
          <span className={cn('pr-1.5 pb-[8px] font-ibm-plex text-[20px] font-light line-through tabular-nums', muted)}>
            {was}
          </span>
        )}
        {/* A discounted price carries the struck list price beside it; a step smaller keeps "/mo" on the line. */}
        <span className={cn('font-ibm-plex font-light leading-[1.08] tabular-nums', was ? 'text-[44px]' : 'text-[52px]')}>{price}</span>
        <span className={cn('pb-[7px] font-sans text-[15px]', muted)}>{unit}</span>
      </div>
      <span
        className={cn(
          'min-h-[16px] font-mono text-[11px] uppercase tracking-[0.06em]',
          dark || noteAccent ? 'text-flame' : 'text-[#8C857D]'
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

/**
 * A card presses like a button: while held it moves into its offset shadow.
 * Only its own links and buttons navigate.
 */
function cardShell(dark: boolean, light: string, highlighted = false) {
  return cn(
    'scroll-mt-24 border-[1.5px] border-ink transition-[transform,box-shadow] duration-75 ease-out active:translate-x-[4px] active:translate-y-[4px] active:shadow-none',
    highlighted && 'ring-2 ring-flame ring-offset-4 ring-offset-paper',
    dark
      ? 'bg-ink text-paper shadow-[4px_4px_0_0_theme(colors.flame.DEFAULT)]'
      : cn(light, 'text-ink shadow-[4px_4px_0_0_theme(colors.ink.DEFAULT)]')
  );
}

function BrandCard({ plan, interval, parts, copy }: { plan: CardPlan; interval: Interval; parts: PlanParts; copy: Copy }) {
  const locale = useLocale();
  const { t } = copy;
  const accounts = PLANS[plan].accounts;
  return (
    <div
      id={`plan-${plan}`}
      className={cn('flex min-w-0 flex-col p-6 sm:p-[26px]', cardShell(parts.dark, 'bg-white', parts.highlighted))}
    >
      <PlanHead
        plan={plan}
        name={copy.name(plan)}
        index={planIndex(plan)}
        badge={parts.badge}
        price={parts.price}
        was={parts.was}
        unit={t('perMonth')}
        note={parts.note}
        noteAccent={parts.noteAccent}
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
        <Checklist items={parts.features ?? copy.features(plan, interval, { accounts: false })} dark={parts.dark} size="card" />
      </div>
      <div className="mt-auto">
        {parts.button}
        <Sub sub={parts.sub} dark={parts.dark} />
      </div>
    </div>
  );
}

/** The small line under a card's button, when the caller gives one. */
function Sub({ sub, dark }: { sub: ReactNode | undefined; dark: boolean }) {
  if (sub === undefined) return null;
  return (
    <span className={cn('block min-h-[17px] pt-2 text-center font-sans text-[11.5px]', dark ? 'text-[#A8A39A]' : 'text-ink-soft')}>
      {sub}
    </span>
  );
}

/** Agency in three parts: the plan and its button | its accounts | what it adds to Scale. */
function AgencyBlock({ interval, parts, copy }: { interval: Interval; parts: PlanParts; copy: Copy }) {
  const locale = useLocale();
  const { t } = copy;
  const { accounts } = PLANS.agency;
  const divider = cn(
    'border-t pt-8 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10',
    parts.dark ? 'border-[#34322E]' : 'border-rule'
  );
  const muted = parts.dark ? 'text-[#A8A39A]' : 'text-ink-soft';
  return (
    <div
      id="plan-agency"
      className={cn(
        'relative flex flex-col gap-8 p-6 sm:p-9 lg:flex-row lg:gap-12',
        cardShell(parts.dark, 'bg-band', parts.highlighted)
      )}
    >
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
          was={parts.was}
          unit={t('perMonth')}
          note={parts.note}
          noteAccent={parts.noteAccent}
          dark={parts.dark}
        />
        <div className="pt-7">
          {parts.button}
          <Sub sub={parts.sub} dark={parts.dark} />
        </div>
      </div>
      <div className={cn('flex shrink-0 flex-col gap-1.5 lg:w-[260px]', divider)}>
        <span className="font-ibm-plex text-[72px] font-light leading-[1.08] tabular-nums">
          {new Intl.NumberFormat(locale).format(accounts)}
        </span>
        <span className="mb-1 h-[2px] w-7 bg-flame" aria-hidden />
        <span className={cn('font-sans text-[15px]', muted)}>{t('accountsUnit', { count: accounts })}</span>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-flame">
          {t('agency.thenEach', { extra: copy.money(usd(extraAccountPrice('agency', 'month', copy.currency))) })}
        </span>
      </div>
      <div className={cn('flex min-w-0 flex-1 flex-col gap-3.5', divider)}>
        <span className={cn('font-mono text-[11px] uppercase tracking-[0.08em]', parts.dark ? 'text-[#A8A39A]' : 'text-[#8C857D]')}>
          {t('agency.includes', { plan: copy.name('scale') })}
        </span>
        <Checklist items={parts.features ?? copy.features('agency', interval, { accounts: false })} dark={parts.dark} size="block" />
      </div>
    </div>
  );
}
