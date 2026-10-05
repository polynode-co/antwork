/**
 * The segments the cohort script builds must be the segments the email renders.
 *
 * Three files name them: SEGMENTS in `src/lib/changelog-shared.ts` (what the
 * renderer writes an email for), SEGMENTS in `scripts/newsletter-cohorts.mjs`
 * (what it builds a cohort for), and the multiIf in
 * `config/posthog/newsletter-segments.sql` (who lands where). A segment that
 * exists in one and not another is an email nobody receives, or a cohort with
 * no email to send it.
 *
 * The script is plain ESM so it can run with bare `node`; it is exercised in a
 * child process rather than imported, so this test does not depend on Jest's
 * ESM support.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { SEGMENTS } from '@/lib/changelog-shared'

const ROOT = path.join(__dirname, '..', '..')
const SCRIPT = path.join(ROOT, 'scripts/newsletter-cohorts.mjs')
const SQL = fs.readFileSync(path.join(ROOT, 'config/posthog/newsletter-segments.sql'), 'utf8')

function runScript(expression: string): string {
  return execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import * as m from ${JSON.stringify(SCRIPT)}; console.log(JSON.stringify(${expression}))`],
    { encoding: 'utf8' },
  ).trim()
}

describe('newsletter cohorts', () => {
  it('builds a cohort for exactly the segments the email renders', () => {
    expect(JSON.parse(runScript('m.SEGMENTS'))).toEqual([...SEGMENTS])
  })

  it('assigns every segment in the SQL', () => {
    for (const segment of SEGMENTS) expect(SQL).toContain(`'${segment}'`)
    // Computed so it can be left out: both prompt emails tell the reader to open their AI.
    expect(SQL).toContain(`'opted_out'`)
  })

  it('never selects a token column from the warehouse', () => {
    // firestore_social_accounts carries access_token / refresh_token.
    expect(SQL).not.toMatch(/\b(access_token|refresh_token|main_access_token)\b/)
  })

  it('substitutes one segment into the member query', () => {
    const query: string = JSON.parse(runScript(`m.segmentQuery(${JSON.stringify(SQL)}, 'not_shipped')`))
    expect(query).toContain(`WHERE segment = 'not_shipped'`)
    expect(query).not.toContain('{segment}')
    expect(() => runScript(`m.segmentQuery(${JSON.stringify(SQL)}, 'everyone')`)).toThrow()
  })

  it('turns the same SQL into a per-segment size query', () => {
    const query: string = JSON.parse(runScript(`m.sizesQuery(${JSON.stringify(SQL)})`))
    expect(query).toContain('GROUP BY segment')
    expect(query).not.toContain('{segment}')
  })
})
