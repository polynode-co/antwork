/**
 * @jest-environment jsdom
 */
/**
 * Claude in the signed-in app: the main button opens Antwork's plugin page in
 * Claude's directory, and the connector form stays below it as the second
 * option. The public pages share the client data and must keep their links.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const mockMessages: Record<string, unknown> = {}
jest.mock('next-intl', () => {
  const cache: Record<string, (key: string, vars?: Record<string, string>) => string> = {}
  return {
    useLocale: () => 'en',
    useTranslations: (ns = '') =>
      (cache[ns] ??= (key, vars) => {
        const path = [...(ns ? ns.split('.') : []), ...key.split('.')]
        const found = path.reduce<unknown>((node, k) => (node as Record<string, unknown> | undefined)?.[k], mockMessages)
        if (typeof found !== 'string') throw new Error(`missing message ${path.join('.')}`)
        return found.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? ''))
      }),
  }
})
jest.mock('@/i18n/routing', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))
const mockTrack = jest.fn()
jest.mock('@/lib/analytics', () => ({
  trackEvent: (...args: unknown[]) => mockTrack(...args),
  activation: { aiWalkthroughPlayed: jest.fn() },
}))
jest.mock('@/components/auth/auth-context', () => {
  const auth = {
    user: { uid: 'u1', getIdToken: async () => 'token' },
    userProfile: { onboardingFlow: { step: 'connect_ai', answers: { ai: 'claude' }, skipped: [], at: 1 } },
    refreshUserProfile: jest.fn(),
    access: undefined,
  }
  return { useAuth: () => auth }
})
jest.mock('@/contexts/workspace-context', () => {
  const value = { currentWorkspace: { id: 'ws1', name: 'Acme' }, scheduledPosts: [], refreshPosts: jest.fn(), refreshData: jest.fn() }
  return { useWorkspace: () => value }
})
jest.mock('@/components/forms/shared/platform-selector', () => ({ useSocialAccounts: () => ({ socialAccounts: [] }) }))
jest.mock('@/components/socials/instagram-account-check', () => ({ InstagramAccountCheck: () => null, instagramCheckNeeded: () => false }))
jest.mock('@/services/database-service', () => ({ DatabaseService: {} }))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))
jest.mock('@/lib/socials/connect-ticket-client', () => ({ fetchConnectTicket: jest.fn() }))
jest.mock('@/lib/connected-clients-head-start', () => ({ headStartConnectedClients: () => null }))

import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { InstallInstructions } from '@/components/onboarding/install-instructions'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { WebOnboardingFlow } from '@/components/onboarding/web-onboarding-flow'
import { ConnectCta } from '@/components/automate/connect-cta'
import { HeroConnect } from '@/components/automate/hero-connect'
import { claudeAiSetupHref, connectTarget } from '@/lib/automate-setup'
import { ANTWORK_MCP_URL, CLAUDE_AI_ADD_CONNECTOR_URL, CLAUDE_CONNECTOR_NAME, MCP_CLIENTS } from '@/lib/mcp-install'
import { CLAUDE_PLUGIN_LISTING_URL } from '@/lib/official-listings'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const claude = MCP_CLIENTS.find((c) => c.id === 'claude-desktop')!
const writeText = jest.fn<Promise<void>, [string]>()
let clients: unknown[]
let host: HTMLDivElement
let root: Root

const render = (el: React.ReactElement) => act(async () => root.render(el))
const links = () => Array.from(document.body.querySelectorAll<HTMLAnchorElement>('a[href]')).map((a) => a.getAttribute('href'))
const link = (href: string) => document.body.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!
const toggle = () => document.body.querySelector<HTMLButtonElement>('button[aria-expanded]')!
const click = (el: HTMLElement) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })

function speak(messages: object) {
  for (const key of Object.keys(mockMessages)) delete mockMessages[key]
  Object.assign(mockMessages, messages)
}

beforeEach(() => {
  speak(en)
  clients = []
  mockTrack.mockReset()
  window.localStorage.clear()
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  window.matchMedia = (() => ({ matches: false })) as never
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ clients }) })) as never
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe.each([
  ['en', en, /paste the URL|server URL|custom connector/i],
  ['es', es, /pega la URL|URL del servidor|server URL|conector personalizado|custom connector/i],
] as const)('the install steps (%s)', (_locale, messages, byHand) => {
  beforeEach(() => speak(messages))

  it('lead with the plugin page in a new tab, with its own steps and nothing to paste', async () => {
    await render(<InstallInstructions client={claude} />)
    expect(links()).toEqual([CLAUDE_PLUGIN_LISTING_URL])
    expect(link(CLAUDE_PLUGIN_LISTING_URL).target).toBe('_blank')
    expect(host.querySelectorAll('ol > li')).toHaveLength(3)
    expect(host.textContent).toContain('Add to Claude')
    expect(host.textContent).not.toContain(ANTWORK_MCP_URL)
    expect(host.textContent).not.toMatch(byHand)
    expect(host.querySelector('video')).toBeNull()
  })

  it('keep the connector form below, with its fields to copy', async () => {
    await render(<InstallInstructions client={claude} />)
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    await click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(links()).toEqual(expect.arrayContaining([CLAUDE_PLUGIN_LISTING_URL, CLAUDE_AI_ADD_CONNECTOR_URL]))
    expect(Array.from(host.querySelectorAll('code')).map((c) => c.textContent)).toEqual([CLAUDE_CONNECTOR_NAME, ANTWORK_MCP_URL])
    await click(link(CLAUDE_AI_ADD_CONNECTOR_URL))
    expect(writeText).toHaveBeenCalledWith(ANTWORK_MCP_URL)
  })
})

it('is Claude’s alone: every other client keeps its own install as the only way in', async () => {
  expect(MCP_CLIENTS.filter((c) => c.appListing).map((c) => c.id)).toEqual(['claude-desktop'])
  await render(<InstallInstructions client={MCP_CLIENTS.find((c) => c.id === 'claude-duet')!} />)
  expect(links()).toContain(CLAUDE_AI_ADD_CONNECTOR_URL)
  expect(links()).not.toContain(CLAUDE_PLUGIN_LISTING_URL)
  expect(toggle()).toBeNull()
})

describe.each([
  ['the onboarding step', 'app_onboarding', <WebOnboardingFlow key="flow" />],
  ['the install panel', 'app_install_panel', <InstallPanel key="panel" mode="authenticated" preselectedClientId="claude-desktop" compact />],
] as const)('%s', (_name, surface, element) => {
  const sent = () => mockTrack.mock.calls.filter(([event]) => event === 'ai_connect_attempted' || event === 'official_listing_clicked')

  it('counts a press on the main button as both events, with its place', async () => {
    await render(element)
    await click(link(CLAUDE_PLUGIN_LISTING_URL))
    expect(sent()).toEqual([
      ['official_listing_clicked', { client: 'claude-desktop', location: surface }],
      ['ai_connect_attempted', { client_id: 'claude-desktop', method: 'deeplink', surface }],
    ])
    expect(writeText).not.toHaveBeenCalled()
  })

  it('counts the form as ai_connect_attempted alone', async () => {
    await render(element)
    await click(toggle())
    await click(link(CLAUDE_AI_ADD_CONNECTOR_URL))
    expect(sent()).toEqual([['ai_connect_attempted', { client_id: 'claude-desktop', method: 'deeplink-copy', surface }]])
  })
})

it('the onboarding step turns green on a connection made through the plugin', async () => {
  // Claude registers itself whichever way Antwork was added; the step waits
  // for that client's first call and never asks which button was pressed.
  clients = [{ clientId: 'c1', clientName: 'Claude', createdAt: null, lastActiveAt: '2026-12-30T10:00:00.000Z' }]
  await render(<WebOnboardingFlow />)
  // The shared poll's first tick is a zero timeout.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
  expect(host.textContent).toContain('Claude is connected')
  const next = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Continue')!
  expect(next.disabled).toBe(false)
})

describe('the public pages', () => {
  it('read the same Claude install and links as before', () => {
    expect(claude.install).toMatchObject({ kind: 'deeplink-copy', deeplinkUrl: CLAUDE_AI_ADD_CONNECTOR_URL, clipboardValue: ANTWORK_MCP_URL })
    expect(claude.stepKeys).toEqual([1, 2, 3].map((n) => `aiNative.mcpInstall.claudeDesktop.step${n}`))
    expect(claudeAiSetupHref('claude-desktop')).toBe(CLAUDE_AI_ADD_CONNECTOR_URL)
    expect(connectTarget('claude-desktop')).toBe(CLAUDE_AI_ADD_CONNECTOR_URL)
    expect(connectTarget('claude-desktop', true)).toBe(CLAUDE_PLUGIN_LISTING_URL)
  })

  it('/automate’s main button still opens the listing', async () => {
    await render(<ConnectCta client="claude-desktop" label="Connect" copiedLabel="Copied" surface="automate_hub" listing />)
    expect(links()).toEqual([CLAUDE_PLUGIN_LISTING_URL])
  })

  it('/socials/all-at-once’s button still opens the connector form', async () => {
    await render(<ConnectCta client="claude-desktop" label="Connect" copiedLabel="Copied" surface="socials_all_at_once" />)
    expect(links()).toEqual([CLAUDE_AI_ADD_CONNECTOR_URL])
  })

  it.each(['en', 'es'] as const)('/automate’s setup cards still open the connector form (%s)', async (locale) => {
    const leaf = { platform: 'linkedin', platformName: 'LinkedIn', ctaLabel: 'Connect', copiedLabel: 'Copied' }
    for (const props of [{}, { leaf }]) {
      await render(<HeroConnect client="claude-desktop" locale={locale} surface="automate_leaf" {...props} />)
      expect(links()).toContain(CLAUDE_AI_ADD_CONNECTOR_URL)
      expect(links()).not.toContain(CLAUDE_PLUGIN_LISTING_URL)
      expect(host.textContent).toContain(ANTWORK_MCP_URL)
    }
  })
})
