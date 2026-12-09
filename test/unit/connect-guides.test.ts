/**
 * The Instagram and Facebook connect guides (#188): every section the app
 * links to exists in both locales, in the same order, so a notice's "Read the
 * guide" never lands at the top of the page instead of its scenario.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import {
  CONNECT_GUIDE_SECTIONS,
  connectGuideHref,
  localizedConnectGuideHref,
  FACEBOOK_CONNECT_GUIDE,
  INSTAGRAM_CONNECT_GUIDE,
} from '@/lib/socials/connect-guides'
import { DOCS_READING_ORDER } from '@/lib/docs-surfaces'

type Section = { id: string; title: string; see?: string; why?: string; fix?: string[] }
const KEY = { instagram: 'instagramConnect', facebook: 'facebookConnect' } as const
const sections = (messages: unknown, platform: keyof typeof KEY): Section[] =>
  (messages as { docsTroubleshooting: Record<string, { sections: Section[] }> }).docsTroubleshooting[KEY[platform]]
    .sections

describe.each(['instagram', 'facebook'] as const)('%s connect guide', (platform) => {
  it.each([
    ['en', en],
    ['es', es],
  ] as const)('has every linked section, in order, in %s', (_locale, messages) => {
    expect(sections(messages, platform).map((s) => s.id)).toEqual([...CONNECT_GUIDE_SECTIONS[platform]])
  })

  it('gives every scenario what you see, why and what to do', () => {
    for (const messages of [en, es]) {
      for (const s of sections(messages, platform).filter((s) => s.id !== 'before-you-start')) {
        expect([s.id, Boolean(s.see && s.why && s.fix?.length)]).toEqual([s.id, true])
      }
    }
  })

  it('is a docs page with its own directory', () => {
    const href = connectGuideHref(platform)
    expect(DOCS_READING_ORDER.some((p) => p.href === href)).toBe(true)
    const dir = join(process.cwd(), 'src/app/[locale]/(public)', href, 'page.tsx')
    expect(readFileSync(dir, 'utf8')).toContain(`'${KEY[platform]}'`)
  })

  it('is linked from the connect panel', () => {
    // Read as text: the module imports client components Jest cannot load.
    const src = readFileSync(join(process.cwd(), 'src/components/connections/network-guide.ts'), 'utf8')
    expect(src).toContain(`troubleHref: connectGuideHref('${platform}')`)
  })
})

describe('connect guide links', () => {
  it('build a section link, and a Spanish one under /es', () => {
    expect(connectGuideHref('facebook', 'edit-settings')).toBe(`${FACEBOOK_CONNECT_GUIDE}#edit-settings`)
    expect(localizedConnectGuideHref('es', 'instagram', 'checkpoint')).toBe(`/es${INSTAGRAM_CONNECT_GUIDE}#checkpoint`)
    expect(localizedConnectGuideHref('en', 'instagram')).toBe(INSTAGRAM_CONNECT_GUIDE)
  })
})
