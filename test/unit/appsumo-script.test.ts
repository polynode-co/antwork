/**
 * The AppSumo admin script (`scripts/appsumo.mjs`, #2878): it reads codes out
 * of whatever file AppSumo gives, and never writes a codes file inside the
 * repository, so codes are never committed. Plain ESM run with bare `node`,
 * so it is exercised in a child process rather than imported.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'

const ROOT = path.join(__dirname, '..', '..')
const SCRIPT = path.join(ROOT, 'scripts/appsumo.mjs')

function run(expression: string): unknown {
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import * as m from ${JSON.stringify(SCRIPT)}; console.log(JSON.stringify(${expression}))`],
    { encoding: 'utf8' },
  ).trim()
  return JSON.parse(out)
}

describe('scripts/appsumo.mjs', () => {
  it('finds every code in an AppSumo export, once, however it is written', () => {
    const csv = [
      'code,deleted_at,reason',
      'AW-7K3M-Q9ZD-4HXP-2B8N,2027-01-22,refund',
      '"aw-7k3m-q9zd-4hxp-2b8n",2027-01-22,refund',
      'AW1234567890ABCDEF,2027-01-23,refund',
      'not a code,2027-01-23,',
    ].join('\n')
    expect(run(`m.extractCodes(${JSON.stringify(csv)})`)).toEqual(['AW-7K3M-Q9ZD-4HXP-2B8N', 'AW-1234-5678-90AB-CDEF'])
  })

  it('knows a path inside the repository from one outside it', () => {
    expect(run(`m.insideRepo(${JSON.stringify(path.join(ROOT, 'codes.csv'))})`)).toBe(true)
    expect(run(`m.insideRepo(${JSON.stringify(path.join(ROOT, 'scripts', 'x', 'codes.csv'))})`)).toBe(true)
    expect(run(`m.insideRepo(${JSON.stringify(path.join(os.tmpdir(), 'codes.csv'))})`)).toBe(false)
  })

  it('refuses to write codes inside the repository, before asking the app for any', () => {
    const result = spawnSync(process.execPath, [SCRIPT, 'codes', '--count', '5', '--out', path.join(ROOT, 'appsumo-codes-test.csv')], {
      encoding: 'utf8',
      env: { ...process.env, ADMIN_API_TOKEN: 'x', ANTWORK_URL: 'http://127.0.0.1:9' },
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/never be committed/)
    expect(fs.existsSync(path.join(ROOT, 'appsumo-codes-test.csv'))).toBe(false)
  })

  it('makes a safe batch label', () => {
    expect(run(`m.batchLabel('Jan launch/2027')`)).toBe('Jan-launch-2027')
    expect(run(`m.batchLabel(undefined, new Date('2027-01-05T00:00:00Z'))`)).toBe('batch-2027-01-05')
  })
})
