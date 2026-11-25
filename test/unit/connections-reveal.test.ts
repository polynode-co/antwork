/**
 * #3380: on a phone the Connections "Add a network" panel stacks its network
 * list above the selected network's pane, so a tap on a network (the one
 * already selected above all) changed nothing on screen. `revealInScroller`
 * brings that pane's head, with its Connect button, into view in whatever
 * element scrolls it.
 */
import { revealInScroller } from '@/components/connections/reveal'

class FakeEl {
  parentElement: FakeEl | null = null
  scrollTop = 0
  overflowY = 'visible'
  constructor(
    public scrollHeight = 0,
    public clientHeight = 0,
    private rect: () => { top: number; bottom: number } = () => ({ top: 0, bottom: 0 })
  ) {}
  getBoundingClientRect() {
    return this.rect()
  }
}

const g = globalThis as unknown as Record<string, unknown>

beforeEach(() => {
  g.HTMLElement = FakeEl
  g.window = { innerHeight: 800, getComputedStyle: (n: FakeEl) => ({ overflowY: n.overflowY }) }
  g.document = { scrollingElement: null }
})

afterEach(() => {
  delete g.HTMLElement
  delete g.window
  delete g.document
})

/** A scroller showing 100..700 of the viewport, the target `offset` px into its content. */
function setup(offset: number) {
  const scroller = new FakeEl(3000, 600, () => ({ top: 100, bottom: 700 }))
  scroller.overflowY = 'auto'
  const wrapper = new FakeEl() // PageShell's overflow-hidden: not a scrollport
  wrapper.overflowY = 'hidden'
  wrapper.parentElement = scroller
  const target = new FakeEl(0, 0, () => {
    const top = 100 + offset - scroller.scrollTop
    return { top, bottom: top + 40 }
  })
  target.parentElement = wrapper
  return { scroller, target: target as unknown as HTMLElement }
}

describe('revealInScroller', () => {
  it('scrolls the pane head below the stacked list up into view', () => {
    const { scroller, target } = setup(900)
    expect(revealInScroller(target)).toBe(true)
    expect(scroller.scrollTop).toBe(888) // its top 12px under the scroller's
    expect(target.getBoundingClientRect().top).toBe(112)
  })

  it('leaves a head that is already on screen where it is', () => {
    const { scroller, target } = setup(200)
    expect(revealInScroller(target)).toBe(false)
    expect(scroller.scrollTop).toBe(0)
  })

  it('scrolls back down to a head scrolled off the top', () => {
    const { scroller, target } = setup(300)
    scroller.scrollTop = 500
    expect(revealInScroller(target)).toBe(true)
    expect(scroller.scrollTop).toBe(288)
  })

  it('falls back to the page when no ancestor scrolls', () => {
    const page = new FakeEl(3000, 800)
    ;(g.document as { scrollingElement: unknown }).scrollingElement = page
    const target = new FakeEl(0, 0, () => ({ top: 1200 - page.scrollTop, bottom: 1240 - page.scrollTop }))
    target.parentElement = new FakeEl()
    expect(revealInScroller(target as unknown as HTMLElement)).toBe(true)
    expect(page.scrollTop).toBe(1188)
  })

  it('reports no move when nothing can scroll', () => {
    const target = new FakeEl(0, 0, () => ({ top: 1200, bottom: 1240 }))
    expect(revealInScroller(target as unknown as HTMLElement)).toBe(false)
  })
})
