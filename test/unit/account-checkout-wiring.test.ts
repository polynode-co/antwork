import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

/**
 * Every path that can refuse for the allowance must also be able to charge.
 *
 * A route that catches the plan refusal but not the purchase fails closed — no
 * account, no checkout, and a usage-billed user simply cannot connect. That is
 * safe, but it is also broken, and it would be invisible: the failure is a
 * redirect to an error page, not a 500, so nothing reaches error tracking.
 *
 * Both are recognised by their brand (`isAccountPaymentRequired` /
 * `isSocialAccountLimitReached`), never by `instanceof` — see
 * `account-limit-outcome.test.ts` for the defect that forced that.
 */

const DIR = 'src/app/api/socials'
const HELPER = readFileSync(
  join(process.cwd(), 'src/lib/socials/provision-over-allowance.ts'),
  'utf8'
)
const TAB = readFileSync(
  join(process.cwd(), 'src/components/workspace/socials-tab.tsx'),
  'utf8'
)
const ACCOUNTS_ROUTE = readFileSync(
  join(process.cwd(), 'src/app/api/workspace/[workspaceId]/social-accounts/route.ts'),
  'utf8'
)

const CALLBACKS = readdirSync(join(process.cwd(), DIR), { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => ({ platform: e.name, path: join(process.cwd(), DIR, e.name, 'callback/route.ts') }))
  .filter(({ path }) => {
    try {
      return readFileSync(path, 'utf8').includes('checkSocialAccountLimit')
    } catch {
      return false
    }
  })
  .map(({ platform, path }) => [platform, readFileSync(path, 'utf8')] as const)

describe('account checkout wiring', () => {
  it('finds the callbacks that enforce the allowance', () => {
    expect(CALLBACKS.length).toBeGreaterThanOrEqual(5)
  })

  it.each(CALLBACKS.map(([p, s]) => [p, s]))(
    '%s can charge, not only refuse',
    (_platform, source) => {
      // Two shapes are legitimate. Seven callbacks hold one account payload and
      // hand it straight to `provisionPaidAccount`. Facebook receives a BATCH of
      // pages whose fields are only built later in its save loop, so it flags
      // the purchase, parks every page with its real identity, and resolves them
      // together through `resolveSelectionBilling` — the same path the pickers
      // use. What must never happen is a callback that can only refuse.
      // Matched by the GUARD, not the class. Recognising the purchase by
      // `instanceof` is the defect `isAccountPaymentRequired` exists to fix —
      // the thrower and the catcher land in different server chunks — so a
      // callback naming the class here would be wired the broken way.
      const classifies =
        source.includes('isAccountPaymentRequired') ||
        source.includes('classifyAccountLimitError')
      const provisions =
        source.includes('provisionPaidAccount') || source.includes('resolveSelectionBilling')
      // youtube/callback connects only a channel that fits; past the allowance
      // it hands the channel to its picker, whose select route charges (#3330).
      if (/connections\?select=youtube&sessionId=/.test(source)) {
        expect(readFileSync(join(process.cwd(), DIR, 'youtube/select/route.ts'), 'utf8')).toContain(
          'resolveSelectionBilling({'
        )
        return
      }
      expect(classifies).toBe(true)
      expect(provisions).toBe(true)
    }
  )

  it('carries the payload on the error rather than in module state', () => {
    // Threads' check runs inside a helper and propagates to the route's outer
    // handler, which cannot see the account being built. A module-scoped stash
    // would be shared across concurrent requests on the same instance — one
    // user's connection billed onto another's checkout.
    expect(HELPER).toContain('class AccountCheckoutNeeded')
    const threads = readFileSync(
      join(process.cwd(), 'src/app/api/socials/threads/callback/route.ts'),
      'utf8'
    )
    expect(threads).toContain('new AccountCheckoutNeeded')
    expect(threads).not.toMatch(/^let pending/m)
  })

  it('hands a parked account to the paywall dialog, not straight to Stripe', () => {
    // Going from a platform's sign-in straight to a card form loses people. The page asks
    // first; `resume-checkout` opens
    // Checkout only when the user chooses to pay, and the nightly sweep
    // drains a parked row nobody resolves.
    const fn = HELPER.slice(HELPER.indexOf('export async function provisionPaidAccount'))
    const body = fn.slice(0, fn.indexOf('\nexport async function gateReconnect'))
    expect(body).not.toContain('createAccountCheckoutSession(')
    expect(body).toContain('paywall: ref.id')
    expect(TAB).toContain("searchParams.get('paywall')")
    expect(TAB).toContain('<PaywallDialog')
  })

  it('shows a pending account instead of hiding it', () => {
    // Pending accounts are isActive:false, so the main query cannot see them.
    // Without a second query the user connects something, pays nothing, and the
    // page shows no trace of it. The tab reads through the server now, which
    // asks for them alongside the active ones.
    expect(ACCOUNTS_ROUTE).toContain("where('billingState', '==', 'pending_payment')")
    expect(TAB).toContain('setPendingAccounts(pending)')
    expect(TAB).toContain('pendingAccounts.length > 0')
    expect(TAB).toContain('resume-checkout')
  })

  it.each(['linkedin', 'facebook', 'youtube'])(
    '%s picker parks the account it charges for, on either write branch',
    (platform) => {
      // The prd leak: `pendingPayment` was spread only onto `.add()`, so a
      // selection that landed on an EXISTING document took the ordinary
      // update — `isActive: true`, no `billingState` — and went live while the
      // checkout for it was still open. `account-picker-parks-reconnects`
      // pins the behaviour on LinkedIn; this pins the shape on all three,
      // because only one of them has a behavioural test.
      const source = readFileSync(
        join(process.cwd(), DIR, platform, 'select/route.ts'),
        'utf8'
      )
      // One decision, used by both branches, rather than a flag that only one
      // of them reads.
      expect(source).toMatch(/let parking = pendingPayment && !/)
      // The update branch marks a free reconnect billable; the create branch
      // already carries `newAccountBillingFields()` before this spread.
      expect(source).toContain('parking ? parkedAccountBillingFields() : reconnectedAccountBillingFields()')
      expect(source).toContain('parking ? parkedAccountBillingFields() : {}')
      // The old literal is what made the two branches diverge in the first
      // place; the helper is the only thing that should name the state.
      expect(source).not.toContain("billingState: 'pending_payment' as const")
      // A pre-existing document must never be deleted on a checkout failure:
      // posts and metrics reference it by id.
      expect(source).toContain('createdAccountIds.map((id) =>')
    }
  )

  it('ships the pending copy in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(
        readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8')
      )
      const copy = messages.socials.pendingPayment
      for (const key of ['label', 'price', 'rowBody', 'cta', 'resuming', 'resumeError']) {
        expect(typeof copy[key]).toBe('string')
      }
    }
  })
})
