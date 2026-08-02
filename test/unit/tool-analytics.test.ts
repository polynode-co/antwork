import { EVENTS } from '@/lib/events'

const trackEvent = jest.fn()
jest.mock('@/lib/analytics', () => ({
  trackEvent: (...args: unknown[]) => trackEvent(...args),
}))

import {
  trackToolUsage,
  trackToolView,
  trackResultCopy,
  trackCTAClick,
  trackRelatedToolClick,
} from '@/lib/tool-analytics'

/**
 * Guards event NAMES, not event volume.
 *
 * Both of the bugs below reached production and were only found by reading the
 * raw event list months later:
 *
 * 1. The helper emitted `` `tool_${action}` `` over actions already called
 *    `tool_viewed` / `tool_used`, so prd carries `tool_tool_viewed` events.
 * 2. It spread caller details over its own `action`, so a call site passing
 *    `action: 'split_thread'` silently created a `tool_split_thread` event.
 *    prd has that one, plus `tool_platform_selected` from the size guide.
 *
 * A wrong event name is invisible — nothing errors, the funnel just quietly
 * has no data in it. That is why this is a test and not a code comment.
 */
describe('tool analytics event names', () => {
  beforeEach(() => trackEvent.mockClear())

  it('emits the canonical names, not a doubly-prefixed one', () => {
    trackToolView('character-counter')
    trackToolUsage('character-counter')
    trackResultCopy('character-counter')

    const names = trackEvent.mock.calls.map(([name]) => name)
    expect(names).toEqual([EVENTS.TOOL_VIEWED, EVENTS.TOOL_USED, EVENTS.TOOL_RESULT_COPIED])
    expect(names).not.toContain('tool_tool_viewed')
    expect(names).not.toContain('tool_tool_used')
  })

  it('cannot have its event name overridden by caller details', () => {
    // The exact call shape from src/components/tools/character-counter/counter.tsx
    // that minted `tool_split_thread` in production.
    trackToolUsage('character-counter', {
      tool_action: 'split_thread',
      platform: 'x',
      thread_count: 3,
    })

    const [name, props] = trackEvent.mock.calls[0]
    expect(name).toBe(EVENTS.TOOL_USED)
    expect(props).toMatchObject({
      tool_name: 'character-counter',
      tool_category: 'free_tools',
      tool_action: 'split_thread',
      platform: 'x',
    })
  })

  it('stamps tool_name and tool_category on every event', () => {
    trackCTAClick('font-generator', 'top_banner')
    trackRelatedToolClick('font-generator', 'character-counter')

    for (const [, props] of trackEvent.mock.calls) {
      expect(props).toMatchObject({ tool_category: 'free_tools' })
      expect(props.tool_name).toBeTruthy()
    }
  })

  it('keeps every event name in the shared constant', () => {
    // Nothing may interpolate an event name; if it is not in EVENTS it cannot
    // be found by grep, reviewed in a diff, or trusted in a funnel.
    const declared = new Set<string>(Object.values(EVENTS))
    trackToolView('font-generator')
    trackToolUsage('font-generator')
    trackResultCopy('font-generator')
    trackCTAClick('font-generator', 'bottom_cta')
    trackRelatedToolClick('font-generator', 'image-size-guide')

    for (const [name] of trackEvent.mock.calls) {
      expect(declared.has(name)).toBe(true)
    }
  })
})
