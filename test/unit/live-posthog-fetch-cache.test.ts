import { readFileSync } from 'node:fs'
import { LIVE_REVALIDATE_SECONDS } from '@/lib/live/posthog-query'

// `/live` is ISR (revalidate = 300). A `no-store` fetch inside it threw "Page
// changed from static to dynamic at runtime" at its first revalidation in prd
// (2026-11-04), so the PostHog read must follow the page's window instead.
describe('/live PostHog fetch', () => {
  const source = readFileSync('src/lib/live/posthog-query.ts', 'utf8')
  const page = readFileSync('src/app/[locale]/(public)/live/page.tsx', 'utf8')

  it('is cached for the page window, never no-store', () => {
    expect(source).not.toMatch(/cache:\s*'no-store'/)
    expect(source).toMatch(/next:\s*\{\s*revalidate:\s*LIVE_REVALIDATE_SECONDS\s*\}/)
  })

  it('matches the page revalidate', () => {
    expect(page).toMatch(new RegExp(`export const revalidate = ${LIVE_REVALIDATE_SECONDS}\\b`))
  })
})
