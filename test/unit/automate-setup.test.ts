/**
 * The /automate leaf's Claude setup card (v3): which clients get it, the link
 * its phone CTA opens, and which "Stuck?" answers it shows per platform.
 */
import { claudeAiSetupHref, parseSetupStart, stuckItems, SETUP_STEPS, RETURN_STEP } from '@/lib/automate-setup'
import { CLAUDE_AI_ADD_CONNECTOR_URL } from '@/lib/mcp-install'
import { PLATFORM_ANGLE } from '@/lib/automation-pages'

describe('claudeAiSetupHref', () => {
  it('is the claude.ai add-connector link for Claude, the universal link the iOS app claims', () => {
    expect(claudeAiSetupHref('claude-desktop')).toBe('https://claude.ai/customize/connectors?modal=add-custom-connector')
    expect(claudeAiSetupHref('claude-desktop')).toBe(CLAUDE_AI_ADD_CONNECTOR_URL)
  })

  it('carries no extra query params (claude.ai bounces a link that has them)', () => {
    const url = new URL(claudeAiSetupHref('claude-desktop') as string)
    expect([...url.searchParams.keys()]).toEqual(['modal'])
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
