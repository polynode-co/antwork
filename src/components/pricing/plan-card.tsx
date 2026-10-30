import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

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
