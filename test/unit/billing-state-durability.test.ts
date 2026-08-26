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

/**
 * Derived from what actually deactivates, not from a hand-kept list: any module
 * that sets `isActive: false` is by definition one that must not touch billing.
 * A new publisher added later is therefore covered without editing this file.
 */
const AUTOMATIC_DEACTIVATORS = walk('src/lib', (p) => /\.ts$/.test(p)).filter((p) =>
  readFileSync(join(process.cwd(), p), 'utf8').includes('isActive: false')
)

describe('billingState durability', () => {
  it('finds the modules that deactivate accounts automatically', () => {
    // If this collapses to nothing the rest of the suite passes vacuously.
    expect(AUTOMATIC_DEACTIVATORS.length).toBeGreaterThanOrEqual(8)
  })

  it.each(AUTOMATIC_DEACTIVATORS)('%s never writes billingState', (path) => {
    const source = readFileSync(join(process.cwd(), path), 'utf8')
    expect(source).not.toContain('billingState')
  })

  it('is declared optional, because documents predate it', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/database.ts'), 'utf8')
    expect(types).toMatch(/billingState\?:\s*'billable'\s*\|\s*'released'/)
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

  it('nothing reads billingState yet', () => {
    // This PR is deliberately inert: schema and index only, so the index is
    // live before the reader lands. Delete this case in the PR that flips the
    // count over.
    const readers = walk('src', (p) => /\.tsx?$/.test(p)).filter((p) => {
      if (p === 'src/types/database.ts') return false
      return readFileSync(join(process.cwd(), p), 'utf8').includes('billingState')
    })
    expect(readers).toEqual([])
  })
})
