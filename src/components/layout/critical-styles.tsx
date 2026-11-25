'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { onFirstInteraction } from '@/lib/after-first-paint'

/**
 * How a public page gets its CSS without a render-blocking request (#3355).
 *
 * The full stylesheet (`globals.css`, ~247 KB, ~39 KB gzipped) used to be a
 * `<link rel="stylesheet">` in every page's <head>, so on a phone the first
 * paint waited for that request, which delayed mobile LCP. Public pages now
 * get two things instead, from
 * `(public)/layout.tsx`:
 *
 * - `CriticalStyles`: the public pages' share of the same stylesheet, inlined.
 *   `scripts/critical-css/loader.cjs` compiles `globals.css` with Tailwind
 *   scanning only the files a public page can render, on every build, so it
 *   holds every class those pages use and none only the signed-in app uses.
 * - `FullStylesheet`: the full sheet, fetched at the first interaction. It is the same
 *   source in the same order, inserted after the inline copy, so it changes
 *   nothing a public page shows; it is there for anything the scan cannot see
 *   and for a later move into the app.
 *
 * The root 404 does the same (`not-found-page.tsx`). The signed-in app imports
 * `globals.css` statically (`(app)/layout.tsx`) and loads it exactly as before.
 * `globals.css` must not be imported statically anywhere a public page renders,
 * or its link comes back, nor in the root 404 or global-error boundary, whose
 * CSS Next preloads on every page; the first-load-weight test holds that.
 */

/**
 * Server render only. In the browser bundle `typeof window` is a constant, so
 * this `require` and the ~140 KB string it returns are dropped: the CSS
 * reaches the browser once, in the HTML, not again in JavaScript or in the RSC
 * payload. On hydration React finds the server's `<style>` by its `href` and
 * keeps it as it is.
 */
const CRITICAL_CSS: string =
  typeof window === 'undefined'
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('@/styles/globals.css?critical') as { default: string }).default
    : ''

const CRITICAL_CSS_HREF = 'antwork-critical-css'

export function CriticalStyles() {
  return (
    <style href={CRITICAL_CSS_HREF} precedence="critical">
      {CRITICAL_CSS}
    </style>
  )
}

/** Stands in when the sheet's chunk fails: carries on as if it had loaded. */
function FullStylesheetUnavailable({ onLoaded }: { onLoaded?: () => void }) {
  useEffect(() => onLoaded?.(), [onLoaded])
  return null
}

// A chunk that fails to load (offline, a flaky phone connection, a deploy that
// replaced it) must not reach an error boundary: it would swap a page its
// inline CSS already styles for an error screen.
const FullStylesheetImport = dynamic(
  () =>
    import('./full-stylesheet').catch((error) => {
      // error-reporting: log-only — the page is already styled by its inline CSS;
      // the full sheet is a safety net, and a failed chunk is not our code.
      console.warn('Full stylesheet did not load:', error)
      return { default: FullStylesheetUnavailable }
    }),
  { ssr: false }
)

/**
 * The full sheet, at the visitor's first pointer or key press. The inline CSS
 * already holds every rule a public page's source uses, interactive states
 * included, so the full sheet is a safety net for what the scan cannot see,
 * and that only matters to a visitor who interacts. Loaded at hydration it
 * landed among the page's own long tasks; at idle after `load` it still cost
 * Lighthouse ~400 ms of Total Blocking Time on the /automate pages (#3355).
 */
export function FullStylesheet() {
  const [wanted, setWanted] = useState(false)
  useEffect(() => onFirstInteraction(() => setWanted(true)), [])
  return wanted ? <FullStylesheetImport /> : null
}

/**
 * Whether the server inlined the CSS in this document. Not when the page was
 * first rendered in the browser: the 404 Next renders after a `notFound()` in
 * a dynamic route arrives as an empty shell, and `CriticalStyles` has no CSS
 * in the browser.
 */
function serverInlinedCss(): boolean {
  if (typeof document === 'undefined') return true
  return Boolean(document.querySelector(`style[data-href="${CRITICAL_CSS_HREF}"]`)?.textContent)
}

/**
 * `children`, styled from the first frame: at once where the server inlined the
 * CSS, otherwise hidden until the full sheet has arrived, which then loads
 * straight away. For a page that may be rendered in the browser first (the
 * 404), where it used to wait on its stylesheet the same way.
 */
export function WhenStyled({ children }: { children: React.ReactNode }) {
  const [styled, setStyled] = useState(serverInlinedCss)
  return (
    <>
      {!styled && <FullStylesheetImport onLoaded={() => setStyled(true)} />}
      <div style={styled ? undefined : { visibility: 'hidden' }}>{children}</div>
    </>
  )
}
