/**
 * The publish-failure metric counts posts, not attempts.
 *
 * Every failed attempt logs `publish_completed` / `outcome: failed`, and a post
 * Cloud Tasks retried five times logged five of them: enough on its own for
 * the per-platform alert ("more than 3 in an hour"). The metric's filter skips
 * lines with `retryable: true`, the attempts that will be made again, so only
 * the final failure of a post counts. That holds only while every failure line
 * says whether it is retryable.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { itInfra, readInfra } from '../utils/infra'

const ROUTE = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

/** The argument text of each call to `name`, up to its closing `)` at depth 0. */
function calls(name: string): string[] {
  const out: string[] = []
  let at = ROUTE.indexOf(`${name}(`)
  while (at !== -1) {
    let depth = 0
    let end = at + name.length
    for (; end < ROUTE.length; end++) {
      if (ROUTE[end] === '(') depth++
      else if (ROUTE[end] === ')' && --depth === 0) break
    }
    out.push(ROUTE.slice(at, end + 1))
    at = ROUTE.indexOf(`${name}(`, end)
  }
  // The first match is the function's own declaration.
  return out.slice(1)
}

describe('publish failure lines', () => {
  it.each(['capturePublishFailure', 'captureUnattributableFailure'])('%s is always told whether the attempt is retryable', (name) => {
    const found = calls(name)
    expect(found.length).toBeGreaterThan(0)
    for (const call of found) expect(call).toMatch(/retryable:/)
  })

  it('marks an unexpected failure final on the last attempt, so it still counts once', () => {
    const call = calls('captureUnattributableFailure').find((c) => c.includes("'unexpected'"))
    expect(call).toContain('retryable: taskRetryCount(request) < MAX_TASK_ATTEMPTS - 1')
  })

  it('marks a platform failure retryable only when the task will try again', () => {
    expect(ROUTE).toContain('retryable: !giveUp')
  })

  itInfra('the metric skips attempts that will be retried, and keeps its grouping and threshold', () => {
    const metrics = readInfra('app/logging_metrics.tf')
    const block = metrics.slice(metrics.indexOf('resource "google_logging_metric" "publish_failure_count"'))
    const filter = /filter\s*=\s*(.+)/.exec(block)?.[1] ?? ''
    expect(filter).toContain('jsonPayload.outcome=\\"failed\\"')
    expect(filter).toContain('NOT jsonPayload.retryable=true')

    const runtime = readInfra('app/monitoring_runtime.tf')
    const policy = runtime.slice(runtime.indexOf('google_logging_metric.publish_failure_count.name') - 600)
    expect(policy).toMatch(/threshold_value\s*=\s*3\b/)
    expect(policy).toContain('group_by_fields      = ["metric.label.platform"]')
  })
})
