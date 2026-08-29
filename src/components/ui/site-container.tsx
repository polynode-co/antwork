import React from 'react'
import { cn } from '@/lib/utils'

/**
 * The one column every public page is drawn in.
 *
 * `LandingHeader` has always capped its contents at 1280 and nothing else did.
 * On a 1710px screen that put the logo at x=208 and the page's own headline at
 * x=80 — a 128px step between the header and the page under it, widening with
 * the monitor. The footer, the docs pages, the automate cluster and the
 * contact page each had their own answer, and none of them was the header's.
 *
 * So: the header's exact geometry, named once. Padding on the outside, the cap
 * on the inside, which is what makes a band's background reach the window edge
 * while its contents line up with the nav above.
 *
 *   <div className={SITE_BAND}>          full-bleed background lives here
 *     <div className={SITE_COLUMN}>      contents line up with the header
 *
 * `Band` does both for the common case.
 */

/** Outer gutter. Identical to `LandingHeader`'s, deliberately. */
export const SITE_BAND = 'px-[18px] md:px-10'

/** Inner cap. The 1280 the header has always used. */
export const SITE_COLUMN = 'mx-auto w-full max-w-[1280px]'

/** Both at once: a full-width band whose contents sit in the site column. */
export function Band({
  as: Tag = 'section',
  className,
  outerClassName,
  children,
  ...rest
}: {
  as?: 'section' | 'div' | 'footer' | 'nav'
  /** Classes for the inner column — layout, spacing, gaps. */
  className?: string
  /** Classes for the full-bleed outer — backgrounds and edge borders. */
  outerClassName?: string
  children: React.ReactNode
} & Omit<React.HTMLAttributes<HTMLElement>, 'className' | 'children'>) {
  return (
    <div className={cn(SITE_BAND, outerClassName)}>
      <Tag className={cn(SITE_COLUMN, className)} {...rest}>
        {children}
      </Tag>
    </div>
  )
}
