import fs from 'node:fs'
import path from 'node:path'

/**
 * The billing gate on publish, and the stale status `publish_post` waited on.
 *
 * On 2026-10-08 a comped owner (accountAllowance: null) could not publish to
 * their own Instagram: the account still carried `billingState: abandoned`
 * from before the comp, the gate checked the state and never the allowance,
 * and the refusal said "missing or needs to be reconnected" about an account
 * that read as healthy everywhere. The retry then reported that same stale
 * failure while the publish was actually going out.
 *
 * Both routes are inline over many dependencies, so these pin their source.
 */

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8')
const PUBLISH = read('src/app/api/posts/publish/[platform]/route.ts')
const QUEUE = read('src/app/api/internal/workspace/[workspaceId]/publish-post/route.ts')

describe('publish billing gate', () => {
  it('lets a comped owner through a stale unpaid state', () => {
    expect(PUBLISH).toMatch(
      /let unpaid = account\?\.billingState === 'pending_payment' \|\| account\?\.billingState === 'abandoned'/
    )
    expect(PUBLISH).toMatch(/normalizeAccountAllowance\(ownerSnap\.data\(\)\?\.accountAllowance\) === null\) unpaid = false/)
  })

  it('names an unpaid account as unpaid, not as needing a reconnect', () => {
    const branch = PUBLISH.slice(PUBLISH.indexOf('if (account && unpaid) {'))
    expect(branch.slice(0, 900)).toMatch(/Payment for this \$\{platform\} account was never completed/)
    expect(branch.slice(0, 1400)).toMatch(/'account_unpaid'/)
    expect(branch.slice(0, 900)).not.toMatch(/reconnect/i)
  })

  it('no longer folds billing into the reconnect check', () => {
    const usable = PUBLISH.slice(PUBLISH.indexOf('const accountUsable ='), PUBLISH.indexOf('if (!accountUsable)'))
    expect(usable).not.toMatch(/billingState/)
  })
})

describe('publish-post clears the previous attempt before queuing', () => {
  it('deletes the stale platform status and error before minting the task', () => {
    const clear = QUEUE.indexOf('[`platformStatus.${platform}`]: FieldValue.delete()')
    const mint = QUEUE.indexOf('CloudTasksService.schedulePost(')
    expect(clear).toBeGreaterThan(-1)
    expect(clear).toBeLessThan(mint)
    expect(QUEUE).toMatch(/errorMessage: FieldValue\.delete\(\)/)
  })
})
