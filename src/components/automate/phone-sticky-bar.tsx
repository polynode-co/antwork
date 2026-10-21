import React from 'react'

/**
 * The phone's primary action, pinned to the bottom of the viewport so it stays
 * in reach while the reader scrolls. Phones only (below Tailwind `md`, the
 * breakpoint the hero card switches at). Every /automate hub and leaf page
 * has one; see `phoneBarFor` in `src/lib/automate-setup.ts`.
 */
export function PhoneStickyBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="md:hidden fixed inset-x-0 bottom-0 z-40 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] bg-paper/95 backdrop-blur border-t border-rule">
      {children}
    </div>
  )
}

/** Room at the end of the page for the bar, so it never covers the footer. */
export function PhoneStickyBarSpacer() {
  return <div aria-hidden="true" className="h-[84px] md:hidden" />
}
