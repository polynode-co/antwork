/**
 * The server cannot know who is signed in, so `/oauth/consent` and the
 * first-account step send their card for each audience and an inline script
 * marks `<html>` with which one to show (#358). It is a hint for the picture:
 * the guard and the page still decide from the real auth state.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { runInNewContext } from 'vm'
import { FIRST_PAINT_HINT_SOURCE } from '@/lib/first-paint-hint'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

function marks({ keys = [] as string[], coarse = false, userAgent = 'Mozilla/5.0 (Macintosh)', storage = true }) {
  const set: string[] = []
  const window = {
    get localStorage() {
      if (!storage) throw new Error('SecurityError')
      return { length: keys.length, key: (i: number) => keys[i] }
    },
    matchMedia: () => ({ matches: coarse }),
    navigator: { userAgent },
  }
  runInNewContext(FIRST_PAINT_HINT_SOURCE, {
    window,
    document: { documentElement: { setAttribute: (name: string) => set.push(name) } },
  })
  return set
}

it('marks a browser that holds a Firebase session', () => {
  expect(marks({ keys: ['theme', 'firebase:authUser:key:[DEFAULT]'] })).toEqual(['data-signed-in'])
  expect(marks({ keys: ['theme'] })).toEqual([])
})

it('marks a touch device, and survives blocked storage', () => {
  expect(marks({ coarse: true })).toEqual(['data-touch'])
  expect(marks({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', storage: false })).toEqual(['data-touch'])
})

it('has a rule for every audience a page names', () => {
  const css = read('src/styles/globals.css')
  for (const name of ['signed-in', 'signed-out', 'touch', 'tabs']) {
    expect(css).toContain(`[data-paint-for='${name}']`)
  }
})

describe('the first-account step while the guard is checking', () => {
  const step = read('src/app/[locale]/(app)/setup/first-account/page.tsx')

  it('is drawn by the guard, on this path only', () => {
    const guard = read('src/components/auth/auth-guard.tsx')
    expect(guard).toContain('stripLocalePrefix(pathname) === FIRST_ACCOUNT_PATH')
    expect(guard).toMatch(/case 'loading':\s+if \(paintsWhileChecking\) return <>\{children\}<\/>;/)
  })

  it('cannot be pressed, and selects no workspace, until the check has settled', () => {
    expect(step).toContain('inert={!ready}')
    expect(step).toContain('const ready = settled && !!currentWorkspace')
    expect(step).toContain('if (!settled || loading || currentWorkspace) return')
  })

  it('is rendered per request, with the hint before it', () => {
    const layout = read('src/app/[locale]/(app)/setup/first-account/layout.tsx')
    expect(layout).toContain("export const dynamic = 'force-dynamic'")
    expect(layout.indexOf('FIRST_PAINT_HINT_SOURCE }}')).toBeLessThan(layout.indexOf('{children}'))
  })
})
