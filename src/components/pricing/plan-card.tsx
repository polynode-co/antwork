import type { ReactNode } from 'react';
import { Check, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One plan, drawn the same on `/pricing` (`PlanCards`) and on `/billing`
 * (`PlanBillingPage`), so the price a user saw before signing up is the card
 * they upgrade from. The Pencil frames are "PRICING v2 — pen.dev style" and
 * "APP · /billing upgrade, pen.dev style".
 *
 * Presentational only: the caller decides the price, the note under it and
 * what the button does.
 */
export function PlanCard({
  name,
  tagline,
  icon: Icon,
  dark = false,
  badge,
  was,
  price,
  unit,
  note,
  extra,
  action,
  lead,
  features,
  className,
}: {
  name: string;
  tagline: string;
  icon: LucideIcon;
  dark?: boolean;
  badge?: ReactNode;
  /** A price shown small above, when a discount applies. */
  was?: string | null;
  price: string;
  unit: string;
  note?: ReactNode;
  /** The discount line, in the accent colour. */
  extra?: string | null;
  action: ReactNode;
  lead: string;
  features: string[];
  className?: string;
}) {
  const muted = dark ? 'text-[#A8A39A]' : 'text-ink-soft';
  return (
    <div
      className={cn(
        'flex flex-col rounded-[16px] p-6 sm:p-[26px]',
        dark ? 'bg-ink text-paper' : 'bg-white border border-rule text-ink',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-2 font-sans text-[19px] font-medium">
            {name}
            {badge}
          </span>
          <span className={cn('font-sans text-[14px]', muted)}>{tagline}</span>
        </div>
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border',
            dark ? 'bg-[#2A2926] border-[#3A3833]' : 'bg-[#FFF5EE] border-rule'
          )}
          aria-hidden
        >
          <Icon className="h-[18px] w-[18px] text-flame" />
        </span>
      </div>

      <div className="flex flex-col gap-0.5 pt-8 pb-[22px]">
        {was && <span className={cn('font-sans text-[13px] tabular-nums', muted)}>{was}</span>}
        <span className="flex items-end gap-1.5">
          <span className="font-sans text-[34px] font-medium leading-none tabular-nums">{price}</span>
          <span className={cn('font-sans text-[13px] pb-[3px]', muted)}>{unit}</span>
        </span>
        {note && <span className={cn('font-sans text-[13px] min-h-[19px]', muted)}>{note}</span>}
        {extra && (
          <span className={cn('pt-1.5 font-sans text-[13px] font-semibold', dark ? 'text-[#FF8A4C]' : 'text-[#C2410C]')}>
            {extra}
          </span>
        )}
      </div>

      {action}

      <div className={cn('mt-7 h-px w-full', dark ? 'bg-[#34322E]' : 'bg-rule')} />
      <div className="flex flex-col gap-2.5 pt-[26px]">
        <span className={cn('font-sans text-[14px]', muted)}>{lead}</span>
        <ul className="flex flex-col gap-2.5">
          {features.map((feature) => (
            <li key={feature} className="flex items-start gap-2.5 font-sans text-[13px] leading-[1.45]">
              <Check className={cn('mt-[2px] h-3.5 w-3.5 shrink-0', muted)} aria-hidden />
              <span>{feature}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The card's button: light on the dark card, dark or outlined on the others. */
export function planButtonClass(variant: 'light' | 'dark' | 'outline', className?: string) {
  return cn(
    'inline-flex w-full items-center justify-center gap-2 rounded-[8px] px-4 py-[11px] font-sans text-[14px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-60',
    variant === 'light' && 'bg-paper text-ink',
    variant === 'dark' && 'bg-ink text-paper',
    variant === 'outline' && 'bg-white text-ink border border-ink',
    className
  );
}

/** Monthly / yearly, as one pill. */
export function IntervalPill({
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
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-[#F0ECE2] p-[3px]">
      {(['month', 'year'] as const).map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          onClick={() => onChange(option)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-3.5 py-[7px] font-sans text-[13px] transition-colors',
            value === option ? 'bg-white font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]' : 'text-ink-soft hover:text-ink'
          )}
        >
          {option === 'month' ? monthly : yearly}
          {option === 'year' && <span className="text-[12px] font-semibold text-[#C2410C]">{save}</span>}
        </button>
      ))}
    </div>
  );
}
