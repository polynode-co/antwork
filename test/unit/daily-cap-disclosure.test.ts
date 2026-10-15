/**
 * The public copy states the daily cap the server enforces.
 *
 * Until 2026-10-15 the pricing page said "Unlimited posts" and its FAQ answered
 * "Is there a limit on posts?" with "No", while `DAILY_POST_CAPS` refused the
 * 16th X post of the day. The FAQ quotes figures, so it is held to the constant.
 */

import fs from 'node:fs'
import path from 'node:path'
import { DAILY_POST_CAPS } from '@/lib/posts/daily-cap-limits'

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8')

describe.each(['en', 'es'])('%s pricing copy', (locale) => {
  const pricing = JSON.parse(read(`src/messages/${locale}.json`)).aiNative.pricingPage

  it('quotes the free X and Threads caps the server enforces', () => {
    const answer: string = pricing.faq.q6.a
    expect(answer).toContain(String(DAILY_POST_CAPS.free.x))
    expect(answer).toContain(String(DAILY_POST_CAPS.free.threads))
  })

  it('no longer promises unlimited posts', () => {
    const text = JSON.stringify(pricing).toLowerCase()
    expect(text).not.toMatch(/unlimited posts|publicaciones ilimitadas/)
  })
})

it('builds the limits table from the cap constant, not typed numbers', () => {
  const page = read('src/app/[locale]/(public)/docs/limits/page.tsx')
  // The import-free module: daily-cap.ts loads firebase-admin, which a public
  // static page must not pull in.
  expect(page).toContain("from '@/lib/posts/daily-cap-limits'")
  expect(page).toContain('DAILY_POST_CAPS.free[platform]')
})
