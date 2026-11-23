import { readFileSync } from 'fs'
import { join } from 'path'
import { normalizeAuthMethod, signupAiClientFromUrl, signupSurfaceFromUrl } from '@/lib/auth-method'

/**
 * `sign_up` is the denominator of every funnel in the project, so it has two
 * failure modes and both have happened:
 *
 *  - Undercount. On 2026-08-18 a real prd signup produced zero PostHog events.
 *    The Firestore writes and the welcome-email fetch all landed in the same
 *    browser tick as the capture, so only delivery to eu.posthog.com was lost.
 *    Fixed by emitting the event server-side from a first-party API route.
 *  - Overcount. That route is called fire-and-forget from a client guard that
 *    stays true for a whole session, so it can be hit twice.
 *
 * These tests pin the two invariants that keep either from coming back.
 */

const CLIENT = readFileSync(join(process.cwd(), 'src/lib/analytics.ts'), 'utf8')
const ROUTE = readFileSync(
  join(process.cwd(), 'src/app/api/user/send-welcome-email/route.ts'),
  'utf8'
)
const HELPER = readFileSync(join(process.cwd(), 'src/lib/signup-event.ts'), 'utf8')
const CLIENT_AUTH = readFileSync(
  join(process.cwd(), 'src/components/auth/auth-context.tsx'),
  'utf8'
)
const PY_EVENTS = readFileSync(
  join(process.cwd(), 'agent-service/app/analytics/events.py'),
  'utf8'
)
const PY_USERS = readFileSync(
  join(process.cwd(), 'agent-service/app/firestore/users.py'),
  'utf8'
)

describe('normalizeAuthMethod', () => {
  it('maps Firebase provider ids onto the sign-in funnel vocabulary', () => {
    // `sign_in_attempted` / `_completed` / `_failed` all fire 'google' or
    // 'email'. `sign_up` used to pass Firebase's raw value through, so the
    // funnel could not be broken down by method at all.
    expect(normalizeAuthMethod('google.com')).toBe('google')
    expect(normalizeAuthMethod('github.com')).toBe('github')
  })

  it('reports the magic link as email', () => {
    // Firebase attaches the `password` provider to an email-link sign-in.
    // Email/password itself was removed in the passwordless pivot, so this
    // value now means magic link and nothing else.
    expect(normalizeAuthMethod('password')).toBe('email')
    expect(normalizeAuthMethod('emailLink')).toBe('email')
  })

  it('never returns an empty method', () => {
    // An unlabelled row in a method breakdown is indistinguishable from a bug.
    expect(normalizeAuthMethod(undefined)).toBe('unknown')
    expect(normalizeAuthMethod(null)).toBe('unknown')
    expect(normalizeAuthMethod('')).toBe('unknown')
  })

  it('passes an unrecognized provider through rather than hiding it', () => {
    expect(normalizeAuthMethod('apple.com')).toBe('apple.com')
  })
})

describe('sign_up is emitted exactly once, from the server', () => {
  it('does not send a second copy from the browser', () => {
    // A browser `trackEvent(EVENTS.SIGN_UP)` would count every signup twice.
    expect(CLIENT).not.toContain('EVENTS.SIGN_UP')
    expect(CLIENT_AUTH).not.toContain('EVENTS.SIGN_UP')
  })

  it('claims the durable latch before capturing', () => {
    // Ordering matters. Capturing first and latching afterwards would double
    // count on any retry that beat the write.
    const latchAt = HELPER.indexOf('signupEventCapturedAt: FieldValue.serverTimestamp()')
    const captureAt = HELPER.indexOf('await captureServer(')
    expect(latchAt).toBeGreaterThan(-1)
    expect(captureAt).toBeGreaterThan(-1)
    expect(latchAt).toBeLessThan(captureAt)
  })

  it('claims the latch transactionally and bails when already set', () => {
    expect(HELPER).toContain('runTransaction')
    expect(HELPER).toContain('data?.signupEventCapturedAt')
  })

  it('stamps the sign-up trial right after sign_up, not only at provisioning (#3202)', () => {
    // A sign-up that never creates a workspace never reached the provisioning
    // stamp, so it had no `trial_started` and the trial funnel missed it.
    const signUpAt = HELPER.indexOf('EVENTS.SIGN_UP')
    const stampAt = HELPER.indexOf('await stampSignupTrial(userId)')
    expect(signUpAt).toBeGreaterThan(-1)
    expect(stampAt).toBeGreaterThan(signUpAt)
  })

  it('awaits the capture before returning', () => {
    // Cloud Run pulls CPU once the response is written, so an un-awaited send
    // is routinely lost — the same reason captureServer documents its await.
    expect(ROUTE).toContain('await captureSignUpOnce(')
  })

  it('captures before the admin notice', () => {
    // This route is the only web emitter of `sign_up`, and its caller fires it
    // once per genuinely new profile and never retries. The notice never
    // throws now, but the claim still comes first: it is what decides whether
    // a notice is due at all.
    const captureAt = ROUTE.indexOf('await captureSignUpOnce(')
    const firstSendAt = ROUTE.indexOf('await sendAdminNotice(')
    expect(captureAt).toBeGreaterThan(-1)
    expect(firstSendAt).toBeGreaterThan(-1)
    expect(captureAt).toBeLessThan(firstSendAt)
  })

  it('records which surface the account came from, and can say mcp', () => {
    // Web and MCP-first are otherwise indistinguishable downstream, because an
    // MCP-first user has no browser session to attribute.
    //
    // This used to assert the route hardcoded `surface: 'web'`, which is what
    // it did — and the consequence was that no account could carry 'mcp',
    // while `welcome.ts` branched on it three times. So the invariant
    // worth pinning is that BOTH values are reachable and that the client's
    // value is clamped, not that either one is written literally.
    expect(ROUTE).toContain("surface === 'mcp' ? 'mcp' : 'web'")
    expect(HELPER).toContain('signup_surface')
  })

  it('reads the AI client off the consent URL, directly or through the sign-in link', () => {
    expect(signupAiClientFromUrl('https://antwork.io/es/oauth/consent?request_id=r1&client_name=Claude')).toBe('Claude')
    const consent = 'https://antwork.io/oauth/consent?request_id=r1&client_name=ChatGPT'
    const finish = `https://antwork.io/auth/finish?returnUrl=${encodeURIComponent(consent)}`
    expect(signupAiClientFromUrl(finish)).toBe('ChatGPT')
    const verify = `https://antwork.io/verify-email?continueUrl=${encodeURIComponent(finish)}`
    expect(signupAiClientFromUrl(verify)).toBe('ChatGPT')
    expect(signupAiClientFromUrl('https://antwork.io/oauth/consent?request_id=r1')).toBeNull()
    expect(signupAiClientFromUrl('https://antwork.io/pricing?client_name=Claude')).toBeNull()
    expect(signupAiClientFromUrl('not a url')).toBeNull()
    expect(signupAiClientFromUrl(`https://antwork.io/oauth/consent?client_name=${'x'.repeat(200)}`)).toHaveLength(60)
  })

  it('decides the surface from the URL the signup happened on', () => {
    expect(signupSurfaceFromUrl('https://antwork.io/')).toBe('web')
    expect(signupSurfaceFromUrl('https://antwork.io/pricing')).toBe('web')
    expect(signupSurfaceFromUrl('https://antwork.io/oauth/consent?code=abc')).toBe('mcp')
    // Locale prefix, which the consent page always has in Spanish.
    expect(signupSurfaceFromUrl('https://antwork.io/es/oauth/consent?code=abc')).toBe('mcp')
    // The magic-link case, and the reason this reads the whole URL rather than
    // the path: sign-in completes on /auth/finish and only then returns to
    // consent, so at profile-creation time the path says nothing.
    expect(
      signupSurfaceFromUrl(
        'https://antwork.io/auth/finish?returnUrl=https%3A%2F%2Fantwork.io%2Foauth%2Fconsent%3Fcode%3Dabc'
      )
    ).toBe('mcp')
    // A lone '%' is not a valid escape; decodeURIComponent throws on it.
    expect(signupSurfaceFromUrl('https://antwork.io/oauth/consent?x=100%')).toBe('mcp')
    expect(signupSurfaceFromUrl(null)).toBe('web')
  })

  it('is wired into the client that reports the signup', () => {
    expect(CLIENT_AUTH).toContain('signupSurfaceFromUrl(window.location.href)')
    expect(CLIENT_AUTH).toContain('surface: signupSurface')
  })

  it('retries an unrecorded signup on a later load in the first session', () => {
    // An /automate signup could lose its welcome email, admin notification
    // and sign_up: /workspace/new hard-reloads into /connections
    // before the first request was sent, and after the reload the profile has
    // an email, so the create path that sends it never ran again.
    const load = CLIENT_AUTH.slice(CLIENT_AUTH.indexOf('const loadProfileFor ='))
    const retry = load.slice(0, load.indexOf('return profile;'))
    expect(retry).toMatch(
      /isNewlyCreatedAuthUser\(firebaseUser\.metadata\) && !profile\.signupEventCapturedAt/
    )
    expect(retry).toContain('requestSignupRecord(firebaseUser)')
    // Both paths share one request, so they cannot drift apart.
    expect(CLIENT_AUTH.match(/fetch\('\/api\/user\/send-welcome-email'/g)).toHaveLength(1)
  })

  it('attaches an email to the person', () => {
    // The blocked-browser signup was unfindable in PostHog precisely because
    // no person record carried its email.
    const set = HELPER.slice(HELPER.indexOf('set: {'))
    expect(set.slice(0, set.indexOf('}'))).toContain('email')
  })

  it('links the anonymous visitor before capturing', () => {
    // Persons-on-events snapshots person properties at ingestion. A `sign_up`
    // that beats the browser's `$identify` snapshots no `$initial_*`, so
    // signups-by-source insights read "none". A web signup that lost that race did.
    const linkAt = HELPER.indexOf('await linkAnonymousVisitor(')
    const captureAt = HELPER.indexOf('await captureServer(')
    expect(linkAt).toBeGreaterThan(-1)
    expect(linkAt).toBeLessThan(captureAt)
    expect(ROUTE).toContain('anonDistinctId,')
    expect(CLIENT_AUTH).toContain('anonDistinctId: readAnonymousDistinctId()')
  })

  it('leaves PostHog its own first touch, and sets only acquisition_* on the person', () => {
    // PostHog owns `$initial_*`: the SDK stamps them on the anonymous visitor
    // and `identify` merges them onto the user at signup, so a server-side
    // setOnce of the same names would race that merge. The event carries its
    // own copy (`signupSource`) and the consent screen's AI client (#2728).
    // The account's recorded channel goes on the person under our own names,
    // `acquisition_*` (#3289), which nothing else writes.
    expect(HELPER).toContain('...signupSource(options.source)')
    expect(HELPER).toContain('ai_client: aiClient')
    expect(HELPER).toContain('...acquisitionProps.event')
    const setOnce = HELPER.slice(HELPER.indexOf('setOnce: {'), HELPER.indexOf('setOnce: {') + 200)
    expect(setOnce).toContain('...acquisitionProps.setOnce')
    expect(setOnce).not.toMatch(/\$initial|utm_|referring_domain|ai_client/)
    expect(HELPER).not.toContain('data?.attribution')
    expect(ROUTE).toContain('aiClient,')
    expect(CLIENT_AUTH).toContain('aiClient: signupAiClientFromUrl(window.location.href)')
  })

  it('names the AI from the first-touch landing when the signup page does not', () => {
    // A visitor who first saw the consent screen, left it, and signed up on
    // the home page used to land as surface=web with no AI (2026-11-11 prd).
    // The first-touch landing URL still holds the consent query.
    expect(HELPER).toContain('signupAiClientFromUrl(options.source?.landingUrl)')
    const landing =
      'https://antwork.io/oauth/consent?code=abc&client_id=x&client_name=ChatGPT&scope=mcp&state=s'
    expect(signupAiClientFromUrl(landing)).toBe('ChatGPT')
    expect(signupAiClientFromUrl('https://antwork.io/automate/chatgpt')).toBeNull()
  })
})

/**
 * The second emitter. `sign_up` is the only event with a producer on both sides
 * of the product, because an account can come into existence in either — and a
 * browser-only `sign_up` undercounted by exactly the MCP-first population.
 */
describe('the agent-service half claims the same latch', () => {
  it('emits the same event name', () => {
    // A name that drifts between the two halves splits the funnel silently
    // rather than failing.
    expect(PY_EVENTS).toContain('SIGN_UP = "sign_up"')
  })

  it('guards on the same Firestore field', () => {
    expect(PY_USERS).toContain('signupEventCapturedAt')
    expect(HELPER).toContain('signupEventCapturedAt')
  })

  it('mirrors the method vocabulary exactly', () => {
    // Same three mappings as normalizeAuthMethod, or a method breakdown shows
    // 'google' and 'google.com' as two different things.
    expect(PY_USERS).toContain('"google.com": "google"')
    expect(PY_USERS).toContain('"password": "email"')
    expect(PY_USERS).toContain('"github.com": "github"')
  })
})
