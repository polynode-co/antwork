import { AUTOMATION_LEAF_PAGES } from '@/lib/automation-pages'
import { ASK_CARDS } from '@/lib/automate-ask-cards'
import rules from '@/lib/platforms/common/platform-rules.json'

describe('leaf "Then ask for anything" cards', () => {
  const platforms = [...new Set(AUTOMATION_LEAF_PAGES.map((p) => p.platform))]

  it.each(platforms)('%s has cards in both locales', (platform) => {
    expect(ASK_CARDS[platform]?.en).toBeDefined()
    expect(ASK_CARDS[platform]?.es).toBeDefined()
  })

  it('never shows TikTok analytics or a read-back voice: those cards stay generic', () => {
    for (const l of ['en', 'es'] as const) {
      expect(ASK_CARDS.tiktok[l].fourth.kind).toBe('rhythm')
      expect(ASK_CARDS.tiktok[l].voice.past).toBe('text')
      expect(ASK_CARDS.tiktok[l].third.kind).toBe('privacy')
    }
  })

  it('video-only platforms show a video, never photos', () => {
    for (const platform of ['tiktok', 'youtube']) {
      const types = Object.keys((rules.platforms as Record<string, { mediaTypes: object }>)[platform].mediaTypes)
      expect(types).toEqual(['video'])
      for (const l of ['en', 'es'] as const) expect(ASK_CARDS[platform][l].attach.media.kind).toBe('video')
    }
  })

  it('never asks for more photos than the platform takes in one post', () => {
    const r = rules.platforms as Record<string, { mediaTypes: { image?: { maxItemsPerPost: number } } }>
    for (const [platform, byLocale] of Object.entries(ASK_CARDS)) {
      for (const cards of Object.values(byLocale)) {
        if (cards.attach.media.kind !== 'photos') continue
        expect(cards.attach.media.photos.length).toBeLessThanOrEqual(r[platform].mediaTypes.image!.maxItemsPerPost)
      }
    }
  })
})
