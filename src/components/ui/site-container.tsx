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

/**
 * The same column on a single element, for a section with no full-bleed
 * background of its own.
 *
 * `SITE_BAND` + `SITE_COLUMN` needs two elements because the background has to
 * escape the cap. Where there is no background, one element does it — and it
 * lands on exactly the same pixel:
 *
 *   nested:  40 + (W - 80 - 1280) / 2  =  (W - 1360) / 2 + 40
 *   inline:  (W - 1360) / 2 + 40
 *
 * 1360 is 1280 plus the two 40px gutters, which is why the arithmetic closes.
 * Do not "simplify" this to max-w-[1280px] with padding inside — that is the
 * bug this file exists to end, and it indents the content another 80px.
 */
export const SITE_INLINE = 'mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10'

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
