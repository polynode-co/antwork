import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

/**
 * Nobody should meet the price for the first time on a card form.
 *
 * The first version of per-account billing worked but was uninformed: you
 * authorised with the platform, then got redirected to Stripe having never been
 * told a number. On the select pages it was worse — no account was parked, so
 * paying threw away the selection and you had to pick the same accounts again.
 *
 * Three properties fix that, and each is easy to regress:
 *   1. the connect strip states the next account's price, before OAuth
 *   2. the select page prices the selection where the quantity is chosen
 *   3. the selection is parked, so paying does not lose it
 */

const SELECT_DIR = 'src/app/api/socials'
const TAB = readFileSync(
  join(process.cwd(), 'src/components/workspace/socials-tab.tsx'),
  'utf8'
)
// The picker moved from a route to a modal on Connections. Same surface, same
// job: it is where the quantity is chosen, so it is where the price belongs.
const SELECT_PAGE = readFileSync(
  join(process.cwd(), 'src/components/connections/account-picker-modal.tsx'),
  'utf8'
)
const DIALOG = readFileSync(
  join(process.cwd(), 'src/components/connections/next-account-dialog.tsx'),
  'utf8'
)

const SELECT_ROUTES = readdirSync(join(process.cwd(), SELECT_DIR), { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => ({ platform: e.name, path: join(process.cwd(), SELECT_DIR, e.name, 'select/route.ts') }))
  .filter(({ path }) => {
    try {
      readFileSync(path)
      return true
    } catch {
      return false
    }
  })
  .map(({ platform, path }) => [platform, readFileSync(path, 'utf8')] as const)

describe('the price is stated before the card form', () => {
  it('a connect past the allowance stops at the price before the platform', () => {
    // The price used to be a line on each of the eight connect chips, then a
    // billing strip under the list. It is now said once, at the moment it is
    // true: a connect that would cost an account opens NextAccountDialog
    // before the redirect to the platform's sign-in.
    expect(TAB).toContain('if (nextAccountPrice !== null) {')
    expect(TAB).toContain('setNextAccountPlatform(platform)')
    expect(TAB).toContain('<NextAccountDialog')
  })

  it('states the price, from the per-user allowance, in the dialog', () => {
    expect(TAB).toContain('allowance={allowance ?? 0}')
    expect(DIALOG).toContain("t('bodyFirst', { free: allowance, price })")
    expect(DIALOG).toContain("t('titlePaying', { platform: brand.name, price })")
  })

  it('charges nothing while inside the allowance', () => {
    // The price must stop the third connect, not the first.
    expect(TAB).toContain('isPayingForAccounts(connectedCount + 1, allowance)')
  })

  it('stops disabling the buttons for usage-billed users', () => {
    // Under per-account pricing nothing is "limit reached" — the allowance is a
    // price boundary, and a disabled button would refuse a sale.
    // Nor for Free/Pro plans users: reaching the tier's limit opens the
    // upgrade dialog instead.
    // And not without the subscription at all: the legacy limit is only for
    // someone known to be on it (#2903).
    expect(TAB).toContain("subscription.billingModel !== 'usage' && subscription.billingModel !== 'plans'")
    expect(TAB).toMatch(/isLegacyBilled && !subscriptionLoading/)
  })

  it('prices the selection where the quantity is chosen', () => {
    expect(SELECT_PAGE).toContain('billedCount')
    expect(SELECT_PAGE).toContain('ACCOUNT_PRICE_USD')
    // The allowance is per user, so a second platform must not price itself as
    // if it were the first.
    expect(SELECT_PAGE).toContain('paidCount')
    // And it must count what the SERVER counts. `isActive` and the billable set
    // disagree about an account whose token has died, and the quote came in
    // under the invoice.
    expect(SELECT_PAGE).toContain('isBillableAccount(account)')
    expect(SELECT_PAGE).not.toContain("where('isActive', '==', true)")
  })

  it('says what the button will do', () => {
    expect(SELECT_PAGE).toContain("t('continueToPayment')")
  })
})

describe('paying does not cost the user their selection', () => {
  it('finds the select routes', () => {
    expect(SELECT_ROUTES.length).toBeGreaterThanOrEqual(3)
  })

  it.each(SELECT_ROUTES.map(([p, s]) => [p, s]))(
    '%s parks the accounts instead of refusing',
    (_platform, source) => {
      // Named by `parkedAccountBillingFields()` now, not by a literal in the
      // route — the literal only ever reached one of the two write branches.
      expect(source).toContain('parkedAccountBillingFields()')
      expect(source).toContain('pendingAccountIds.push')
      // The payable branch must NOT return early — that was the version that
      // sent the user to Stripe with nothing written.
      expect(source).toContain('pendingPayment = true')
    }
  )

  it.each(SELECT_ROUTES.map(([p, s]) => [p, s]))(
    '%s hands the parked ids to checkout',
    (_platform, source) => {
      expect(source).toContain('pendingAccountIds,')
    }
  )

  it.each(SELECT_ROUTES.map(([p, s]) => [p, s]))(
    '%s releases the accounts if checkout cannot be created',
    (_platform, source) => {
      // Otherwise they sit pending forever, unusable and unbilled, with nothing
      // coming back for them.
      expect(source).toContain('.delete()')
    }
  )
})
