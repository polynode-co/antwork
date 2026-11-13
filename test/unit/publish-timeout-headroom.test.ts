import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { itInfra, readInfra } from '../utils/infra'

/**
 * Two deadlines govern a publish, and their ORDER is the safety property.
 *
 * Cloud Run gives up on the request; Cloud Tasks gives up waiting for it. If
 * Cloud Tasks goes first it retries a request that is still running — and a
 * retried video upload is a second video on the channel, not a recovered one,
 * because YouTube's resumable session is opened per attempt and there is no
 * idempotency key protecting it.
 *
 * So Cloud Run must always lose the race. Raising its timeout without raising
 * the dispatch deadline is the specific mistake this guards.
 */

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

const cloudRunSeconds = () => {
  const run = readInfra('app/run.tf')
  // The service block's own timeout, not the agent's.
  const match = run.match(/^\s*timeout\s*=\s*"(\d+)s"/m)
  expect(match).not.toBeNull()
  return parseInt(match![1], 10)
}

const dispatchSeconds = () => {
  const svc = read('src/services/cloud-tasks-service.ts')
  const match = svc.match(/PUBLISH_DISPATCH_DEADLINE_SECONDS = (\d+)/)
  expect(match).not.toBeNull()
  return parseInt(match![1], 10)
}

describe('publish deadlines', () => {
  itInfra('lets Cloud Run give up before Cloud Tasks does', () => {
    expect(dispatchSeconds()).toBeGreaterThan(cloudRunSeconds())
  })

  it('actually sets the deadline on the task, rather than relying on the default', () => {
    // The Cloud Tasks default for an HTTP target is 600s. With Cloud Run at
    // 900s that default is BELOW it, which is the bug.
    const svc = read('src/services/cloud-tasks-service.ts')
    expect(svc).toContain('dispatchDeadline: { seconds: PUBLISH_DISPATCH_DEADLINE_SECONDS }')
    expect(dispatchSeconds()).toBeGreaterThan(600)
  })

  it('stays inside what Cloud Tasks accepts', () => {
    // Cloud Tasks caps an HTTP dispatch deadline at 30 minutes; a larger value
    // is rejected at createTask, which would break every scheduled post.
    expect(dispatchSeconds()).toBeLessThanOrEqual(1800)
  })

  itInfra('stays inside what Cloud Run accepts', () => {
    expect(cloudRunSeconds()).toBeLessThanOrEqual(3600)
  })

  itInfra('leaves enough room to finish the largest upload we accept', () => {
    // 1 GB in 8 MiB chunks is ~128 sequential round trips. Even at a
    // pessimistic 2s each that is ~256s, and the old 300s ceiling left no
    // margin for the metadata reads either side of it.
    expect(cloudRunSeconds()).toBeGreaterThanOrEqual(600)
  })
})
