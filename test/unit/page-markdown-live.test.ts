import { PAID_PLANS, PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements'
import { money, usd } from '@/lib/billing/plan-copy-vars'
import { MARKDOWN_EXCLUDED_SECTIONS } from '@/lib/page-markdown/paths'
import { sitemapLocs } from '../utils/sitemap-locs'

/**
 * Every sitemap URL answers 200 Markdown at `<page>.md`, against a running
 * server (#3295). Needs one, so it runs only when PAGE_MARKDOWN_BASE_URL names
 * it:
 *
 *   npm run dev   # or next start, on :3000
 *   PAGE_MARKDOWN_BASE_URL=http://localhost:3000 npx jest test/unit/page-markdown-live.test.ts
 *
 * The rest of the twin's behaviour is unit-tested in `page-markdown.test.ts`.
 */

const BASE = process.env.PAGE_MARKDOWN_BASE_URL
const live = BASE ? describe : describe.skip

async function get(path: string, init?: RequestInit): Promise<{ status: number; type: string | null; body: string }> {
  const res = await fetch(`${BASE}${path}`, { redirect: 'manual', ...init })
  return { status: res.status, type: res.headers.get('content-type'), body: await res.text() }
}

live('page Markdown twins on a running server', () => {
  jest.setTimeout(30 * 60 * 1000)

  it('/pricing.md and /es/pricing.md quote every plan from the constants', async () => {
    for (const locale of ['en', 'es'] as const) {
      const res = await get(locale === 'en' ? '/pricing.md' : '/es/pricing.md')
      expect(res.status).toBe(200)
      expect(res.type).toBe('text/markdown; charset=utf-8')
      expect(res.body).toContain(`canonical: https://antwork.io${locale === 'en' ? '' : '/es'}/pricing`)
      expect(res.body).toContain('Free')
      for (const plan of PAID_PLANS) {
        expect(res.body).toContain(PAID_PLAN_NAMES[plan])
        expect(res.body).toContain(money(usd(PLANS[plan].monthlyUsd), locale))
        expect(res.body).toContain(usd(PLANS[plan].yearlyUsd))
        expect(res.body).toContain(String(PLANS[plan].accounts))
      }
    }
  })

  it('answers Accept: text/markdown on the page itself', async () => {
    const res = await get('/pricing', { headers: { Accept: 'text/markdown' } })
    expect(res.status).toBe(200)
    expect(res.type).toBe('text/markdown; charset=utf-8')
  })

  it('is a 404 for an unknown .md path', async () => {
    expect((await get('/not-a-page.md')).status).toBe(404)
    expect((await get('/settings.md')).status).toBe(404)
  })

  it('serves every sitemap URL as Markdown', async () => {
    const excluded = new Set(MARKDOWN_EXCLUDED_SECTIONS)
    const locs = (await sitemapLocs()).filter(
      (loc) => !excluded.has(loc.replace(/^\/es(?=\/|$)/, '').split('/')[1] ?? '')
    )
    const failures: string[] = []
    // One at a time: `next dev` compiles each route on its first request, and
    // two first compiles at once corrupt its manifests until it restarts.
    for (const raw of locs) {
      // The sitemap writes the Spanish homepage as `/es/`.
      const loc = raw.length > 1 ? raw.replace(/\/$/, '') : raw
      const md = loc === '/' ? '/index.md' : loc === '/es' ? '/es/index.md' : `${loc}.md`
      const res = await get(md)
      const ok =
        res.status === 200 &&
        res.type === 'text/markdown; charset=utf-8' &&
        /^---\n[\s\S]*?canonical: https:\/\/antwork\.io/.test(res.body)
      if (!ok) failures.push(`${md} → ${res.status} ${res.type}`)
    }
    expect(failures).toEqual([])
  })
})
