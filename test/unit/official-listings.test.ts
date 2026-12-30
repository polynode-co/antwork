/**
 * Official listings (`src/lib/official-listings.ts`): the /automate pages of
 * a client with a published listing send their reader there, and no longer
 * walk them through adding a connector by hand.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { CHATGPT_APP_LISTING_URL, CLAUDE_PLUGIN_LISTING_URL, PERPLEXITY_LISTING_URL, officialListingUrl } from '@/lib/official-listings'
import { connectTarget } from '@/lib/automate-setup'
import { CHATGPT_APP_URL, CLAUDE_AI_ADD_CONNECTOR_URL, MCP_CLIENTS } from '@/lib/mcp-install'
import { AUTOMATION_LEAF_PAGES, CLIENT_ANGLE, leafAngle, type AutomationLocale } from '@/lib/automation-pages'
import { resolveClientAngle } from '@/lib/client-angle-server'
import { EVENTS } from '@/lib/events'

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const messages = { en: JSON.parse(read('src/messages/en.json')), es: JSON.parse(read('src/messages/es.json')) }

// The pages read their steps through next-intl; here the same keys come
// straight from the message files.
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async ({ locale, namespace }: { locale: 'en' | 'es'; namespace: string }) => {
    const scope = namespace.split('.').reduce((node: Record<string, unknown>, key) => node[key] as Record<string, unknown>, messages[locale])
    const t = (key: string) => scope[key] as string
    t.has = (key: string) => key in scope
    return t
  }),
}))

const LOCALES: AutomationLocale[] = ['en', 'es']
const LISTED = ['claude-desktop', 'chatgpt', 'openai-dots', 'perplexity']
const CLAUDE_LEAVES = AUTOMATION_LEAF_PAGES.filter((p) => p.client === 'claude-desktop').map((p) => p.platform)

/** Wording that only describes adding the connector by hand. */
const BY_HAND =
  /custom connector|conector(es)? personalizado|Customize|server URL|URL del servidor|connector settings|ajustes de conectores|\bone URL|\buna URL|Developer mode/i

describe('the listings', () => {
  it('are Claude’s, ChatGPT’s and Perplexity’s own directories, one URL each', () => {
    expect(officialListingUrl('perplexity')).toBe(PERPLEXITY_LISTING_URL)
    expect(PERPLEXITY_LISTING_URL).toBe('https://www.perplexity.ai/plugins/connectors/antwork')
    expect(officialListingUrl('claude-desktop')).toBe(CLAUDE_PLUGIN_LISTING_URL)
    expect(officialListingUrl('chatgpt')).toBe(CHATGPT_APP_LISTING_URL)
    expect(officialListingUrl('openai-dots')).toBe(CHATGPT_APP_LISTING_URL)
    expect(CHATGPT_APP_URL).toBe(CHATGPT_APP_LISTING_URL)
    for (const url of [CLAUDE_PLUGIN_LISTING_URL, CHATGPT_APP_LISTING_URL]) expect(url).toMatch(/^https:\/\//)
  })

  it('are the only ones: every other client keeps its own install', () => {
    for (const { id } of MCP_CLIENTS.filter((c) => !LISTED.includes(c.id))) {
      expect(officialListingUrl(id)).toBeNull()
      const install = MCP_CLIENTS.find((c) => c.id === id)!.install
      if (install.kind === 'deeplink') expect(connectTarget(id, true)).toBe(install.url)
      if (install.kind === 'deeplink-copy') expect(connectTarget(id, true)).toBe(install.deeplinkUrl)
    }
  })

  it('are written once: no page or component spells a listing URL out', () => {
    for (const file of [
      'src/lib/mcp-install.ts',
      'src/lib/automation-pages.ts',
      'src/components/automate/connect-cta.tsx',
      'src/app/[locale]/(public)/automate/[client]/page.tsx',
      'src/app/[locale]/(public)/automate/[client]/[platform]/page.tsx',
    ]) {
      expect(read(file)).not.toMatch(/claude\.com\/marketplace|chatgpt\.com\/plugins|perplexity\.ai\/plugins\/connectors/)
    }
  })
})

describe('the connect button', () => {
  it.each(LISTED)('on an /automate page opens %s’s listing', (client) => {
    expect(connectTarget(client, true)).toBe(officialListingUrl(client))
  })

  it('off those pages keeps Claude’s connector dialog', () => {
    expect(connectTarget('claude-desktop')).toBe(CLAUDE_AI_ADD_CONNECTOR_URL)
    expect(connectTarget('chatgpt')).toBe(CHATGPT_APP_LISTING_URL)
  })

  it('asks for the listing on both /automate templates, hero and footer', () => {
    for (const page of ['src/app/[locale]/(public)/automate/[client]/page.tsx', 'src/app/[locale]/(public)/automate/[client]/[platform]/page.tsx']) {
      const buttons = read(page).match(/<ConnectCta[\s\S]*?\/>/g) ?? []
      expect(buttons).toHaveLength(2)
      for (const button of buttons) expect(button).toMatch(/\n\s+listing\n/)
    }
  })

  it('counts a click to a listing as official_listing_clicked, with client and location', () => {
    expect(EVENTS.OFFICIAL_LISTING_CLICKED).toBe('official_listing_clicked')
    expect(read('src/components/automate/connect-cta.tsx')).toMatch(
      /toListing\) trackEvent\(EVENTS\.OFFICIAL_LISTING_CLICKED, \{ client, location: surface/
    )
  })
})

describe.each(LOCALES)('the Claude and ChatGPT hubs (%s)', (locale) => {
  it.each(['claude-desktop', 'chatgpt'])('%s: three steps through the listing, none by hand', async (client) => {
    const angle = await resolveClientAngle(client, locale)
    expect(angle.steps).toHaveLength(3)
    // No recording of a dialog, no URL step, no plan gate.
    expect(angle.video).toBeUndefined()
    expect(angle.guideSteps).toBeUndefined()
    expect(angle.prerequisite).toBeUndefined()
    // ChatGPT's copy names what its listing spares (a server URL, Developer mode).
    if (client === 'claude-desktop') expect(JSON.stringify(angle)).not.toMatch(BY_HAND)
  })

  it('Claude’s second step is the listing’s own button', async () => {
    const angle = await resolveClientAngle('claude-desktop', locale)
    expect(angle.steps[1].title).toContain('Add to Claude')
    expect(CLIENT_ANGLE['claude-desktop'][locale].setupMessages).toBe('aiNative.mcpInstall.claudeListing')
  })
})

describe.each(LOCALES)('the Claude leaves (%s)', (locale) => {
  it.each(CLAUDE_LEAVES)('%s: sends the reader to the plugin directory, with no step by hand left', (platform) => {
    const copy = JSON.stringify(leafAngle('claude-desktop', platform, locale))
    expect(copy).not.toMatch(BY_HAND)
    expect(copy).toMatch(locale === 'es' ? /directorio de plugins de Claude/ : /Claude's plugin directory/)
  })
})

describe('the templates', () => {
  it('say nothing about adding Claude by hand', () => {
    for (const page of ['src/app/[locale]/(public)/automate/[client]/page.tsx', 'src/app/[locale]/(public)/automate/[client]/[platform]/page.tsx']) {
      const source = read(page)
      expect(source).not.toMatch(/Add custom connector|Añadir conector personalizado|Claude's connector settings|ajustes de conectores de Claude/)
      expect(source).toContain('CLAUDE_PLUGIN_LISTING_URL')
    }
  })

  it.each(LOCALES)('have the listing steps in the %s messages', (locale) => {
    const steps = messages[locale].aiNative.mcpInstall.claudeListing
    expect(Object.keys(steps).sort()).toEqual(['step1', 'step1Title', 'step2', 'step2Title', 'step3', 'step3Title'])
    expect(JSON.stringify(steps)).not.toMatch(BY_HAND)
  })
})
