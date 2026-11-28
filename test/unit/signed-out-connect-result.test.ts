import { withReturnUrl } from '@/lib/auth-redirect'
import { signedOutConnectResult, signInFinishes } from '@/lib/socials/signed-out-connect-result'

const ORIGIN = 'https://antwork.io'

// The detour a signed-out browser takes after a connect: the callback lands on
// Connections, the guard sends it to /login with that page in `returnUrl`, and
// the login page reads it back decoded once, as `useSearchParams().get` does.
function fromLanding(landing: string) {
  const loginHref = withReturnUrl('/login', landing)
  return signedOutConnectResult(new URL(loginHref, ORIGIN).searchParams.get('returnUrl'), ORIGIN)
}

describe('signedOutConnectResult (#3574)', () => {
  it('reads a successful connect, in either locale', () => {
    expect(fromLanding('/workspace/abc123/connections?success=youtube_connected')).toEqual({
      kind: 'connected',
      platform: 'youtube',
      already: false,
    })
    expect(fromLanding('/es/workspace/abc123/connections?success=google_business_connected')).toEqual({
      kind: 'connected',
      platform: 'google_business',
      already: false,
    })
  })

  it('says when the same account came back', () => {
    expect(fromLanding('/workspace/abc123/connections?success=linkedin_connected&already=1')).toMatchObject({
      kind: 'connected',
      already: true,
    })
  })

  it('names the plan limit refusal, and that signing in is the way on', () => {
    const result = fromLanding('/workspace/abc123/connections?error=plan_account_limit&platform=youtube')
    expect(result).toEqual({ kind: 'refused', platform: 'youtube', reason: 'account_limit' })
    expect(signInFinishes(result!)).toBe(true)
  })

  it('sends a platform-side refusal back to the chat, not to sign-in', () => {
    const result = fromLanding('/workspace/abc123/connections?error=connect_cancelled&platform=facebook')
    expect(result).toEqual({ kind: 'refused', platform: 'facebook', reason: 'cancelled' })
    expect(signInFinishes(result!)).toBe(false)
  })

  it('folds an unknown code into a generic failure', () => {
    expect(fromLanding('/workspace/abc123/connections?error=something_new')).toEqual({
      kind: 'refused',
      platform: null,
      reason: 'failed',
    })
  })

  it('reads a picker still to finish, which needs a sign-in', () => {
    const result = fromLanding('/workspace/abc123/connections?select=linkedin&sessionId=s_1')
    expect(result).toEqual({ kind: 'select', platform: 'linkedin' })
    expect(signInFinishes(result!)).toBe(true)
  })

  it('ignores a picker without its session', () => {
    expect(fromLanding('/workspace/abc123/connections?select=linkedin')).toBeNull()
  })

  it('ignores any other return and anything off our origin', () => {
    expect(fromLanding('/home?to=posts')).toBeNull()
    expect(fromLanding('/workspace/abc123/connections')).toBeNull()
    expect(fromLanding('/workspace/abc123/posts?success=youtube_connected')).toBeNull()
    expect(
      signedOutConnectResult('https://evil.example/workspace/abc123/connections?success=x_connected', ORIGIN)
    ).toBeNull()
    expect(signedOutConnectResult(null, ORIGIN)).toBeNull()
  })

  it('never carries a platform it cannot vouch for', () => {
    expect(fromLanding('/workspace/abc123/connections?error=connect_cancelled&platform=<b>hi</b>')).toMatchObject({
      platform: null,
    })
  })
})
