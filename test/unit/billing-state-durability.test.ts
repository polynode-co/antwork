import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

/** Every file under `dir` matching `test`, relative to cwd. */
function walk(dir: string, test: (path: string) => boolean): string[] {
  const abs = join(process.cwd(), dir)
  let entries: string[]
  try {
    entries = readdirSync(abs)
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const rel = `${dir}/${entry}`
    return statSync(join(process.cwd(), rel)).isDirectory()
      ? walk(rel, test)
      : test(rel)
        ? [rel]
        : []
  })
}

/**
 * `billingState` only works if it stays boring.
 *
 * The whole reason it exists is that `isActive` does not mean what a biller
 * needs it to mean. `isActive` is set false by a user disconnect AND, at ~18
 * other sites, automatically when a token dies — every `platforms/*` publisher
 * and token module, plus `token-refresh-service` and
 * `connection-health-service`. Billing on it would stop the charge the moment a
 * token lapsed and restart it on reconnect, and the user would see charges
 * moving for reasons they never caused.
 *
 * So the invariant is: nothing that reacts to a *platform* condition may write
 * `billingState`. Only deliberate user action — connect, disconnect, delete.
 *
 * This test is the guard. Without it the field decays back into `isActive`
 * within a few well-meaning commits.
 */

describe('billingState durability', () => {
  it('is declared optional, because documents predate it', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/database.ts'), 'utf8')
    expect(types).toMatch(/billingState\?:/)
    for (const state of ['pending_payment', 'billable', 'released', 'abandoned']) {
      expect(types).toContain(`'${state}'`)
    }
    expect(types).toMatch(/firstConnectedAt\?:\s*Date/)
  })

  it('has an index, because a query without one throws FAILED_PRECONDITION', () => {
    // Ordering hazard: if code queries billingState before this index has
    // built, every OAuth callback fails and connections break on all platforms.
    // Shipping the index ahead of any reader is the point of this PR.
    const indexes = JSON.parse(
      readFileSync(join(process.cwd(), 'firestore.indexes.json'), 'utf8')
    )
    const match = indexes.indexes.find(
      (i: { collectionGroup: string; fields: Array<{ fieldPath: string }> }) =>
        i.collectionGroup === 'social_accounts' &&
        i.fields.map((f) => f.fieldPath).join(',') === 'ownerId,billingState'
    )
    expect(match).toBeDefined()
  })

  it('is referenced only where it is meant to be', () => {
    // A field that spreads is a field that stops meaning one thing. Everything
    // else must go through `account-billing.ts`, the only module allowed to
    // name the states.
    const SANCTIONED = [
      'src/types/database.ts',
      'src/lib/socials/account-billing.ts',
      // The predicate, in a module that imports nothing so the browser can ask
      // it too. `account-billing` re-exports it.
      'src/lib/socials/billable-account.ts',
      'src/app/api/socials/[accountId]/disconnect/route.ts',
      'src/lib/quota-helpers.ts',
      'src/lib/webhook-processing.ts',
      'src/lib/socials/provision-over-allowance.ts',
      // The three pickers used to name `pending_payment` themselves, and that
      // is exactly how they diverged: the literal was spread onto the `add()`
      // branch and forgotten on the `update()` branch, so a selection that
      // landed on an existing document went live unpaid. They call
      // `parkedAccountBillingFields()` now and name nothing.
      'src/app/api/socials/[accountId]/resume-checkout/route.ts',
      // The browser's read of a workspace's accounts asks for the parked ones
      // alongside the active ones, and its client types the field it returns.
      'src/app/api/workspace/[workspaceId]/social-accounts/route.ts',
      'src/lib/socials/workspace-accounts-client.ts',
      'src/app/api/posts/publish/[platform]/route.ts',
      // Queries `pending_payment` to sweep checkouts whose expiry webhook never
      // arrived. It does NOT name the target state — that goes through
      // `abandonedAccountFields()`, same as the webhook.
      'src/app/api/cron/billing-reconcile/route.ts',
      // Queries `pending_payment` to re-tag parked accounts onto the newest
      // checkout before expiring the older ones. Changes the session id only,
      // never the state.
      'src/lib/billing/account-subscription.ts',
      // The agent's dispatch check, ported: reads `pending_payment` to refuse a
      // send with the checkout link instead of a reconnect, and reports the
      // state it read. Names no state to write.
      'src/lib/posts/account-guard.ts',
      // MCP list_social_accounts' read: queries `paused` to list the accounts
      // above the plan limit with the picker link (#2629). Names no state to write.
      'src/lib/workspaces/agent-workspace-reads.ts',
      // Rewrites the account document without its YouTube data and carries the
      // state over as it was. Names no state to write.
      'src/lib/youtube-data/delete-channel-data.ts',
    ]
    const referencing = walk('src', (p) => /\.tsx?$/.test(p)).filter((p) =>
      readFileSync(join(process.cwd(), p), 'utf8').includes('billingState')
    )
    expect(referencing.sort()).toEqual(SANCTIONED.sort())
  })
})
