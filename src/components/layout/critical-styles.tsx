'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { onFirstInteraction } from '@/lib/after-first-paint'
import { criticalCssScope, scopeCovers, type CriticalCssScope } from '@/lib/critical-css-scope'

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
 * The /automate pages inline a smaller sheet, compiled from their own source
 * alone (`criticalCssScope`, src/lib/critical-css-scope.ts): about half the
 * bytes before their hero. A client-side navigation from one of them to
 * another public page, whose rules that sheet may lack, loads the full sheet
 * at once and keeps the page hidden until it has (`useRouteStyled`), so it
 * never shows unstyled.
 *
 * The root 404 does the same (`not-found-page.tsx`). The signed-in app imports
 * `globals.css` statically (`(app)/layout.tsx`) and loads it exactly as before.
 * `globals.css` must not be imported statically anywhere a public page renders,
 * or its link comes back, nor in the root 404 or global-error boundary, whose
 * CSS Next preloads on every page; the first-load-weight test holds that.
 */

/**
 * Server render only. In the browser bundle `typeof window` is a constant, so
 * these `require`s and the strings they return (~160 KB and ~70 KB) are
 * dropped: the CSS reaches the browser once, in the HTML, not again in
 * JavaScript or in the RSC payload. On hydration React finds the server's
 * `<style>` by its `href` and keeps it as it is.
 */
const CRITICAL_CSS: Record<CriticalCssScope, string> =
  typeof window === 'undefined'
    ? {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        public: (require('@/styles/globals.css?critical') as { default: string }).default,
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        automate: (require('@/styles/globals.css?critical-automate') as { default: string }).default,
      }
    : { public: '', automate: '' }

const CRITICAL_CSS_HREF: Record<CriticalCssScope, string> = {
  public: 'antwork-critical-css',
  automate: 'antwork-critical-css-automate',
}

/** The page's inline sheet: the /automate pages' own, or the public pages'. */
export function CriticalStyles() {
  const scope = criticalCssScope(usePathname())
  return (
    <style href={CRITICAL_CSS_HREF[scope]} precedence="critical">
      {CRITICAL_CSS[scope]}
    </style>
  )
}

// Whether the full sheet's chunk has loaded (or failed, and the page carries
// on without it), for every component that waits on it.
let fullSheetLoaded = false
const fullSheetListeners = new Set<() => void>()

function markFullSheetLoaded() {
  if (fullSheetLoaded) return
  fullSheetLoaded = true
  fullSheetListeners.forEach((listener) => listener())
}

function subscribeFullSheet(listener: () => void) {
  fullSheetListeners.add(listener)
  return () => {
    fullSheetListeners.delete(listener)
  }
}

/**
 * Whether the document holds, inline, every rule a page of scope `needed`
 * uses. Always on the server, which inlines the page's own. In the browser,
 * not where the server inlined nothing (a 404 rendered in the browser first)
 * or after a client-side navigation from an /automate page to another public
 * page: the browser renders `CriticalStyles` without CSS.
 */
function documentCovers(needed: CriticalCssScope): boolean {
  if (typeof document === 'undefined') return true
  return (Object.keys(CRITICAL_CSS_HREF) as CriticalCssScope[]).some(
    (inlined) =>
      scopeCovers(inlined, needed) &&
      Boolean(document.querySelector(`style[data-href="${CRITICAL_CSS_HREF[inlined]}"]`)?.textContent)
  )
}

/**
 * Whether the current page can be shown: its rules are inline, or the full
 * sheet has loaded. False only between a client-side navigation to a page the
 * inline sheet does not cover and the full sheet's arrival, which
 * `FullStylesheet` starts at once. `PublicLayoutClient` hides the page for
 * that moment instead of showing it unstyled.
 */
export function useRouteStyled(): boolean {
  const needed = criticalCssScope(usePathname())
  const loaded = useSyncExternalStore(subscribeFullSheet, () => fullSheetLoaded, () => false)
  return loaded || documentCovers(needed)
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
 *
 * At once instead on a page the inline sheet does not cover: after a
 * client-side navigation from an /automate page to another public page.
 */
export function FullStylesheet() {
  const needed = criticalCssScope(usePathname())
  const [interacted, setInteracted] = useState(false)
  useEffect(() => onFirstInteraction(() => setInteracted(true)), [])
  const loaded = useSyncExternalStore(subscribeFullSheet, () => fullSheetLoaded, () => false)
  const wanted = interacted || loaded || !documentCovers(needed)
  return wanted ? <FullStylesheetImport onLoaded={markFullSheetLoaded} /> : null
}

/**
 * `children`, styled from the first frame: at once where the server inlined the
 * CSS, otherwise hidden until the full sheet has arrived, which then loads
 * straight away. For a page that may be rendered in the browser first (the
 * 404, which Next renders after a `notFound()` in a dynamic route as an empty
 * shell), where it used to wait on its stylesheet the same way.
 */
export function WhenStyled({ children }: { children: React.ReactNode }) {
  const styled = useRouteStyled()
  return (
    <>
      {!styled && <FullStylesheetImport onLoaded={markFullSheetLoaded} />}
      <div style={styled ? undefined : { visibility: 'hidden' }}>{children}</div>
    </>
  )
}
