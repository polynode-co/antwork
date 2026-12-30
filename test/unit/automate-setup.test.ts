/**
 * The /automate leaf's Claude setup card (v3): which clients get it, the link
 * its phone CTA opens, and which "Stuck?" answers it shows per platform.
 */
import {
  automateHeroHref,
  claudeAiSetupHref,
  parseSetupStart,
  phoneBarFor,
  stuckItems,
  SETUP_STEPS,
  RETURN_STEP,
} from '@/lib/automate-setup'
import { ANTWORK_MCP_URL, CLAUDE_AI_ADD_CONNECTOR_URL, CLAUDE_CONNECTOR_NAME, MCP_CLIENTS } from '@/lib/mcp-install'
import { PLATFORM_ANGLE, automationClients } from '@/lib/automation-pages'

describe('claudeAiSetupHref', () => {
  it('is the claude.ai add-connector link for Claude, the universal link the iOS app claims', () => {
    const href = claudeAiSetupHref('claude-desktop') as string
    expect(href).toBe(CLAUDE_AI_ADD_CONNECTOR_URL)
    // The part claude.ai's app-site-association matches comes first, unchanged.
    expect(href.startsWith('https://claude.ai/customize/connectors?modal=add-custom-connector&')).toBe(true)
  })

  it("prefills Antwork's name and MCP URL, and nothing else (#3185)", () => {
    const url = new URL(claudeAiSetupHref('claude-desktop') as string)
    expect([...url.searchParams.keys()]).toEqual(['modal', 'connectorName', 'connectorUrl'])
    expect(url.searchParams.get('connectorName')).toBe(CLAUDE_CONNECTOR_NAME)
    expect(url.searchParams.get('connectorUrl')).toBe(ANTWORK_MCP_URL)
  })

  it('is null for every client not set up through the claude.ai dialog', () => {
    // Grok is deeplink-copy too, but into grok.com: different screens, different stalls.
    for (const client of ['chatgpt', 'grok', 'claude-code', 'cursor', 'vscode', 'nope']) {
      expect(claudeAiSetupHref(client)).toBeNull()
    }
  })
})

describe('stuckItems', () => {
  it('answers the platform gate only where the platform has one', () => {
    expect(stuckItems(PLATFORM_ANGLE.instagram.en.prerequisite)).toEqual(['connectors', 'limit', 'platform'])
    expect(stuckItems(PLATFORM_ANGLE.youtube.en.prerequisite)).toEqual(['connectors', 'limit'])
  })

  it('treats a blank prerequisite as none', () => {
    expect(stuckItems(undefined)).toEqual(['connectors', 'limit'])
    expect(stuckItems('   ')).toEqual(['connectors', 'limit'])
  })
})

describe('parseSetupStart', () => {
  it('reads the flag ConnectCta writes', () => {
    expect(parseSetupStart(JSON.stringify({ client: 'claude-desktop', copied: true }))).toEqual({
      client: 'claude-desktop',
      copied: true,
    })
    expect(parseSetupStart(JSON.stringify({ client: 'claude-desktop' }))).toEqual({ client: 'claude-desktop', copied: false })
  })

  it('reads anything malformed as no flag', () => {
    for (const raw of [null, undefined, '', 'not json', '{}', '{"client":""}', '{"client":3}', 'null']) {
      expect(parseSetupStart(raw)).toBeNull()
    }
  })
})

describe('the tracker', () => {
  it('walks copy, add, sign in, connect and opens on adding the connector', () => {
    expect(SETUP_STEPS).toEqual(['copy', 'add', 'signin', 'connect'])
    expect(RETURN_STEP).toBe('add')
  })
})

describe('phoneBarFor', () => {
  it('leaves the Claude leaf to its setup card, which owns the bar and its return state', () => {
    expect(phoneBarFor('claude-desktop', 'leaf')).toBeNull()
  })

  it('is the ConnectCta the hero holds for Claude (hub) and ChatGPT (hub and leaf)', () => {
    expect(phoneBarFor('claude-desktop', 'hub')).toEqual({ kind: 'connect', client: 'claude-desktop' })
    expect(phoneBarFor('chatgpt', 'hub')).toEqual({ kind: 'connect', client: 'chatgpt' })
    expect(phoneBarFor('chatgpt', 'leaf')).toEqual({ kind: 'connect', client: 'chatgpt' })
  })

  it('opens the listing on Perplexity’s hub', () => {
    expect(phoneBarFor('perplexity', 'hub')).toEqual({ kind: 'connect', client: 'perplexity' })
  })

  it('sends every other client to the setup band, never a desktop-only install link', () => {
    for (const client of MCP_CLIENTS.map((c) => c.id).filter((id) => !['claude-desktop', 'chatgpt', 'perplexity'].includes(id))) {
      // Claude Duet sets up through claude.ai's dialog like Claude, but has a
      // hub only, so its leaf case never renders.
      const pages = client === 'claude-duet' ? (['hub'] as const) : (['hub', 'leaf'] as const)
      for (const page of pages) {
        expect(phoneBarFor(client, page)).toEqual({ kind: 'link', href: '#connect' })
      }
    }
    // The hero still opens the app on a desktop hub.
    expect(automateHeroHref('cursor', 'hub')).toMatch(/^cursor:/)
  })

  it('gives every client with an automate hub a bar', () => {
    for (const client of automationClients()) {
      expect(phoneBarFor(client, 'hub')).not.toBeNull()
    }
  })

  it('is null for an unknown client', () => {
    expect(phoneBarFor('nope', 'hub')).toBeNull()
  })
})

describe('automateHeroHref', () => {
  it("opens a one-click client's install deeplink on its hub", () => {
    const cursor = MCP_CLIENTS.find((c) => c.id === 'cursor')?.install
    expect(cursor?.kind).toBe('deeplink')
    expect(automateHeroHref('cursor', 'hub')).toBe(cursor?.kind === 'deeplink' ? cursor.url : '')
    expect(automateHeroHref('vscode', 'hub')).toMatch(/^vscode:/)
  })

  it('jumps to the setup band everywhere else', () => {
    for (const client of ['claude-code', 'codex', 'gemini-cli', 'windsurf', 'grok', 'openclaw', 'hermes']) {
      expect(automateHeroHref(client, 'hub')).toBe('#connect')
    }
    expect(automateHeroHref('cursor', 'leaf')).toBe('#connect')
    expect(automateHeroHref('chatgpt', 'leaf')).toBe('#connect')
  })
})
