/**
 * #3034: "Open in ChatGPT" did nothing for an iPhone Safari visitor, who
 * tapped it about 30 times in 50 seconds. `src/lib/handoff.ts` holds the
 * rules the buttons now follow: a tap that leaves the page in front is called
 * stalled and gets a fallback, a tap that hands off is left alone, and taps
 * repeated while nothing happens are one attempt.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { countsAsAttempt, HANDOFF_REPEAT_MS, HANDOFF_WAIT_MS, opensInBackground, sameTabUrl, watchHandoff } from '@/lib/handoff'
import { CHATGPT_APP_URL, CLAUDE_AI_ADD_CONNECTOR_URL } from '@/lib/mcp-install'

/** A document or window that only knows how to listen and be told. */
function target(visibilityState = 'visible') {
  const listeners = new Map<string, Set<() => void>>()
  return {
    visibilityState,
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn)
    },
    fire(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn()
    },
    count() {
      return [...listeners.values()].reduce((n, s) => n + s.size, 0)
    },
  }
}

function watch() {
  const doc = target()
  const win = target()
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = []
  const calls: string[] = []
  const cancel = watchHandoff(
    {
      doc,
      win,
      setTimer: (fn, ms) => timers.push({ fn, ms, cleared: false }) - 1,
      clearTimer: (id) => void (timers[id as number].cleared = true),
    },
    { onLeft: () => calls.push('left'), onStalled: () => calls.push('stalled') },
  )
  const elapse = () => timers.filter((t) => !t.cleared).forEach((t) => t.fn())
  return { doc, win, timers, calls, cancel, elapse }
}

describe('a tap that should hand off to another app', () => {
  it('is stalled when the page is still in front after the wait: the 30-tap case', () => {
    const w = watch()
    expect(w.timers[0].ms).toBe(HANDOFF_WAIT_MS)
    w.elapse()
    expect(w.calls).toEqual(['stalled'])
    expect(w.doc.count() + w.win.count()).toBe(0)
  })

  it('is left alone when the page goes to the background, a new tab takes focus, or it unloads', () => {
    const hidden = watch()
    hidden.doc.visibilityState = 'hidden'
    hidden.doc.fire('visibilitychange')
    hidden.elapse()
    expect(hidden.calls).toEqual(['left'])

    const blurred = watch()
    blurred.win.fire('blur')
    blurred.elapse()
    expect(blurred.calls).toEqual(['left'])

    const unloaded = watch()
    unloaded.win.fire('pagehide')
    unloaded.elapse()
    expect(unloaded.calls).toEqual(['left'])
  })

  it('ignores a visibility change that leaves the page visible, and says nothing once cancelled', () => {
    const w = watch()
    w.doc.fire('visibilitychange')
    expect(w.calls).toEqual([])
    w.cancel()
    w.elapse()
    w.win.fire('blur')
    expect(w.calls).toEqual([])
    expect(w.doc.count() + w.win.count()).toBe(0)
  })
})

describe('counting attempts', () => {
  it('counts the first tap, and not the ones repeated while nothing happens', () => {
    expect(countsAsAttempt(null, 1000)).toBe(true)
    expect(countsAsAttempt({ at: 1000, left: false }, 2700)).toBe(false)
    expect(countsAsAttempt({ at: 1000, left: false }, 1000 + HANDOFF_REPEAT_MS - 1)).toBe(false)
  })

  it('counts again after a real handoff, or once enough time has passed', () => {
    expect(countsAsAttempt({ at: 1000, left: true }, 2700)).toBe(true)
    expect(countsAsAttempt({ at: 1000, left: false }, 1000 + HANDOFF_REPEAT_MS)).toBe(true)
  })

  it('thirty taps in fifty seconds, none of them leaving the page, are one attempt and not thirty', () => {
    let prev: { at: number; left: boolean } | null = null
    let counted = 0
    for (let i = 0; i < 30; i++) {
      const now = Math.round((i * 50_000) / 30)
      if (countsAsAttempt(prev, now)) counted++
      prev = { at: now, left: false }
    }
    // Each tap restarts the window, so a steady hammering counts once.
    expect(counted).toBe(1)
  })
})

describe('the fallback link', () => {
  it("keeps ChatGPT's listing in the browser, with the parameter its app-link file excludes", () => {
    const url = new URL(sameTabUrl(CHATGPT_APP_URL))
    expect(url.origin + url.pathname).toBe(CHATGPT_APP_URL)
    expect(url.searchParams.get('no_universal_links')).toBe('1')
  })

  it('leaves every other destination as it is', () => {
    expect(sameTabUrl(CLAUDE_AI_ADD_CONNECTOR_URL)).toBe(CLAUDE_AI_ADD_CONNECTOR_URL)
    expect(sameTabUrl('cursor://anysphere.cursor-deeplink/mcp/install?name=antwork')).toBe('cursor://anysphere.cursor-deeplink/mcp/install?name=antwork')
    expect(sameTabUrl('not a url')).toBe('not a url')
  })
})

describe('a click the browser opens in the background', () => {
  it('is not watched: the page staying in front is what the visitor asked for', () => {
    expect(opensInBackground({ button: 0 })).toBe(false)
    expect(opensInBackground({})).toBe(false)
    expect(opensInBackground({ button: 1 })).toBe(true)
    expect(opensInBackground({ button: 0, metaKey: true })).toBe(true)
    expect(opensInBackground({ button: 0, ctrlKey: true })).toBe(true)
    expect(opensInBackground({ button: 0, shiftKey: true })).toBe(true)
  })
})

describe('the buttons that hand off', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it('stay real anchors that never cancel the navigation, so iOS can still route the tap', () => {
    for (const path of ['src/components/automate/connect-cta.tsx', 'src/components/onboarding/install-instructions.tsx', 'src/components/ui/handoff.tsx']) {
      const src = read(path)
      expect(src).not.toMatch(/\.preventDefault\(\)/)
      expect(src).not.toMatch(/window\.open\(/)
    }
  })

  it("keep the fallback legible on the phone's sticky bar when it takes the dark footer's colour", () => {
    // The bar says which surface it is; the fallback's text and both its actions answer it.
    const bar = read('src/components/automate/phone-sticky-bar.tsx')
    expect(bar).toMatch(/data-surface=\{onFooter \? 'dark' : 'light'\}/)
    expect(bar).toMatch(/'group\/bar /)
    const fallback = read('src/components/ui/handoff.tsx')
    expect(fallback).toMatch(/text-ink-soft group-data-\[surface=dark\]\/bar:text-white\/75/)
    expect(fallback).toMatch(/FALLBACK_LINK = 'text-ink group-data-\[surface=dark\]\/bar:text-white'/)
    expect(fallback.match(/cn\([^)]*FALLBACK_LINK\)/g)).toHaveLength(2)
  })

  it('answer a stalled tap with the fallback, on /automate and in the app', () => {
    for (const path of ['src/components/automate/connect-cta.tsx', 'src/components/onboarding/install-instructions.tsx']) {
      const src = read(path)
      expect(src).toMatch(/useHandoff\(\)/)
      expect(src).toMatch(/phase === 'stalled' && <HandoffFallback/)
    }
  })
})
