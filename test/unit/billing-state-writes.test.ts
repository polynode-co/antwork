import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

/**
 * `billingState` changes for exactly two reasons, and this pins both.
 *
 *   connect    -> billable
 *   disconnect -> released
 *
 * Everything else must leave it alone. In particular a token dying sets
 * `isActive: false` from ~11 publisher and token modules, and must NOT release
 * the slot: the account is still the user's, posts still reference the doc, and
 * a reconnect must not read as a fresh provision.
 *
 * The counting query still reads `isActive`. Flipping it to `billingState`
 * before every document carries the field would UNDER-count — legacy documents
 * simply would not match — and under-counting fails open, handing out accounts.
 * The backfill has to be applied per environment first, so the flip is a
 * separate change.
 */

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

const CREATORS = walk('src/app/api/socials', (p) => p.endsWith('route.ts')).filter((p) =>
  /collection\('social_accounts'\)\s*\.?\s*\n?\s*\.add\(|accountsRef\.add\(|social_accounts'\)\.add\(/.test(
    readFileSync(join(process.cwd(), p), 'utf8')
  )
)

/** Modules that own billing transitions, so are not "automatic deactivators". */
const BILLING_OWNERS = [
  'src/lib/socials/account-billing.ts',
  // Sets isActive false when a checkout expires — a user decision (they walked
  // away), not a platform condition.
  'src/lib/webhook-processing.ts',
  // Parks an account in pending_payment with isActive false — a billing
  // transition, not a platform condition.
  'src/lib/socials/provision-over-allowance.ts',
]

const DEACTIVATORS = walk('src/lib', (p) => p.endsWith('.ts'))
  .filter((p) => !BILLING_OWNERS.includes(p))
  .filter((p) => readFileSync(join(process.cwd(), p), 'utf8').includes('isActive: false'))

describe('billingState writes', () => {
  it('finds the creation routes', () => {
    expect(CREATORS.length).toBeGreaterThanOrEqual(11)
  })

  it.each(CREATORS)('%s stamps the billing fields on create', (path) => {
    const source = readFileSync(join(process.cwd(), path), 'utf8')
    expect(source).toContain('newAccountBillingFields()')
    // Via the shared helper, never a literal — eleven copies of a literal is
    // how the account-limit rule ended up with four implementations.
    expect(source).not.toMatch(/billingState:\s*'billable'/)
  })

  it.each(DEACTIVATORS)('%s does not release the slot when a token dies', (path) => {
    expect(readFileSync(join(process.cwd(), path), 'utf8')).not.toContain('billingState')
  })

  it('releases the slot from a server route, not the browser', () => {
    const route = readFileSync(
      join(process.cwd(), 'src/app/api/socials/[accountId]/disconnect/route.ts'),
      'utf8'
    )
    expect(route).toContain('releasedAccountFields()')

    const tab = readFileSync(
      join(process.cwd(), 'src/components/workspace/socials-tab.tsx'),
      'utf8'
    )
    expect(tab).toContain('/disconnect')
    // The client must no longer write the document itself.
    expect(tab).not.toMatch(/updateDoc\(\s*accountRef/)
  })

  it('does not gate disconnect behind an active subscription', () => {
    // Releasing a paid slot must not require a live subscription; that is
    // exactly backwards, and would trap a lapsed user into being billed.
    const route = readFileSync(
      join(process.cwd(), 'src/app/api/socials/[accountId]/disconnect/route.ts'),
      'utf8'
    )
    // Assert the CALL, not the mention — the doc comment names both.
    expect(route).toMatch(/await verifyAuthOrRespond\(request, \{ checkRevoked: true \}\)/)
    expect(route).not.toMatch(/await verifyAuthAndSubscription\(/)
  })

  it('counts on billingState, with a legacy leg for unmigrated documents', () => {
    // Was "keeps the count on isActive until the backfill has run". The count
    // now unions both, so it is correct before AND after the backfill and the
    // deploy is no longer gated on it. Drop the isActive leg once every
    // environment is migrated.
    const helpers = readFileSync(join(process.cwd(), 'src/lib/quota-helpers.ts'), 'utf8')
    expect(helpers).toContain("where('billingState', '==', 'billable')")
    expect(helpers).toContain("where('isActive', '==', true)")
    // The two legs are `isBillableAccount` now, applied here rather than
    // re-derived. Every connect path asks that same predicate whether a
    // reconnect is free, so the count and the gate cannot drift apart — they
    // did, and a reconnected account came back for nothing.
    expect(helpers).toContain('isBillableAccount(doc.data())')
    const predicate = readFileSync(
      join(process.cwd(), 'src/lib/socials/billable-account.ts'),
      'utf8'
    )
    expect(predicate).toContain('export function isBillableAccount')
    expect(predicate).toContain('state === undefined')
  })

  // A disconnect can move the Stripe quantity, and only the web route syncs
  // it. The MCP tool that released the slot without syncing was cut
  // (2026-10-17); this keeps a slot release from creeping back in there.
  it('never releases the slot from MCP', () => {
    const server = readFileSync(
      join(process.cwd(), 'agent-service/app/mcp/server.py'),
      'utf8'
    )
    expect(server).not.toContain('"billingState": "released"')
    expect(server).not.toContain('def disconnect_social_account')
  })
})
