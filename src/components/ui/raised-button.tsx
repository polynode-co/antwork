import React from 'react'
import { cn } from '@/lib/utils'

type Variant = 'primary' | 'neutral'
export type RaisedSize = 'sm' | 'md' | 'lg'

/**
 * The raised look on its own: ink border, hard offset shadow, and the
 * lift-on-hover / press-on-active motion. Shared so buttons and the landing
 * cards (how-it-works steps, feature grid) can't drift apart.
 */
const raisedSurface =
  'border-[1.5px] border-ink shadow-[0_3px_0_0_theme(colors.lift)] transition-[transform,box-shadow] duration-100 hover:-translate-y-[1px] hover:shadow-[0_4px_0_0_theme(colors.lift)] active:translate-y-[3px] active:shadow-[0_0_0_0_theme(colors.lift)]'

const base = `inline-flex items-center ${raisedSurface} disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-[0_3px_0_0_theme(colors.lift)] disabled:active:translate-y-0 disabled:active:shadow-[0_3px_0_0_theme(colors.lift)]`

/**
 * `primary` carries an ink label: ink on flame is about 6.2:1, white on flame
 * 2.8:1, which fails WCAG AA. `orange-label-contrast.test.ts` holds every
 * orange fill in `src/` to that.
 */
const variants: Record<Variant, string> = {
  primary: 'bg-flame text-ink',
  neutral: 'bg-paper text-ink',
}

/**
 * Three sizes, and only three.
 *
 * Before this there were six geometries across the public site — 13/2, 15/9,
 * 15/10, 17/11, 18/11 and 22/13 — for what a reader sees as small, default and
 * large. Nothing chose between them; each call site invented its own padding,
 * so the same button was a different size on the header, the docs rail and the
 * closing panel of a marketing page.
 *
 * `md` is the header's at-rest button, because that is the one button on every
 * page and the one everything else is compared against.
 */
const sizes: Record<RaisedSize, string> = {
  sm: 'gap-[7px] px-[13px] py-2 rounded-[4px] font-sans text-[13px] font-semibold',
  md: 'gap-2 px-[18px] py-[11px] rounded-[4px] font-sans text-[14px] font-semibold',
  lg: 'gap-2 px-[22px] py-[13px] rounded-[4px] font-sans text-[15px] font-semibold',
}

export function raisedClass(
  variant: Variant = 'neutral',
  className?: string,
  size?: RaisedSize
) {
  return cn(base, variants[variant], size && sizes[size], className)
}

/** Sized shorthand, so a call site names a size instead of typing padding. */
export function raisedButtonClass(
  variant: Variant = 'neutral',
  size: RaisedSize = 'md',
  className?: string
) {
  return cn(base, variants[variant], sizes[size], className)
}

/**
 * Raised treatment for non-button surfaces — same border, shadow and hover /
 * active motion as `raisedClass`, minus the button-only bits (`inline-flex`
 * and the `disabled:` states) so the caller controls its own layout.
 */
export function raisedCardClass(className?: string) {
  return cn(raisedSurface, variants.neutral, className)
}


type RaisedButtonProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'className'
> & {
  variant?: Variant
  className?: string
}

export const RaisedButton = React.forwardRef<HTMLButtonElement, RaisedButtonProps>(
  ({ variant = 'neutral', className, type = 'button', ...rest }, ref) => (
    <button ref={ref} type={type} className={raisedClass(variant, className)} {...rest} />
  )
)
RaisedButton.displayName = 'RaisedButton'
