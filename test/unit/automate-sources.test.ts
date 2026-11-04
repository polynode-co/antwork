import fs from 'fs'
import path from 'path'
import {
  AUTOMATE_STANDALONE_SOURCES,
  SOURCE_KINDS,
  SOURCE_KIND_LABELS,
  automateSources,
  automateSourcesByKind,
  automationClients,
  automationSlug,
} from '@/lib/automation-pages'
import { ZAPIER_INVITE_URL } from '@/lib/zapier'
// Public platforms only: a gated one (src/lib/platforms/gated.ts) has no page, count or list entry yet.
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'

/**
 * The `/automate` sources model: every place you post FROM has a hub under
 * `/automate/`, and the index pages group them by kind from data.
 */

const root = process.cwd()
const AUTOMATE_DIR = path.join(root, 'src/app/[locale]/(public)/automate')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')

const ids = (kind: string) =>
  automateSourcesByKind()
    .find((g) => g.kind === kind)
    ?.sources.map((s) => s.id) ?? []

describe('automate sources', () => {
  it('lists every MCP hub and every standalone page once', () => {
    const hrefs = automateSources().map((s) => s.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    for (const client of automationClients()) {
      expect(hrefs).toContain(`/automate/${automationSlug(client)}`)
    }
    for (const s of AUTOMATE_STANDALONE_SOURCES) expect(hrefs).toContain(`/automate/${s.slug}`)
  })

  // A standalone page without its entry would be missing from /automate and
  // /integrations; an entry without its page would link a 404.
  it('the standalone list matches the static route directories under /automate', () => {
    const dirs = fs
      .readdirSync(AUTOMATE_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('['))
      .map((e) => e.name)
      .sort()
    expect(AUTOMATE_STANDALONE_SOURCES.map((s) => s.slug).sort()).toEqual(dirs)
    for (const s of AUTOMATE_STANDALONE_SOURCES) {
      expect(fs.existsSync(path.join(root, 'public', s.logo))).toBe(true)
    }
  })

  it('groups sources by the kind each declares', () => {
    expect(ids('chat')).toEqual(expect.arrayContaining(['claude-desktop', 'chatgpt', 'grok', 'gemini-app']))
    expect(ids('coding')).toEqual(
      expect.arrayContaining(['claude-code', 'codex', 'cursor', 'vscode', 'gemini-cli', 'antigravity'])
    )
    expect(ids('agent')).toEqual(expect.arrayContaining(['openclaw', 'hermes', 'grok-bot', 'muse', 'claude-duet']))
    expect(ids('automation')).toEqual(expect.arrayContaining(['n8n', 'make', 'zapier']))
    expect(ids('messaging')).toEqual(expect.arrayContaining(['telegram', 'whatsapp']))
  })

  it('labels every kind in both locales, with no em dashes', () => {
    for (const kind of SOURCE_KINDS) {
      expect(SOURCE_KIND_LABELS[kind].en.title).toBeTruthy()
      expect(SOURCE_KIND_LABELS[kind].es.title).toBeTruthy()
    }
    expect(JSON.stringify(SOURCE_KIND_LABELS)).not.toContain('—')
  })

  it('the /automate index groups from data, not a hand-kept list', () => {
    const src = read('src/app/[locale]/(public)/automate/page.tsx')
    expect(src).toContain('automateSourcesByKind()')
    expect(src).toContain('id="sources"')
  })
})

describe('/automate/zapier', () => {
  const src = read('src/app/[locale]/(public)/automate/zapier/page.tsx')

  it('links the reference page, and the reference links back', () => {
    expect(src).toContain("'/docs/zapier'")
    expect(read('src/app/[locale]/(public)/docs/zapier/page.tsx')).toContain("'/automate/zapier'")
  })

  it('takes its beta wording from the same switch as /docs/zapier', () => {
    expect(src).toContain('ZAPIER_INVITE_URL')
    if (ZAPIER_INVITE_URL) expect(src).toMatch(/invite-only on Zapier for now/)
  })

  // integrations/zapier: create_draft_post always sends draft: true, and only
  // schedule_post / publish_post send a post.
  it('says drafts are the default and sending is a separate step, in both locales', () => {
    const app = read('integrations/zapier/creates/create_draft_post.js')
    expect(app).toMatch(/draft: true/)
    expect(src).toContain('A Zap creates drafts by default.')
    expect(src).toContain('Un Zap crea borradores por defecto.')
    for (const step of ['Create Draft Post', 'Schedule Post', 'Publish Post Now (Goes Public)', 'Find Post', 'New Published Post']) {
      expect(src).toContain(`name: '${step}'`)
    }
  })

  it('has no em dashes in its copy', () => {
    const copy = src.slice(src.indexOf('const LABELS'))
    expect(copy).not.toContain('—')
  })

  it('folds /automate/zapier/<platform> into the hub', () => {
    expect(read('next.config.mjs')).toMatch(/:client\([^)]*\bzapier\b[^)]*\)\/:platform/)
  })
})

describe('/integrations', () => {
  const src = read('src/app/[locale]/(public)/integrations/page.tsx')

  it('derives sources and destinations from data', () => {
    expect(src).toContain('automateSourcesByKind()')
    expect(src).toContain('PUBLIC_PLATFORMS')
    expect(src).toContain('socialsPath(slug)')
  })

  it('covers all fourteen destinations', () => {
    expect(PUBLIC_PLATFORMS.sort()).toEqual(
      ['bluesky', 'discord', 'facebook', 'google_business', 'instagram', 'linkedin', 'mastodon', 'pinterest', 'slack', 'telegram', 'threads', 'tiktok', 'x', 'youtube']
    )
  })

  it('lists the developer surfaces', () => {
    for (const href of ['/docs/api', '/docs/mcp', '/docs/cli', '/docs/skills', '/docs/zapier']) {
      expect(src).toContain(`href: '${href}'`)
    }
  })

  it('is linked from the footer', () => {
    expect(read('src/components/landing/ai-native/landing-footer-view.tsx')).toContain("href: '/integrations'")
  })
})
