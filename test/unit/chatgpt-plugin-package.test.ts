/**
 * The ChatGPT plugin package builds from `chatgpt-app-submission.json`, and
 * this keeps it uploadable: every limit the submission guide states, and every
 * antwork.io link pointing at a page that exists (a Terms of Service link to
 * /term, a 404, fails here before the package is uploaded).
 *
 * It also pins the scheduling test case inside the 30-day window. The test
 * cases run on prd, where a date further out is refused as `schedule_too_far`.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

describe('the ChatGPT plugin package', () => {
  it('passes the package checks', () => {
    const out = execFileSync('node', ['scripts/build-chatgpt-plugin.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' })
    expect(out).toContain('OK')
  })

  it('never asks the reviewer to schedule on a fixed calendar date', () => {
    const submission = JSON.parse(fs.readFileSync(path.join(ROOT, 'chatgpt-app-submission.json'), 'utf8'))
    const months = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i
    for (const t of submission.test_cases) {
      if (t.tools_triggered.includes('schedule_post')) expect(t.user_prompt).not.toMatch(months)
    }
  })
})
