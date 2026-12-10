import type { CSSProperties, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * A control drawn as part of a platform's own chrome in a preview: the menu
 * dots, close, like, share, follow and tab bar icons. It is a picture, not a
 * control, so it is not focusable, not announced to screen readers, and takes
 * no pointer events: a click on it lands on the preview behind it, like a
 * click anywhere else in the mock. Real actions in a preview (retry, mute,
 * carousel dots) stay buttons with a handler.
 */
export function MockControl({
  className,
  style,
  children,
}: {
  className?: string
  style?: CSSProperties
  children?: ReactNode
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block pointer-events-none select-none', className)}
      style={style}
    >
      {children}
    </span>
  )
}
