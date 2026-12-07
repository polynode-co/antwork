import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * The listener must be bound to the account the app talks to.
 *
 * THE FAILURE THIS PREVENTS HAS NO ERROR STATE. On 2026-08-27 the app was on
 * the `dev.antwork.io` sandbox account (from `.env`) while the Stripe CLI was
 * on the `antwork.io` test-mode account (from `stripe login`). `stripe listen` printed "Ready!" and a signing secret and
 * then received nothing for hours, because it was subscribed to an account
 * nothing was writing to.
 *
 * A listener on the wrong account is indistinguishable from a correct one that
 * is merely idle, so the binding has to be explicit and the resolved account
 * has to be printed.
 */
const SOURCE = readFileSync(join(process.cwd(), 'scripts/stripe-listener.js'), 'utf8')

describe('stripe listener account binding', () => {
  // Named without the literal flag. GitGuardian's generic CLI-option detector
  // reads that flag followed by a word in prose as a hardcoded secret value and
  // fails the PR on it.
  it('passes the app key explicitly rather than trusting stripe login', () => {
    // Sliced forward from the spawn: an earlier `stdio:` in the version check
    // makes an index-to-index slice run backwards and match nothing.
    const start = SOURCE.indexOf("spawn('stripe'")
    expect(start).toBeGreaterThan(-1)
    const args = SOURCE.slice(start, start + 500)
    expect(args).toContain("'--api-key'")
    expect(args).toContain('app.key')
  })

  it('reads the key with the same precedence as the app', () => {
    // .env.local before .env, so the listener binds to whatever the running
    // Next.js process authenticates with.
    const fn = SOURCE.slice(SOURCE.indexOf('function loadAppStripeKey'))
    expect(fn.slice(0, 400)).toContain("['.env.local', '.env']")
  })

  it('does not start with no key instead of falling back to the CLI account', () => {
    // Starting anyway is the whole bug: it looks like it worked. With no key
    // it steps aside (exit 0, so a stack without Stripe runs), before any
    // `stripe` process exists.
    const guardAt = SOURCE.indexOf('const app = loadAppStripeKey()')
    const guard = SOURCE.slice(guardAt, guardAt + 400)
    expect(guard).toMatch(/if \(!app\) \{[\s\S]*?process\.exit\(0\)/)
    expect(guardAt).toBeLessThan(SOURCE.indexOf("spawn('stripe'"))
  })

  it('prints the account it resolved to', () => {
    expect(SOURCE).toContain('describeAccount')
    const main = SOURCE.slice(SOURCE.indexOf('const account = await describeAccount'))
    expect(main.slice(0, 400)).toMatch(/account\.id/)
  })

  it('warns when the signing secret in env is stale', () => {
    // The second silent failure: events arrive and every one fails signature
    // verification, which surfaces only as a 400 among the CLI's output.
    const fn = SOURCE.slice(SOURCE.indexOf('function displaySecretInfo'))
    expect(fn).toContain('configured === secret')
    expect(fn.slice(0, 1600)).toMatch(/signature/i)
  })
})
