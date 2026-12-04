/**
 * Opening a folded sidebar group scrolls its pages into view. The last group
 * sits at the bottom of a scroller with a hidden scrollbar, so on a short
 * window its rows used to open below the fold and only the chevron changed.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { scrollTopToReveal } from '@/components/navigation/reveal-in-scroller'

describe('scrollTopToReveal', () => {
  const view = { scrollTop: 0, clientHeight: 300 }

  it('leaves the scroller alone when the block already fits', () => {
    expect(scrollTopToReveal({ ...view, top: 100, bottom: 250 })).toBe(0)
  })

  it('lifts a block that hangs below until its bottom is on the bottom edge', () => {
    expect(scrollTopToReveal({ ...view, top: 280, bottom: 360 })).toBe(60)
  })

  it('shows the top of a block taller than the view', () => {
    expect(scrollTopToReveal({ ...view, top: 200, bottom: 600 })).toBe(200)
  })

  it('scrolls back up to a block that starts above the view', () => {
    expect(scrollTopToReveal({ scrollTop: 200, clientHeight: 300, top: 120, bottom: 180 })).toBe(120)
  })
})

describe('the sidebar', () => {
  const sidebar = readFileSync(join(process.cwd(), 'src/components/navigation/app-sidebar.tsx'), 'utf8')

  it('marks each group and reveals it only when it is being opened', () => {
    expect(sidebar).toContain('data-nav-group={group.key}')
    expect(sidebar).toContain('if (!open) setRevealGroup(group.key)')
  })

  it('moves its own scroller with an instant scrollTop', () => {
    expect(sidebar).toContain('ref={navScrollerRef}')
    expect(sidebar).toMatch(/scroller\.scrollTop = scrollTopToReveal\(/)
  })
})
