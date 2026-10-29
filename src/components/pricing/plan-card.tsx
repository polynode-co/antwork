import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One plan, drawn the same on `/pricing` (`PlanCards`) and on `/billing`
 * (`PlanBillingPage`), so the price a user saw before signing up is the card
 * they upgrade from. The Pencil frames are "PRICING — Postiz structure,
 * Antwork style" (`x46UG3`) and the two `/billing` frames (`sU1VM`, `xggvz`).
 *
 * Presentational only: the caller decides the price, the note under it and
 * what sits in the action slot (a button, or an inline confirm).
 */
export function PlanCard({
  id,
  name,
  badge,
  dark = false,
  highlighted = false,
  was,
  price,
  unit,
  note,
  noteAccent = false,
  tagline,
  features,
  action,
  sub,
}: {
  id?: string;
  name: string;
  badge?: ReactNode;
  /** The ink card with the flame shadow: Pro, the plan every trial runs on. */
  dark?: boolean;
  /** Ringed in flame: the card a `/billing?plan=` link pointed at. */
  highlighted?: boolean;
  /** The list price, struck through, when a discount applies. */
  was?: string | null;
  price: string;
  unit: string;
  /** The mono line under the price. */
  note?: ReactNode;
  /** Note in flame (a billed amount, a discount) rather than grey. */
  noteAccent?: boolean;
  tagline: string;
  features: string[];
  action: ReactNode;
  /** The small line under the action. */
  sub?: ReactNode;
}) {
  const muted = dark ? 'text-[#A8A39A]' : 'text-ink-soft';
  return (
    <div
      id={id}
      className={cn(
        'flex scroll-mt-24 flex-col border-[1.5px] border-ink p-6 sm:p-[26px] transition-shadow',
        dark
          ? 'bg-ink text-paper shadow-[4px_5px_0_0_theme(colors.flame.DEFAULT)]'
          : 'bg-white text-ink shadow-[4px_5px_0_0_theme(colors.ink.DEFAULT)]',
        highlighted && 'ring-2 ring-flame ring-offset-4 ring-offset-paper'
      )}
    >
      <div className="flex min-h-[22px] items-start justify-between gap-3">
        <span className="font-sans text-[17px] font-semibold">{name}</span>
        {badge}
      </div>

      <div className="flex flex-col gap-1 pt-6">
        <span className="flex flex-wrap items-end gap-x-2.5 gap-y-1">
          {was && (
            <span className={cn('pb-[6px] font-ibm-plex text-[20px] font-light line-through tabular-nums', muted)}>
              {was}
            </span>
          )}
          <span className="font-ibm-plex text-[44px] font-light leading-none tabular-nums">{price}</span>
          <span className={cn('pb-[3px] font-sans text-[14px]', muted)}>{unit}</span>
        </span>
        <span
          className={cn(
            'min-h-[16px] font-mono text-[10.5px] uppercase tracking-[0.08em]',
            noteAccent ? 'text-flame' : dark ? 'text-[#A8A39A]' : 'text-[#8C857D]'
          )}
        >
          {note}
        </span>
      </div>

      {/* Two lines tall whether it wraps or not, so every card's list starts on the same row. */}
      <p className={cn('min-h-[calc(2.9em+0.75rem)] pt-3 font-sans text-[14px] leading-[1.45]', muted)}>{tagline}</p>
      <div className={cn('mt-5 h-px w-full', dark ? 'bg-[#34322E]' : 'bg-rule')} />

      <ul className="flex flex-col gap-2.5 pt-5 pb-8">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2.5 font-sans text-[14px] leading-[1.4]">
            <CheckBox flame={dark} />
            <span>{feature}</span>
          </li>
        ))}
      </ul>

      <div className="mt-auto flex flex-col items-stretch gap-1.5">
        {action}
        {/* Always there, empty or not, so every card's button sits on the same line. */}
        <span className={cn('min-h-[17px] text-center font-sans text-[11.5px]', muted)}>{sub}</span>
      </div>
    </div>
  );
}

/** The square check of the design: ink on the light cards, flame on Pro. */
export function CheckBox({ flame }: { flame: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'mt-[2px] flex h-[15px] w-[15px] shrink-0 items-center justify-center',
        flame ? 'bg-flame text-white' : 'bg-ink text-paper'
      )}
    >
      <Check className="h-[11px] w-[11px]" strokeWidth={3} />
    </span>
  );
}

/** The small square badge beside a plan's name. */
export function PlanBadge({ children, tone, hidden }: { children: ReactNode; tone: 'flame' | 'ink'; hidden?: boolean }) {
  return (
    <span
      className={cn(
        'shrink-0 px-1.5 py-[3px] font-mono text-[9px] font-semibold uppercase tracking-[0.12em]',
        tone === 'flame' ? 'bg-flame text-white' : 'bg-ink text-paper',
        hidden && 'invisible'
      )}
    >
      {children}
    </span>
  );
}

/**
 * A card's button. `flame` is Pro's on the public page, `dark` the solid
 * one on the light cards, `outline` the quiet one, `current` the inert "your
 * plan" one (on the dark card it reads as a slightly lighter slab).
 */
export function planButtonClass(
  variant: 'flame' | 'dark' | 'outline' | 'current' | 'currentDark',
  className?: string
) {
  return cn(
    'inline-flex w-full items-center justify-center gap-2 border-[1.5px] px-4 py-[11px] font-sans text-[14px] font-semibold transition-colors disabled:cursor-not-allowed',
    variant === 'flame' && 'border-flame bg-flame text-white hover:bg-[#FF8A4C] hover:border-[#FF8A4C] disabled:opacity-60',
    variant === 'dark' && 'border-ink bg-ink text-paper hover:bg-[#333] disabled:opacity-60',
    variant === 'outline' && 'border-ink bg-white text-ink hover:bg-band disabled:opacity-60',
    variant === 'current' && 'cursor-default border-rule bg-white text-ink-soft',
    variant === 'currentDark' && 'cursor-default border-[#3A3833] bg-[#2A2926] text-paper',
    className
  );
}

/** Monthly / yearly, as the design's square segmented control. */
export function IntervalToggle({
  value,
  onChange,
  label,
  monthly,
  yearly,
  save,
}: {
  value: 'month' | 'year';
  onChange: (value: 'month' | 'year') => void;
  label: string;
  monthly: string;
  yearly: string;
  save: string;
}) {
  return (
    // Two plain words; the active one is ink over a short flame underline, the
    // other grey. Used on /pricing, /billing and the landing.
    <div role="radiogroup" aria-label={label} className="inline-flex items-end gap-6">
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
              'group inline-flex items-baseline gap-1.5 border-b-2 pb-1 font-sans text-[15px] transition-colors',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40 focus-visible:ring-offset-2',
              active ? 'border-flame text-ink' : 'border-transparent text-[#8C857D] hover:text-ink'
            )}
          >
            {option === 'month' ? monthly : yearly}
            {option === 'year' && <span className="font-mono text-[11px] font-semibold text-flame">{save}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** `[PRICING]`: the mono section label the frames put above each heading. */
export function BracketLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('font-mono text-[11px] uppercase tracking-[0.18em] text-[#8C857D]', className)}>
      [{children}]
    </span>
  );
}
