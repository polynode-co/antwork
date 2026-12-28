import { readFileSync } from 'fs'
import { join } from 'path'
import {
  CONSENT_HISTORY_KEY,
  type ConsentView,
  approvedClientName,
  countExpiredRepeats,
  markApproved,
  markDecided,
  readConsentHistory,
  recordView,
  showsRepeatNote,
  writeConsentHistory,
} from '@/lib/oauth-consent-repeats'

const now = 1_790_000_000_000
const min = 60_000

/** A request viewed `ago` ms before now that lived ten minutes. */
const view = (code: string, ago: number, over: Partial<ConsentView> = {}): ConsentView => ({
  code,
  clientId: 'proxy',
  uid: 'u1',
  viewedAt: now - ago,
  expiresAt: now - ago + 10 * min,
  decided: false,
  ...over,
})

const current = { code: 'now', clientId: 'proxy', uid: 'u1' }
const noteFor = (history: ConsentView[], cur: { code: string; clientId: string; uid: string | null } = current) =>
  showsRepeatNote(countExpiredRepeats(history, cur, now))

describe('the repeat note on the consent page', () => {
  it('shows after two expired consents from the same client and user in the last hour', () => {
    // The pattern: a run every 15 minutes, two
    // requests about ten seconds apart each time, none answered.
    expect(noteFor([view('a', 30 * min), view('b', 30 * min - 10_000)])).toBe(true)
    expect(noteFor([view('a', 45 * min), view('b', 15 * min)])).toBe(true)
  })

  it('does not show on a first request, or after a single expiry', () => {
    expect(noteFor([])).toBe(false)
    expect(noteFor([view('a', 20 * min)])).toBe(false)
  })

  it('does not count a request that is still live', () => {
    // The second request of a run, ten seconds after the first, sees the first
    // still open: two live tabs are not yet a repeat.
    expect(noteFor([view('a', 20 * min), view('b', 10_000)])).toBe(false)
  })

  it('does not count a request that was approved or denied', () => {
    expect(noteFor([view('a', 30 * min, { decided: true }), view('b', 20 * min)])).toBe(false)
  })

  it('only counts the last hour', () => {
    expect(noteFor([view('a', 70 * min), view('b', 20 * min)])).toBe(false)
  })

  it('only counts the same client', () => {
    expect(noteFor([view('a', 30 * min, { clientId: 'claude' }), view('b', 20 * min)])).toBe(false)
  })

  it('only counts the same user, treating a signed-out view as unknown rather than different', () => {
    expect(noteFor([view('a', 30 * min, { uid: 'u2' }), view('b', 20 * min)])).toBe(false)
    expect(noteFor([view('a', 30 * min, { uid: null }), view('b', 20 * min)])).toBe(true)
    expect(noteFor([view('a', 30 * min), view('b', 20 * min)], { ...current, uid: null })).toBe(true)
  })

  it('never counts the request on screen, nor one without a deadline', () => {
    expect(noteFor([view('now', 30 * min), view('b', 20 * min)])).toBe(false)
    expect(noteFor([view('a', 30 * min, { expiresAt: null }), view('b', 20 * min)])).toBe(false)
  })
})

describe('the consent history', () => {
  it('keeps one entry per request, filling in the user once signed in', () => {
    const signedOut = recordView([], view('a', 0, { uid: null }), now)
    const signedIn = recordView(signedOut, view('a', 0), now)
    expect(signedIn).toHaveLength(1)
    expect(signedIn[0].uid).toBe('u1')
  })

  it('drops entries older than the window and stays bounded', () => {
    expect(recordView([view('old', 2 * 60 * min)], view('a', 0), now).map((v) => v.code)).toEqual(['a'])
    let history: ConsentView[] = []
    for (let i = 0; i < 80; i++) history = recordView(history, view(`c${i}`, 0), now)
    expect(history.length).toBeLessThanOrEqual(50)
    expect(history.at(-1)?.code).toBe('c79')
  })

  it('marks a decision, so a decided request is not a repeat even after its deadline', () => {
    const history = markDecided([view('a', 30 * min), view('b', 20 * min)], 'a')
    expect(history.find((v) => v.code === 'a')?.decided).toBe(true)
    expect(noteFor(history)).toBe(false)
  })

  it('remembers an approval under the client name, through a later view and storage', () => {
    const approved = markApproved([view('a', 5 * min), view('b', 4 * min)], 'a', 'Claude')
    expect(approvedClientName(approved, 'a')).toBe('Claude')
    expect(approvedClientName(approved, 'b')).toBeNull()
    expect(approvedClientName(markDecided([view('a', 5 * min)], 'a'), 'a')).toBeNull()
    // A revisit records the view again; the approval survives it.
    const revisited = recordView(approved, view('a', 0), now)
    expect(approvedClientName(revisited, 'a')).toBe('Claude')

    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    writeConsentHistory(storage, revisited)
    expect(approvedClientName(readConsentHistory(storage), 'a')).toBe('Claude')
  })

  it('round-trips through storage and ignores anything it did not write', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    writeConsentHistory(storage, [view('a', 0)])
    expect(readConsentHistory(storage)).toEqual([view('a', 0)])

    store.set(CONSENT_HISTORY_KEY, '{not json')
    expect(readConsentHistory(storage)).toEqual([])
    store.set(CONSENT_HISTORY_KEY, JSON.stringify([{ code: 1 }, view('b', 0)]))
    expect(readConsentHistory(storage)).toEqual([view('b', 0)])
    expect(readConsentHistory(undefined)).toEqual([])

    const throwing = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('full') },
    }
    expect(readConsentHistory(throwing)).toEqual([])
    expect(() => writeConsentHistory(throwing, [])).not.toThrow()
  })
})

// The page is a client component and jsdom is not installed here, so these
// read the source, like the other consent-page guards.
describe('consent page wiring', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/oauth/consent/consent-screen.tsx'), 'utf8')

  it('shows the note only on the repeat condition, and records decisions', () => {
    expect(page).toContain('const showRepeatNote = showsRepeatNote(expiredRepeats)')
    expect(page).toContain('{showRepeatNote && (')
    expect(page).toContain('countExpiredRepeats(history, { code, clientId, uid }, now)')
    const decide = page.slice(page.indexOf('const handleAction = async'), page.indexOf('const response = await fetch'))
    expect(decide).toContain('markDecided(readConsentHistory(window.localStorage), requestId)')
  })

  it('a revisit of a request approved here shows the connection, not the expired screen', () => {
    const decide = page.slice(page.indexOf('const handleAction = async'), page.indexOf('const handleCopyPrompt'))
    expect(decide).toContain('markApproved(readConsentHistory(window.localStorage), requestId, clientName)')
    const load = page.slice(page.indexOf('fetchConsentRequest(agentServiceUrl'), page.indexOf('const requestInfo ='))
    expect(load).toContain('setAlreadyApproved(approvedAs)')
    expect(page).toContain('if (alreadyApproved === null && (codeExpired ||')
    expect(page).toContain('if (authorized || alreadyApproved !== null) {')
  })

  it('keeps Allow and Deny, and adds a Not now that decides nothing', () => {
    expect(page).toContain("onClick={() => handleAction('deny')}")
    expect(page).toContain("onClick={() => handleAction('approve')}")
    const notNow = page.slice(page.indexOf('const handleNotNow = '), page.indexOf('setCloseRefused(true)'))
    expect(notNow).toContain('window.close()')
    expect(notNow).not.toContain('handleAction')
    expect(notNow).not.toContain('/oauth/callback')
  })

  it('has the note and Not now in every locale', () => {
    for (const locale of ['en', 'es']) {
      const m = JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8')).oauthConsent
      for (const v of [m.notNow, m.notNowClosed, m.repeatNote?.title, m.repeatNote?.body]) {
        expect(typeof v).toBe('string')
        expect(v.length).toBeGreaterThan(0)
      }
    }
  })
})
