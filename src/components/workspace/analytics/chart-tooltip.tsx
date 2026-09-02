'use client'

import React from 'react'

import { cn } from '@/lib/utils'

/**
 * The hover tooltip shared by the two daily charts.
 *
 * It sits on the BAR rather than the cursor, deliberately: anchored to the
 * pointer it would sit under it, and moving toward the tooltip would dismiss it.
 *
 * The anchoring is the reason this is a component and not two copies of a
 * className. Centred on the bar (`left-1/2 -translate-x-1/2`) the tooltip is
 * roughly 200px wide over a bar a few pixels wide, so on the last few days of a
 * window half of it hangs past the card and pushed the page into a horizontal
 * scroll. Both charts had the identical markup and therefore the identical bug,
 * so the fix lives in one place — the next chart to want a tooltip inherits it
 * rather than copying the broken version a third time.
 *
 * Near an edge it anchors to that edge instead of centring, so the tooltip grows
 * inward. Left and right thresholds are deliberately generous: being slightly
 * off-centre over the third-from-last bar costs nothing, and clipping does.
 */
export function ChartTooltip({
  index,
  count,
  children,
}: {
  /** Position of this bar in the series. */
  index: number
  /** How many bars the series has. */
  count: number
  children: React.ReactNode
}) {
  // A short series has wide bars and a centred tooltip is nearly flush already,
  // so only fall back to edge anchoring when there is something to protect.
  const nearStart = count > 4 && index <= 1
  const nearEnd = count > 4 && index >= count - 2

  return (
    <div
      className={cn(
        'pointer-events-none absolute bottom-full z-10 mb-1.5 whitespace-nowrap rounded-[3px] border-[1.5px] border-ink bg-paper px-2.5 py-1.5 shadow-[0_2px_0_0_theme(colors.lift)]',
        nearEnd ? 'right-0' : nearStart ? 'left-0' : 'left-1/2 -translate-x-1/2'
      )}
    >
      {children}
    </div>
  )
}
