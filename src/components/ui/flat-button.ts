import { cn } from '@/lib/utils'

/**
 * The quiet button of the v3 workspace pages (Home v3, Posts v3 in antwork.pen):
 * white with a thin rule and 6px corners, no hard shadow. `primary` is the one
 * orange action a view has, with an ink label (white on flame fails AA).
 */
export function flatButtonClass(variant: 'primary' | 'neutral' = 'neutral', size: 'sm' | 'xs' = 'sm', extra?: string): string {
  return cn(
    'inline-flex items-center justify-center gap-1.5 rounded-[6px] border font-sans font-medium whitespace-nowrap transition-colors',
    'disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40',
    size === 'sm' ? 'h-8 px-3 text-[12.5px]' : 'h-7 px-2.5 text-[12px]',
    variant === 'primary'
      ? 'bg-flame border-flame text-ink hover:bg-flame/90'
      : 'bg-white border-rule text-ink hover:bg-band hover:border-rule-strong',
    extra,
  )
}
