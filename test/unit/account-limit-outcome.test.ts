import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { classifyAccountLimitError } from '@/lib/socials/account-limit-outcome'
import { AccountPaymentRequiredError, SocialAccountLimitReachedError } from '@/lib/quota-helpers'

/**
 * A purchase must never be reported as a broken limit check.
 *
 * THE BUG THIS LOCKS DOWN, observed in dev on 2026-08-27: selecting five
 * LinkedIn accounts against a 2-account allowance answered
 * "Could not verify your account limit. Please try again." and filed an
 * `$exception` at `socials.linkedin_select.account_limit_check`.
 *
 * The catch block read:
 *
 *   if (error instanceof AccountPaymentRequiredError) {
 *     pendingPayment = true;      // assigns, does not return
 *   } else if (...) { return refusal }
 *   await reportServerError(...); // the purchase arrives here too
 *   return limitCheckFailed;
 *
 * The purchase branch set a flag and then fell into the generic failure below
 * it. Identical in all three pickers, so LinkedIn, Facebook and YouTube were
 * broken at once — the picker's entire paid path was unreachable.
 *
 * Every previous test passed: the routes DID import the error, DID name it in
 * the catch, and DID set the flag. Only the control flow was wrong, which is
 * why this file tests behaviour and not the presence of identifiers.
 */
describe('classifyAccountLimitError', () => {
  it('calls an over-allowance connection on usage billing a purchase', () => {
    const error = new AccountPaymentRequiredError(2, 2, 3)
    expect(classifyAccountLimitError(error)).toEqual({ kind: 'payment_required' })
  })

  it('calls an over-allowance connection on a legacy plan a refusal', () => {
    const error = new SocialAccountLimitReachedError(2, 2, 'No room for 3 more.')
    expect(classifyAccountLimitError(error)).toEqual({
      kind: 'refused',
      message: 'No room for 3 more.',
    })
  })

  it('calls anything else unknown, so the caller fails closed and reports', () => {
    expect(classifyAccountLimitError(new Error('firestore unavailable'))).toEqual({
      kind: 'unknown',
    })
    expect(classifyAccountLimitError(undefined)).toEqual({ kind: 'unknown' })
  })

  it('never reports a purchase as unknown', () => {
    // The single assertion that would have caught the incident.
    const outcome = classifyAccountLimitError(new AccountPaymentRequiredError(2, 2, 5))
    expect(outcome.kind).not.toBe('unknown')
    expect(outcome.kind).not.toBe('refused')
  })
})

describe('select routes route every outcome through the classifier', () => {
  const DIR = 'src/app/api/socials'
  const SELECTS = readdirSync(join(process.cwd(), DIR), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ platform: e.name, path: join(process.cwd(), DIR, e.name, 'select/route.ts') }))
    .filter(({ path }) => {
      try {
        return readFileSync(path, 'utf8').includes('checkSocialAccountLimit')
      } catch {
        return false
      }
    })
    .map(({ platform, path }) => [platform, readFileSync(path, 'utf8')] as const)

  it('finds all three pickers', () => {
    expect(SELECTS.map(([p]) => p).sort()).toEqual(['facebook', 'linkedin', 'youtube'])
  })

  it.each(SELECTS.map(([p, s]) => [p, s]))('%s uses the classifier', (_platform, source) => {
    expect(source).toContain('classifyAccountLimitError(error)')
    // The hand-rolled chain is what fell through; it must not come back.
    expect(source).not.toContain('error instanceof AccountPaymentRequiredError')
  })

  it.each(SELECTS.map(([p, s]) => [p, s]))(
    '%s sets the purchase flag only after every other branch has returned',
    (_platform, source) => {
      const code = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
      const flagAt = code.indexOf('pendingPayment = true')
      const reportAt = code.indexOf('account_limit_check')
      const refusalAt = code.indexOf("code: 'social_account_limit_reached'")

      expect(flagAt).toBeGreaterThan(-1)
      // Both failure paths are ABOVE the flag and return, so the purchase can
      // no longer reach them by falling off the end of its own branch.
      expect(reportAt).toBeGreaterThan(-1)
      expect(reportAt).toBeLessThan(flagAt)
      expect(refusalAt).toBeLessThan(flagAt)
    }
  )

  it.each(SELECTS.map(([p, s]) => [p, s]))(
    '%s reports only the unknown case',
    (_platform, source) => {
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      const guardAt = code.indexOf("outcome.kind === 'unknown'")
      const reportAt = code.indexOf('account_limit_check')
      expect(guardAt).toBeGreaterThan(-1)
      expect(guardAt).toBeLessThan(reportAt)
    }
  )
})
