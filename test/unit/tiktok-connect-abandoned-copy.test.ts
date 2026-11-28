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
})
