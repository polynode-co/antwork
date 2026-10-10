import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

/**
 * Every path that can put an account back into the billable set must charge for
 * it.
 *
 * `reconnect-is-a-purchase` pins the decision itself. This pins that the
 * decision is actually ASKED, on every branch that writes to an existing
 * document — which is the shape of the original bug: the rule existed, the
 * create branch obeyed it, and eleven reconnect branches walked past it.
 *
 * A new platform copies an existing callback. If the copy keeps the update
 * branch and drops the gate, that platform is free and nothing else notices.
 */

const DIR = 'src/app/api/socials'

function read(path: string) {
  return readFileSync(join(process.cwd(), path), 'utf8')
}

/** Callbacks that write a social account at all. */
const CALLBACKS = readdirSync(join(process.cwd(), DIR), { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => ({ platform: e.name, path: `${DIR}/${e.name}/callback/route.ts` }))
  .filter(({ path }) => {
    try {
      return read(path).includes("collection('social_accounts')")
    } catch {
      return false
    }
  })
  .map(({ platform, path }) => [platform, read(path)] as const)

const PICKERS = ['linkedin', 'facebook', 'youtube'].map(
  (p) => [p, read(`${DIR}/${p}/select/route.ts`)] as const
)

describe('reconnect gate coverage', () => {
  it('finds every callback that writes an account', () => {
    expect(CALLBACKS.length).toBe(8)
  })

  it.each(CALLBACKS.map(([p, s]) => [p, s]))(
    '%s asks whether the reconnect is a purchase',
    (_platform, source) => {
      // Three legitimate shapes, one rule:
      //  - `gateReconnect` returns a response the route returns (six callbacks);
      //  - `reconnectRequiresPayment` throws through an outer catch (threads,
      //    whose write happens in a helper that cannot return a response);
      //  - the batch form, which decides per page against the paid set
      //    (facebook, which receives every page at once).
      const gated =
        source.includes('gateReconnect(') ||
        source.includes('reconnectRequiresPayment(') ||
        source.includes('parkedAccountBillingFields()')
      expect(gated).toBe(true)
    }
  )

  it.each([...CALLBACKS, ...PICKERS].map(([p, s]) => [p, s]))(
    '%s marks a free reconnect billable',
    (_platform, source) => {
      // The gate decides the reconnect fits the allowance; the write has to
      // say so. Without this an `abandoned` account came back active and then
      // refused to publish, and a `released` one published from no slot.
      expect(source).toContain('reconnectedAccountBillingFields()')
    }
  )

  it('instagram never switches off the other Instagram accounts', () => {
    // Business Login returns one account per consent, so a sweep of "accounts
    // this login did not return" is every other Instagram account the user
    // owns, in every workspace. They kept their paid slot while dark.
    const instagram = read(`${DIR}/instagram/callback/route.ts`)
    expect(instagram).not.toMatch(/isActive:\s*false/)
  })

  it.each([...CALLBACKS, ...PICKERS].map(([p, s]) => [p, s]))(
    '%s decides membership with the shared predicate, never isActive',
    (_platform, source) => {
      // `isActive` is what the count and the gate disagreed about: a paid
      // account whose token died is inactive but still billable, and a released
      // one is inactive and not. Only `isBillableAccount` gets both right.
      if (!source.includes('checkSocialAccountLimit')) return
      expect(source).not.toContain("where('isActive', '==', true)")
    }
  )

  it('has one definition of what "already paid for" means', () => {
    // Defined in a module that imports nothing, so the browser can ask the
    // same question — the picker prices a selection with it. `account-billing`
    // re-exports it so server code keeps one import for the billing rules.
    const predicate = read('src/lib/socials/billable-account.ts')
    expect(predicate).toContain('export function isBillableAccount')
    // Asserts the IMPORT, not the mention — the doc comment names it.
    expect(predicate).not.toMatch(/^import /m)
    expect(read('src/lib/socials/account-billing.ts')).toContain(
      "export { isBillableAccount } from '@/lib/socials/billable-account'"
    )

    // Nobody else may re-derive it. A second implementation is a second answer,
    // and the gap between two answers is where the free account lived.
    const users = [
      'src/lib/quota-helpers.ts',
      'src/lib/socials/provision-over-allowance.ts',
      `${DIR}/facebook/callback/route.ts`,
      `${DIR}/linkedin/select/route.ts`,
      `${DIR}/facebook/select/route.ts`,
      `${DIR}/youtube/select/route.ts`,
    ]
    for (const path of users) {
      expect(read(path)).toContain('isBillableAccount')
    }
  })

  it('lands the checkout on the document that already exists', () => {
    // Not a second one. Posts, schedules, metrics and the workspace's
    // `selectedSocialAccounts` all reference the id.
    const helper = read('src/lib/socials/provision-over-allowance.ts')
    expect(helper).toContain('existingAccountId')
    const fn = helper.slice(helper.indexOf('export async function provisionPaidAccount'))
    expect(fn).toContain("input.existingAccountId\n      ? adminDb.collection('social_accounts').doc(input.existingAccountId)")
    // And a failed checkout must not delete a document it did not create.
    expect(fn).toContain('if (input.existingAccountId) {')
    expect(fn).toContain('await ref.update(abandonedAccountFields())')
  })
})
