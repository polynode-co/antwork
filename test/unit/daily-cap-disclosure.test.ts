/**
 * The public copy states the daily cap the server enforces.
 *
 * Until 2026-10-15 the pricing page said "Unlimited posts" and its FAQ answered
 * "Is there a limit on posts?" with "No", while `DAILY_POST_CAPS` refused the
 * 16th X post of the day. The FAQ quotes figures, so it is held to the constant.
 * Pro's and Business's posts are unlimited per month, but never per day,
 * so the phrase is only allowed beside the daily limits.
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

  it('promises unlimited posts only of the paid plans, and never without their daily limits', () => {
    // "Unlimited posts" is true of a paid plan's month, not of its day: every
    // plan has the per-account daily caps. So the phrase may appear only where
    // Pro and Business are described, and those places name the daily
    // limits too.
    const claims: string[] = []
    const walk = (node: unknown, at: string) => {
      if (typeof node === 'string') {
        if (/unlimited posts|publicaciones ilimitadas/i.test(node)) claims.push(at)
      } else if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) walk(v, at ? `${at}.${k}` : k)
      }
    }
    walk(pricing, '')
    expect(claims.sort()).toEqual([
      'faq.q2.a',
      'plans.builder.features.posts',
      'plans.business.features.posts',
      'plans.scale.features.posts',
    ])
    expect(pricing.faq.q2.a).toMatch(/daily|diarios/)
    expect(pricing.plans.builder.features.caps).toMatch(/daily|diari/)
    expect(pricing.plans.business.features.caps).toMatch(/daily|diari/)
    expect(pricing.plans.scale.features.caps).toMatch(/daily|diari/)
  })
})

it('builds the limits table from the cap constant, not typed numbers', () => {
  const page = read('src/app/[locale]/(public)/docs/limits/page.tsx')
  // The import-free module: daily-cap.ts loads firebase-admin, which a public
  // static page must not pull in.
  expect(page).toContain("from '@/lib/posts/daily-cap-limits'")
  expect(page).toContain('DAILY_POST_CAPS.free[platform]')
})

/**
 * Comparison pages, the solutions pages, the socials hub and the pricing card
 * quote the free figures in prose. Every quote is checked against the constant,
 * so lowering a cap fails here until the copy says the new number.
 */
describe('every quoted free daily figure matches DAILY_POST_CAPS', () => {
  const files = [
    ...fs.readdirSync(path.join(process.cwd(), 'content/compare/en')).map((f) => `content/compare/en/${f}`),
    ...fs.readdirSync(path.join(process.cwd(), 'content/compare/es')).map((f) => `content/compare/es/${f}`),
    'src/messages/en.json',
    'src/messages/es.json',
  ]
  const xQuote = /(\d+) (?:posts|publicaciones) (?:a day|al día)(?: per account| por cuenta)? (?:on|en) X\b/g
  const metaQuote = /(\d+) (?:on|en) Threads (?:and|e) Instagram/g

  it.each(files)('%s', (file) => {
    const text = read(file)
    for (const m of text.matchAll(xQuote)) expect(Number(m[1])).toBe(DAILY_POST_CAPS.free.x)
    for (const m of text.matchAll(metaQuote)) {
      expect(Number(m[1])).toBe(DAILY_POST_CAPS.free.threads)
      expect(Number(m[1])).toBe(DAILY_POST_CAPS.free.instagram)
    }
  })

  it('finds the quotes at all (the patterns still match the copy)', () => {
    const all = files.map(read).join('\n')
    expect([...all.matchAll(xQuote)].length).toBeGreaterThan(5)
  })
})
