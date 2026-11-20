import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { INSTAGRAM_DECLINED_VIA_PARAM, INSTAGRAM_DECLINE_GUIDE } from '@/lib/socials/instagram-decline-guide'

/**
 * An Instagram connect declined in Facebook's dialog (Unified Login) ends on
 * a panel with the choice in the open, not the silent one-try fallback
 * (#3067): someone who declined can go straight back into the same dialog,
 * again and again.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('Instagram decline recovery', () => {
  const tab = read('src/components/workspace/socials-tab.tsx')
  const panel = read('src/components/socials/instagram-decline-recovery.tsx')

  it('names the guide and the param the callback adds', () => {
    expect(INSTAGRAM_DECLINE_GUIDE).toBe('instagram_decline_guide')
    expect(INSTAGRAM_DECLINED_VIA_PARAM).toBe('declinedVia')
  })

  it('opens the panel for a decline in Facebook\'s dialog, before the silent fallback', () => {
    const cancelled = tab.slice(tab.indexOf("case 'connect_cancelled':"), tab.indexOf("case 'connect_expired':"))
    const guard = cancelled.indexOf("searchParams.get(INSTAGRAM_DECLINED_VIA_PARAM) === 'unified'")
    expect(guard).toBeGreaterThan(-1)
    expect(cancelled.slice(guard)).toMatch(/^searchParams\.get\(INSTAGRAM_DECLINED_VIA_PARAM\) === 'unified'\) \{\s*setInstagramDeclined\(true\);\s*break;/)
    expect(guard).toBeLessThan(cancelled.indexOf('preferInstagramLoginNext()'))
    expect(tab).toContain('cleanParams.delete(INSTAGRAM_DECLINED_VIA_PARAM)')
  })

  it('offers Instagram\'s own login first and Facebook again second', () => {
    expect(tab).toContain("handleConnect('instagram', { instagramLogin: true })")
    expect(tab).toMatch(/onFacebookAgain=\{\(\) => \{\s*setInstagramDeclined\(false\);\s*void handleConnect\('instagram'\);/)
    expect(panel.indexOf("t('instagramLogin')")).toBeLessThan(panel.indexOf("t('facebookAgain')"))
    expect(tab.match(/instagramDeclined && instagramDeclinePanel/g)?.length).toBe(2)
  })

  it('ships the copy in both locales, with no em dash', () => {
    for (const messages of [en, es]) {
      const r = messages.socials.instagramDeclineRecovery
      for (const value of [r.title, r.body, r.instagramLogin, r.facebookIntro, r.step1, r.step2, r.step3, r.facebookAgain, r.dismiss]) {
        expect(typeof value).toBe('string')
        expect(value.length).toBeGreaterThan(0)
        expect(value).not.toContain('—')
      }
      // The same words as the button under Connect, so the MCP step can name it.
      expect(r.instagramLogin).toBe(messages.socials.addNetwork.instagramOwnLoginCta)
    }
  })
})
