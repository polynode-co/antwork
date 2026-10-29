/**
 * An Instagram connect with a Personal account.
 *
 * Meta answers `/me` with code 10, "the instagram account type is not business
 * or creator". The callback used to throw it as a server error, and the user
 * saw a generic "connection failed". It is the user's to
 * fix in the Instagram app, so it is now a named product outcome with a toast
 * that links the guide.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { isInstagramPersonalAccountError } from '@/lib/socials/instagram-errors'

const META_PERSONAL =
  '{"error":{"message":"Access is denied because the instagram account type is not business or creator. The instagram account was switched to a personal account. Please change back to business or creator to access.","type":"IGApiException","code":10,"fbtrace_id":"fbtrace_example"}}'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('isInstagramPersonalAccountError', () => {
  it("recognises Meta's Personal-account answer", () => {
    expect(isInstagramPersonalAccountError(META_PERSONAL)).toBe(true)
  })

  it('leaves every other failure to the generic path', () => {
    expect(isInstagramPersonalAccountError('{"error":{"message":"Invalid OAuth access token.","code":190}}')).toBe(false)
    expect(isInstagramPersonalAccountError('<html>Bad gateway</html>')).toBe(false)
    expect(isInstagramPersonalAccountError('')).toBe(false)
  })
})

describe('the callback and Connections', () => {
  it('redirects with the named reason before the generic throw', () => {
    const route = read('src/app/api/socials/instagram/callback/route.ts')
    const check = route.indexOf('isInstagramPersonalAccountError(errorData)')
    expect(check).toBeGreaterThan(-1)
    expect(route.indexOf("reason: 'instagram_personal_account'", check)).toBeGreaterThan(check)
    expect(check).toBeLessThan(route.indexOf("'Failed to access Instagram account. Please ensure:\\n'"))
  })

  it('answers it with the guide link, not a retry', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    const branch = tab.slice(tab.indexOf("case 'instagram_personal_account':"))
    expect(branch).toContain("tErrorToasts('instagramPersonalAccount')")
    expect(branch.slice(0, 400)).toContain('/docs/instagram-professional')
  })

  it.each(['en', 'es'])('ships the copy in %s', (locale) => {
    const errors = JSON.parse(read(`src/messages/${locale}.json`)).socials.toasts.errors
    expect(errors.instagramPersonalAccount).toEqual(expect.any(String))
    expect(errors.instagramPersonalAccountGuide).toEqual(expect.any(String))
  })
})
