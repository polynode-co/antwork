/**
 * The audience of the monthly "what's new" email: one cohort, everyone we can
 * email, built from `config/posthog/newsletter-audience.sql`.
 *
 * The script is plain ESM so it can run with bare `node`; it is exercised in a
 * child process rather than imported, so this test does not depend on Jest's
 * ESM support.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = path.join(__dirname, '..', '..')
const SCRIPT = path.join(ROOT, 'scripts/newsletter-audience.mjs')
const SQL = fs.readFileSync(path.join(ROOT, 'config/posthog/newsletter-audience.sql'), 'utf8')

function runScript(expression: string): string {
  return execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import * as m from ${JSON.stringify(SCRIPT)}; console.log(JSON.stringify(${expression}))`],
    { encoding: 'utf8' },
  ).trim()
}

describe('newsletter audience', () => {
  it('selects the distinct_id a static cohort is filled from', () => {
    expect(SQL).toMatch(/SELECT local_id AS distinct_id/)
  })

  it('leaves out disabled accounts and our own addresses', () => {
    expect(SQL).toMatch(/disabled IS NULL OR disabled = false/)
    expect(SQL).toContain(`NOT LIKE '%@polynode.co'`)
    expect(SQL).toContain(`NOT LIKE '%@antwork.io'`)
  })

  it('keeps personal addresses out of the SQL file and appends them from ACCESS_LISTS', () => {
    expect(SQL.replace(/^--.*$/gm, '')).not.toMatch(/NOT IN \(/)
    const encoded = Buffer.from(
      JSON.stringify({ internalEmails: [' Tester-1@Example.com ', "o'brien@example.com", 'tester-2@example.com'] }),
    ).toString('base64')
    const emails: string[] = JSON.parse(runScript(`m.internalEmailsFrom(${JSON.stringify(encoded)})`))
    // A quote cannot reach the SQL: such an address is dropped, not escaped.
    expect(emails).toEqual(['tester-1@example.com', 'tester-2@example.com'])
    const sql: string = JSON.parse(runScript(`m.withExclusions(${JSON.stringify(SQL)}, ${JSON.stringify(emails)})`))
    expect(sql.startsWith(SQL.trimEnd())).toBe(true)
    expect(sql).toMatch(/AND lower\(email\) NOT IN \('tester-1@example\.com', 'tester-2@example\.com'\)$/)
    expect(JSON.parse(runScript(`m.internalEmailsFrom('not base64 json')`))).toEqual([])
  })

  it('never selects a token column from the warehouse', () => {
    expect(SQL).not.toMatch(/\b(access_token|refresh_token|main_access_token)\b/)
  })

  it('wraps the same SQL into a size query and names one cohort per month', () => {
    const query: string = JSON.parse(runScript(`m.sizeQuery(${JSON.stringify(SQL)})`))
    expect(query).toContain('count(DISTINCT a.distinct_id)')
    expect(query).toContain('raw_person_distinct_ids')
    expect(JSON.parse(runScript(`m.cohortName('2026-10')`))).toBe('Changelog 2026-10 · everyone')
  })
})
