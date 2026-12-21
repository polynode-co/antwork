/**
 * `/socials/all-at-once` (#359): the "post on all social media at once"
 * how-to. English only, every number read from the rules it states, linked
 * from the hub and the /automate leaves of the networks it names.
 */
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import {
  ALL_AT_ONCE,
  ALL_AT_ONCE_PATH,
  ALL_AT_ONCE_SURFACE,
  HERO_NETWORKS,
  allAtOnceLinks,
  allAtOnceVars,
  captionLabel,
  mediaNeed,
  needsLabel,
  tableNetworks,
} from '@/components/socials/all-at-once-content'
import { ENGLISH_ONLY_PAGES, englishOnlyPageRewrite } from '@/lib/english-only-pages'
import { generatePageMetadata } from '@/lib/seo'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import { automationClients } from '@/lib/automation-pages'
import { PLANS } from '@/lib/billing/entitlements'

const root = process.cwd()
const PUBLIC = join(root, 'src/app/[locale]/(public)')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('what each network needs, from the rules', () => {
  it('lists every public network once, the ones that need media first', () => {
    const rows = tableNetworks()
    expect([...rows].sort()).toEqual([...PUBLIC_PLATFORMS].sort())
    const firstOpen = rows.findIndex((p) => mediaNeed(p) === null)
    expect(rows.slice(firstOpen).every((p) => mediaNeed(p) === null)).toBe(true)
  })

  it('says TikTok and YouTube need a video, Instagram and Pinterest an image or a video', () => {
    expect(mediaNeed('tiktok')).toBe('video')
    expect(mediaNeed('youtube')).toBe('video')
    expect(needsLabel('tiktok')).toMatch(/^A video, up to \d+ min$/)
    expect(needsLabel('youtube')).toMatch(/^A video \(Shorts up to \d+ min\)$/)
    expect(needsLabel('instagram')).toBe('An image or a video')
    expect(needsLabel('pinterest')).toBe('An image or a video')
    expect(needsLabel('linkedin')).toBe('Text, images, a video or a PDF')
  })

  it('prints each caption limit as enforced', () => {
    for (const p of PUBLIC_PLATFORMS) {
      expect(captionLabel(p).startsWith(PLATFORM_TEXT_LIMITS[p].toLocaleString('en-US'))).toBe(true)
    }
    expect(captionLabel('telegram')).toMatch(/with media\)$/)
    expect(captionLabel('x')).toMatch(/with X Premium\)$/)
  })

  it('fills its counts from code', () => {
    const v = allAtOnceVars()
    expect(v.networks).toBe(PUBLIC_PLATFORMS.length)
    expect(v.more).toBe(PUBLIC_PLATFORMS.length - HERO_NETWORKS.length)
    expect(v.free).toBe(PLANS.free.accounts)
    expect(v.otherApps).toBe(automationClients().length - 2)
  })
})

describe('the page', () => {
  const page = read('src/app/[locale]/(public)/socials/all-at-once/page.tsx')
  const view = read('src/components/socials/all-at-once-page.tsx')

  it('lives at its path and is English only', () => {
    expect(existsSync(join(PUBLIC, ALL_AT_ONCE_PATH, 'page.tsx'))).toBe(true)
    expect(ENGLISH_ONLY_PAGES).toContain(ALL_AT_ONCE_PATH)
    expect(page).toContain("permanentRedirect({ href: '/socials', locale })")
    expect(page).toContain('englishOnly: true')
  })

  it('answers the query in the title, the H1 and the first paragraph', () => {
    expect(ALL_AT_ONCE.meta.title.toLowerCase()).toContain('post on all social media at once')
    expect(ALL_AT_ONCE.h1.toLowerCase()).toContain('post on all social media at once')
    const answer = ALL_AT_ONCE.answer(allAtOnceVars())
    expect(answer).toMatch(/Claude or ChatGPT/)
    expect(answer).toMatch(/YouTube Shorts, TikTok, Instagram Reels, Facebook/)
    expect(ALL_AT_ONCE.meta.description(allAtOnceVars()).length).toBeLessThanOrEqual(220)
  })

  it('carries FAQPage data with "Is it free?" and the breadcrumb', () => {
    expect(page).toContain('faqStructuredData(allAtOnceFaq().data)')
    expect(page).toContain('breadcrumbStructuredData(')
    expect(view).toContain("freePlanFaq('en'")
  })

  it('fires the /automate connect event with this page as `page`', () => {
    expect(view).toContain('surface={ALL_AT_ONCE_SURFACE}')
    expect(view).toContain('page={ALL_AT_ONCE_PATH}')
    expect(ALL_AT_ONCE_SURFACE).toBe('socials_all_at_once')
    expect(read('src/components/automate/connect-cta.tsx')).toMatch(/const where = page \? \{ surface, page \} : \{ surface \}/)
  })

  it('links to pages that exist: the Claude and ChatGPT pages and every network page', () => {
    const { ai, networks } = allAtOnceLinks()
    expect(ai.map((l) => l.href)).toEqual(expect.arrayContaining(['/automate/claude', '/automate/chatgpt']))
    expect(networks).toHaveLength(PUBLIC_PLATFORMS.length)
    for (const { href } of networks) expect({ href, exists: existsSync(join(PUBLIC, href, 'page.tsx')) }).toEqual({ href, exists: true })
  })
})

describe('English only', () => {
  it('serves the unprefixed path in English to a Spanish cookie', () => {
    expect(englishOnlyPageRewrite(ALL_AT_ONCE_PATH)).toBe(`/en${ALL_AT_ONCE_PATH}`)
    expect(englishOnlyPageRewrite(`${ALL_AT_ONCE_PATH}/`)).toBe(`/en${ALL_AT_ONCE_PATH}`)
    expect(englishOnlyPageRewrite(`/es${ALL_AT_ONCE_PATH}`)).toBeNull()
    expect(englishOnlyPageRewrite('/socials')).toBeNull()
  })

  it('is wired into the proxy before the locale middleware', () => {
    const proxy = read('src/proxy.ts')
    const hook = proxy.indexOf('englishOnlyPageRewrite(pathname)')
    expect(hook).toBeGreaterThan(-1)
    expect(hook).toBeLessThan(proxy.indexOf('intlMiddleware('))
  })

  it('has no hreflang set or Spanish Open Graph alternate', () => {
    const meta = generatePageMetadata({ locale: 'en', path: ALL_AT_ONCE_PATH, englishOnly: true })
    expect(meta.alternates.languages).toEqual({})
    expect(meta.alternates.canonical).toBe(`https://antwork.io${ALL_AT_ONCE_PATH}`)
    expect(meta.openGraph.alternateLocale).toBeUndefined()
  })

  it('keeps the Spanish URL out of the sitemap', () => {
    const config = read('next-sitemap.config.js')
    expect(config).toContain("(locale !== 'en' && englishOnly.includes(route))")
    expect(config).toContain('...englishOnlyPages().flatMap((page) => [`/es${page}`, `/en${page}`])')
  })
})

describe('linked from', () => {
  it('the socials hub, in English', () => {
    expect(read('src/components/socials/socials-hub-page.tsx')).toContain(
      'link={es ? undefined : { href: ALL_AT_ONCE_PATH, label: HUB.fanout.howTo }}'
    )
  })

  it('the /automate leaves of the networks it names, in English', () => {
    const leaf = read('src/app/[locale]/(public)/automate/[client]/[platform]/page.tsx')
    expect(leaf).toContain('{ href: ALL_AT_ONCE_PATH, label: ALL_AT_ONCE_LINK_LABEL, Icon: Layers }')
    expect(leaf).toContain('!isEs && (HERO_NETWORKS as readonly string[]).includes(platform)')
  })
})
