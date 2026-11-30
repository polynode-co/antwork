/**
 * Two dead ends in the connect flows.
 *
 * Facebook: a plain connect that came back with no Pages connects once it asks
 * for business access, but pressing the ordinary Connect button again got zero
 * Pages each time. The escalation now follows the user, so any entry point
 * applies it.
 *
 * Google sign-in: a blocked popup could end the sign-in there.
 * The fallback notice now says the popup was blocked and offers a second try.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

const stored: Record<string, unknown> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        set: async (data: Record<string, unknown>) => Object.assign(stored, data),
        get: async () => ({ get: (field: string) => stored[field] }),
      }),
    }),
  }),
}))

import { Timestamp } from 'firebase-admin/firestore'
import { rememberFacebookNoPages, recentlyFoundNoFacebookPages } from '@/lib/socials/facebook-no-pages'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('Facebook: a no-Pages connect escalates the next one', () => {
  beforeEach(() => {
    for (const k of Object.keys(stored)) delete stored[k]
  })

  it('remembers a no-Pages result for a day', async () => {
    expect(await recentlyFoundNoFacebookPages('uid-1')).toBe(false)
    await rememberFacebookNoPages('uid-1')
    expect(await recentlyFoundNoFacebookPages('uid-1')).toBe(true)
    expect(await recentlyFoundNoFacebookPages('uid-1', Date.now() + 25 * 60 * 60 * 1000)).toBe(false)
  })

  it('treats an old flag as gone', async () => {
    stored.facebookNoPagesAt = Timestamp.fromMillis(Date.now() - 2 * 24 * 60 * 60 * 1000)
    expect(await recentlyFoundNoFacebookPages('uid-1')).toBe(false)
  })

  it('is applied by the connect route, whatever button started it, and tagged', () => {
    const route = read('src/app/api/socials/facebook/connect/route.ts')
    expect(route).toContain('recentlyFoundNoFacebookPages(userId)')
    expect(route).toContain('const businessAccess = askedForBusiness || autoBusiness')
    expect(route).toContain('FACEBOOK_AUTO_BUSINESS')
  })

  it('is set by the callback only when the plain connect came back empty', () => {
    // Keyed on the user who started the connect, the same id the connect
    // route reads it back with. Set on the way into the business leg too, for
    // the user who abandons it.
    const callback = read('src/app/api/socials/facebook/callback/route.ts')
    expect(callback).toContain('if (!stateData.businessAccess && !unified) await rememberFacebookNoPages(stateData.userId)')
    expect(callback).toContain('await rememberFacebookNoPages(stateData.userId);')
  })
})

describe('Google sign-in: a blocked popup gets a second try', () => {
  const page = read('src/app/[locale]/(public)/login/page.tsx')

  // And for an attempt that never finished (#3356), not for the email fallback,
  // nor once Google keeps stalling on iPhone (#3409).
  it('keeps the failure reason and offers the retry only for a blocked popup or an unfinished attempt', () => {
    expect(page).toContain('setGoogleFailed(reason)')
    expect(page).toMatch(/\(googleFailed === 'auth\/popup-blocked' \|\| \(googleFailed === UNFINISHED && !googleStalled\)\) && \(\s*<button/)
    expect(page).toContain("tMagic('googleBlockedRetry')")
  })

  it.each(['en', 'es'])('ships the copy in %s', (locale) => {
    const magic = JSON.parse(read(`src/messages/${locale}.json`)).login.magicLink
    expect(magic.googleBlockedBody).toEqual(expect.any(String))
    expect(magic.googleBlockedRetry).toEqual(expect.any(String))
  })
})
