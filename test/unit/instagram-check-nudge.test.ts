/**
 * #3451: on Connections, a press of "Connect Instagram" while the Instagram
 * account check was already open set only state that already held, so nothing
 * changed on screen; on a phone the check sits below the button, out of view.
 * Each such press now bumps the check's `nudge`, which scrolls it back on
 * screen, focuses it and flashes it.
 */
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@/i18n/routing', () => ({ Link: () => null }))
jest.mock('@/lib/analytics', () => ({ trackEvent: jest.fn() }))

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { revealInstagramCheck } from '@/components/socials/instagram-account-check'

class FakeEl {
  parentElement: FakeEl | null = null
  scrollTop = 0
  overflowY = 'visible'
  focus = jest.fn()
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
  g.window = { innerHeight: 800, getComputedStyle: (n: FakeEl) => ({ overflowY: n.overflowY }) }
  g.document = { scrollingElement: null }
})

afterEach(() => {
  delete g.window
  delete g.document
})

/** A phone scroller showing 100..700, the check `offset` px into its content under an overflow-hidden shell. */
function setup(offset: number) {
  const scroller = new FakeEl(3000, 600, () => ({ top: 100, bottom: 700 }))
  scroller.overflowY = 'auto'
  const shell = new FakeEl()
  shell.overflowY = 'hidden'
  shell.parentElement = scroller
  const check = new FakeEl(0, 0, () => {
    const top = 100 + offset - scroller.scrollTop
    return { top, bottom: top + 200 }
  })
  check.parentElement = shell
  return { scroller, check }
}

describe('revealInstagramCheck', () => {
  it('scrolls a check below the Connect button on screen and focuses it', () => {
    const { scroller, check } = setup(900)
    revealInstagramCheck(check as unknown as HTMLElement)
    // Its bottom 96px above the scroller's, clear of the mobile tab bar.
    expect(scroller.scrollTop).toBe(596)
    expect(check.getBoundingClientRect().bottom).toBe(604)
    expect(check.focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('leaves a check already on screen where it is, and still focuses it', () => {
    const { scroller, check } = setup(200)
    revealInstagramCheck(check as unknown as HTMLElement)
    expect(scroller.scrollTop).toBe(0)
    expect(check.focus).toHaveBeenCalledTimes(1)
  })
})

describe('Connections wiring', () => {
  const tab = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
  const check = readFileSync(join(process.cwd(), 'src/components/socials/instagram-account-check.tsx'), 'utf8')

  it('a Connect press that lands on the check bumps its nudge, even when it is already open', () => {
    expect(tab).toMatch(
      /const startConnect = \(platform: SocialPlatform\) => \{\s*if \(platform === 'instagram'[^\n]*\{\s*setInstagramCheckOpen\(true\);\s*setInstagramCheckNudge\(\(n\) => n \+ 1\);/
    )
    expect(tab).toMatch(/<InstagramAccountCheck[\s\S]{0,300}nudge=\{instagramCheckNudge\}/)
  })

  it('the check reveals itself on every nudge, and flashes on all but its opening one', () => {
    expect(check).toMatch(/revealInstagramCheck\(node\);\s*if \(nudge !== openedAt\.current\) flashInstagramCheck\(node\);\s*\}, \[nudge\]\);/)
  })
})
