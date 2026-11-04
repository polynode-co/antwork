import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { classifyAccountLimitError } from '@/lib/socials/account-limit-outcome'
import {
  AccountPaymentRequiredError,
  SocialAccountLimitReachedError,
  accountLimitErrorCode,
  isAccountPaymentRequired,
  isSocialAccountLimitReached,
} from '@/lib/quota-helpers'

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

  it('finds all five pickers', () => {
    expect(SELECTS.map(([p]) => p).sort()).toEqual(['facebook', 'google_business', 'linkedin', 'slack', 'youtube'])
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

/**
 * The brand must survive module duplication.
 *
 * THE BUG THIS LOCKS DOWN: a Threads connection that was simply out of free
 * accounts fell past the refusal branch in `socials/threads/callback`,
 * redirected with the generic `connection_failed` instead of the upgrade
 * code, and filed a `socials.callback:threads:callback` exception into the
 * repair loop.
 *
 * The branch read `error instanceof SocialAccountLimitReachedError` and the
 * source looked correct. It cannot work: the module that throws and the module
 * that catches land in different server chunks, each carrying its own copy of
 * `quota-helpers`, so the class the thrower constructs is not the class the
 * catcher compares against. `isPreflightRejection` was written for this exact
 * defect on 2026-08-31 and documents the chunk ids; the same fix was never
 * applied to these two.
 *
 * A second class object standing in for the second chunk's copy is the only
 * way to test it — an in-process `new` shares one class and passes either way,
 * which is why every previous test passed while prd was broken.
 */
describe('the account-limit guards survive a duplicated module', () => {
  /** A second chunk's copy of the class: same shape, different identity. */
  class ForeignLimitReached extends Error {
    readonly isSocialAccountLimitReached = true as const
    readonly code = 'social_account_limit_reached'
    constructor(message: string) {
      super(message)
      this.name = 'SocialAccountLimitReachedError'
    }
  }

  class ForeignPaymentRequired extends Error {
    readonly isAccountPaymentRequired = true as const
    constructor(message: string) {
      super(message)
      this.name = 'AccountPaymentRequiredError'
    }
  }

  it('classifies a refusal thrown by another chunk as a refusal', () => {
    const error = new ForeignLimitReached('Your free plan allows 2 social accounts.')
    // The assertion that would have caught the incident: before the brand this
    // returned `unknown`, which is what filed the exception.
    expect(classifyAccountLimitError(error)).toEqual({
      kind: 'refused',
      message: 'Your free plan allows 2 social accounts.',
    })
  })

  it('classifies a purchase thrown by another chunk as a purchase', () => {
    expect(classifyAccountLimitError(new ForeignPaymentRequired('needs a card'))).toEqual({
      kind: 'payment_required',
    })
  })

  it('confirms instanceof is what fails, so the brand is load-bearing', () => {
    const error = new ForeignLimitReached('out of accounts')
    expect(error instanceof SocialAccountLimitReachedError).toBe(false)
    expect(isSocialAccountLimitReached(error)).toBe(true)
  })

  it('still calls an unbranded error unknown, so the guard has not widened', () => {
    expect(classifyAccountLimitError(new Error('firestore unavailable'))).toEqual({
      kind: 'unknown',
    })
    // A plain object carrying the brand is not an Error and must not pass.
    expect(isSocialAccountLimitReached({ isSocialAccountLimitReached: true })).toBe(false)
    expect(isAccountPaymentRequired({ isAccountPaymentRequired: true })).toBe(false)
  })

  it('reads the upgrade code off a refusal from another chunk', () => {
    // The callbacks redirect with this. An unrecognised error silently
    // degrades it to the same literal, so assert the recognised path too.
    expect(accountLimitErrorCode(new ForeignLimitReached('x'))).toBe(
      'social_account_limit_reached'
    )
  })
})

/**
 * No call site may go back to `instanceof` on either class.
 *
 * The guards only help where they are used, and the fix above touched ten
 * files. A source assertion is the cheap half of this file's job — the
 * behavioural tests above are the other half.
 */
describe('no call site compares these classes with instanceof', () => {
  const ROOTS = ['src/app/api/socials', 'src/lib/socials', 'src/lib/quota-helpers.ts']

  const files: string[] = []
  const walk = (path: string) => {
    // A root may be a single file; `readdirSync` throws ENOTDIR on one.
    if (!statSync(join(process.cwd(), path)).isDirectory()) {
      files.push(path)
      return
    }
    for (const entry of readdirSync(join(process.cwd(), path), { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(path, entry.name))
      else if (entry.name.endsWith('.ts')) files.push(join(path, entry.name))
    }
  }
  ROOTS.forEach(walk)

  it('finds the files it is meant to guard', () => {
    expect(files.length).toBeGreaterThan(10)
  })

  it.each(files)('%s', (path) => {
    const code = readFileSync(join(process.cwd(), path), 'utf8')
      // Comments quote the historical buggy shape on purpose.
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    expect(code).not.toMatch(/instanceof\s+SocialAccountLimitReachedError/)
    expect(code).not.toMatch(/instanceof\s+AccountPaymentRequiredError/)
  })
})
