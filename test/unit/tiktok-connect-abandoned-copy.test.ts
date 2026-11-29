import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * A TikTok connect that never comes back (#3547) stops on TikTok's own page,
 * before any callback reaches us, so "approve the permission screen" is not
 * the help. Connections (`socials-tab.tsx`) and the first-account step
 * say what gets past TikTok's log-in instead, in every locale.
 */
describe('TikTok abandoned-connect copy', () => {
  const locales = { en, es } as const

  it.each(Object.keys(locales) as (keyof typeof locales)[])('%s: Connections and the first-account step both name tiktok.com', (locale) => {
    const messages = locales[locale]
    const toast = messages.socials.toasts.errors.connectAbandonedTiktok
    const step = messages.firstAccount.pick.abandonedTiktok
    for (const text of [toast, step]) {
      expect(text).toContain('tiktok.com')
      expect(text).toContain('QR')
      // A fixed string: no placeholder left for the caller to fill.
      expect(text).not.toMatch(/\{\w+\}/)
    }
  })

  // #3593: the page an AI's connect link opens on a phone said nothing, so a
  // person TikTok never sent back could only tap Continue again.
  it.each(Object.keys(locales) as (keyof typeof locales)[])('%s: the connect link page names tiktok.com and opening the link again', (locale) => {
    const text = locales[locale].connectHandoff.tiktok.login
    expect(text).toContain('tiktok.com')
    expect(text).not.toMatch(/\{\w+\}/)
  })

  it('shows on the connect link page for TikTok only', () => {
    const page = readFileSync(
      join(process.cwd(), 'src/app/[locale]/(public)/connect/[platform]/page.tsx'),
      'utf8'
    )
    expect(page).toMatch(/platform === 'tiktok' && \(\s*<p[^>]*>\{t\('tiktok\.login'\)\}<\/p>/)
  })
})
