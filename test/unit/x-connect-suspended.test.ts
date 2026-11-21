/**
 * An X connect with an account X has suspended (#3200).
 *
 * On 2026-11-21 X answered `GET /2/users/me` with 403 `user-suspended` and the
 * callback reported the generic `profile_fetch_failed`, so the person was told
 * to try again and did, six times. It now has its own code and toast.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { isXUserSuspendedError } from '@/lib/platforms/x/suspended'

const X_SUSPENDED = JSON.stringify({
  title: 'Forbidden',
  type: 'https://api.twitter.com/2/problems/user-suspended',
  status: 403,
  detail: 'The user used for authentication is suspended',
})

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('isXUserSuspendedError', () => {
  it("recognises X's suspended-user answer", () => {
    expect(isXUserSuspendedError(403, X_SUSPENDED)).toBe(true)
  })

  it('leaves every other users/me failure to the generic path', () => {
    expect(isXUserSuspendedError(401, X_SUSPENDED)).toBe(false)
    expect(
      isXUserSuspendedError(403, JSON.stringify({ type: 'about:blank', title: 'Forbidden', status: 403 })),
    ).toBe(false)
    expect(isXUserSuspendedError(403, '<html>Forbidden</html>')).toBe(false)
    expect(isXUserSuspendedError(500, '')).toBe(false)
  })
})

describe('the callback and Connections', () => {
  it('sends x_account_suspended only for that answer, profile_fetch_failed otherwise', () => {
    const route = read('src/app/api/socials/x/callback/route.ts')
    expect(route).toContain(
      "isXUserSuspendedError(meResp.status, t) ? 'x_account_suspended' : 'profile_fetch_failed'",
    )
  })

  it('answers it with its own toast, not the generic retry', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    const branch = tab.slice(tab.indexOf("case 'x_account_suspended':"))
    expect(branch.slice(0, 200)).toContain("tErrorToasts('xAccountSuspended')")
    expect(branch.slice(0, 200)).not.toContain('profileFetchFailed')
  })

  it.each(['en', 'es'])('ships the copy in %s', (locale) => {
    const errors = JSON.parse(read(`src/messages/${locale}.json`)).socials.toasts.errors
    expect(errors.xAccountSuspended).toEqual(expect.any(String))
  })
})
