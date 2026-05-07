import React from 'react'
import { cn } from '@/lib/utils'

type Variant = 'primary' | 'neutral'

const base =
  'inline-flex items-center border-[1.5px] border-[#1A1A1A] shadow-[0_3px_0_0_#525252] transition-[transform,box-shadow] duration-100 hover:-translate-y-[1px] hover:shadow-[0_4px_0_0_#525252] active:translate-y-[3px] active:shadow-[0_0_0_0_#525252] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-[0_3px_0_0_#525252] disabled:active:translate-y-0 disabled:active:shadow-[0_3px_0_0_#525252]'

const variants: Record<Variant, string> = {
  primary: 'bg-[#FF6D1F] text-white',
  neutral: 'bg-[#FDFCF9] text-[#1A1A1A]',
}

export function raisedClass(variant: Variant = 'neutral', className?: string) {
  return cn(base, variants[variant], className)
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
