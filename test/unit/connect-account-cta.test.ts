import { readFileSync } from 'fs'
import { join } from 'path'
import { EVENTS } from '@/lib/events'

/**
 * "Connect account" is the primary button on the page a new account lands on
 * after signup, and until 2026-09-21 its entire effect was `scroller.scrollTop
 * = …`. That is the right thing to do — there is no connect action without a
 * platform, so the honest move is to take you to the choice — right up until
 * the choice is already on screen, at which point the page's main call to
 * action did nothing at all.
 *
 * The billing strip below it already solved this for itself by disappearing
 * while the picker is in view (see `account-count-scope.test.ts`). The topbar's
 * cannot: it is the only connect affordance a new account sees above the fold.
 *
 * It was also silent. `social_connect_started` fires once a platform is picked,
 * so a user who reached for the grid and chose nothing emitted nothing, and
 * "never found the button" and "found it and stopped" were the same empty
 * funnel. A signup on 2026-09-19 clicked this button four seconds after
 * landing and left six seconds later; $autocapture was the only trace.
 */

const PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx'),
  'utf8'
)
const TAB = readFileSync(
  join(process.cwd(), 'src/components/workspace/socials-tab.tsx'),
  'utf8'
)
const ANALYTICS = readFileSync(join(process.cwd(), 'src/lib/analytics.ts'), 'utf8')

describe('the click lands whether or not the scroll moved', () => {
  it('focuses the picker', () => {
    // `preventScroll` because the assignment above it already chose where the
    // scrollport sits; letting the browser scroll to the focused node would
    // fight it.
    expect(PAGE).toContain('target.focus({ preventScroll: true })')
  })

  it('flashes the picker', () => {
    expect(PAGE).toContain("const flash = ['ring-2', 'ring-flame'")
    expect(PAGE).toContain('target.classList.add(...flash')
    expect(PAGE).toContain('target.classList.remove(...flash)')
  })

  it('clears a flash still in flight when the page unmounts', () => {
    // The timeout writes classes to the node. On a navigation away mid-flash
    // that node is detached.
    expect(PAGE).toContain('window.clearTimeout(flashTimer.current)')
  })

  it('keeps the topbar button visible even when the picker is in view', () => {
    // The opposite rule to the billing strip's, and deliberately so: hiding
    // this one would leave a fresh workspace with no connect affordance above
    // the fold, which is the failure it exists to prevent.
    expect(PAGE).toContain("onClick={() => goToPicker('topbar')}")
    expect(PAGE).not.toContain('pickerVisible && (')
  })
})

describe('the picker can be reached without a mouse', () => {
  it('is focusable', () => {
    expect(TAB).toContain('id="add-account"')
    expect(TAB).toContain('tabIndex={-1}')
  })

  it('does not paint a focus outline on a div nobody tabbed to', () => {
    expect(TAB).toContain('scroll-mt-24 outline-none')
  })
})

describe('reaching for the picker is countable', () => {
  it('has an event of its own, before a platform is chosen', () => {
    expect(EVENTS.SOCIAL_PICKER_REACHED).toBe('social_picker_reached')
  })

  it('carries which affordance was used', () => {
    expect(ANALYTICS).toContain('socialPickerReached: (source:')
    expect(ANALYTICS).toContain('EVENTS.SOCIAL_PICKER_REACHED, { source }')
  })

  it('reports from all three paths in', () => {
    // The sidebar widget is a navigation rather than a click — it lands here
    // with `?addAccount=1` — so it would be missed by instrumenting the
    // buttons alone.
    for (const source of ['topbar', 'billing_strip', 'sidebar']) {
      expect(PAGE).toContain(`goToPicker('${source}')`)
    }
  })

  it('fires before the scroll, not after', () => {
    // The scroll can early-return on a page that has not painted the grid yet.
    // Reporting after it would drop exactly the clicks worth counting.
    const report = PAGE.indexOf('activation.socialPickerReached(source)')
    const scroll = PAGE.indexOf('scroller.scrollTop = Math.max(')
    expect(report).toBeGreaterThan(-1)
    expect(report).toBeLessThan(scroll)
  })
})
