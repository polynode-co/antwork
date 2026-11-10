import { readFileSync } from 'node:fs'
import { LIVE_REVALIDATE_SECONDS } from '@/lib/live/posthog-query'

// The PostHog read is cached for `/live`'s 5-minute window (the public API
// route uses it too). A `no-store` fetch in the ISR page throws "Page changed
// from static to dynamic at runtime".
describe('/live PostHog fetch', () => {
  const source = readFileSync('src/lib/live/posthog-query.ts', 'utf8')
  const page = readFileSync('src/app/[locale]/(public)/live/page.tsx', 'utf8')

  it('is cached for the page window, never no-store', () => {
    expect(source).not.toMatch(/cache:\s*'no-store'/)
    expect(source).toMatch(/next:\s*\{\s*revalidate:\s*LIVE_REVALIDATE_SECONDS\s*\}/)
  })

  // #2658: the build has no PostHog key, so a prerendered /live was baked
  // without figures at every deploy. Declared dynamic up front, it never is,
  // and never switches from static to dynamic at runtime either.
  it('renders /live per request, never from a build-time copy', () => {
    expect(page).toMatch(/export const dynamic = 'force-dynamic'/)
    expect(page).not.toMatch(/export const revalidate\b/)
  })
})
