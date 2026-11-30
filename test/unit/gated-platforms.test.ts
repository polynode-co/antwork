/**
 * The platform gate (src/lib/platforms/gated.ts): a platform that works end to
 * end but is not launched is offered to allowlisted testers and never named to
 * anyone else. Google Business Profile and Slack went through it; the gate is
 * empty now and stays for the next one.
 *
 * The mechanism is tested with Bluesky gated by a mocked rules file, so it
 * cannot rot while nothing real is behind it.
 */
const authUsers: Record<string, { email?: string }> = {
  tester: { email: 'tester-1@example.com' },
  stranger: { email: 'someone@example.com' },
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminAuth: () => ({
    getUser: async (uid: string) => {
      if (!(uid in authUsers)) throw new Error('auth/user-not-found')
      return authUsers[uid]
    },
  }),
  getAdminDb: () => ({}),
}))
jest.mock('@/lib/workspaces/agent-workspace-reads', () => ({
  workspaceSocialAccountsForAgent: jest.fn(async () => []),
}))

beforeAll(() => {
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.APP_URL = 'https://antwork.io'
})

type Modules = {
  gated: typeof import('@/lib/platforms/gated')
  server: typeof import('@/lib/platforms/gated-server')
  clientLinks: typeof import('@/lib/client-links/platforms')
  connectLinks: typeof import('@/lib/connections/connect-links')
  apiPlatforms: typeof import('@/lib/api-v1/platforms')
  access: typeof import('@/lib/access/user-access')
}

/** The modules that read the gate, loaded against the rules file with `gatedPlatforms` set to `gate`. */
function withGate(gate: string[] | null): Modules {
  let modules!: Modules
  jest.isolateModules(() => {
    if (gate) {
      jest.doMock('@/lib/platforms/common/platform-rules.json', () => ({
        ...jest.requireActual('@/lib/platforms/common/platform-rules.json'),
        gatedPlatforms: gate,
      }))
    }
    modules = {
      gated: require('@/lib/platforms/gated'),
      server: require('@/lib/platforms/gated-server'),
      clientLinks: require('@/lib/client-links/platforms'),
      connectLinks: require('@/lib/connections/connect-links'),
      apiPlatforms: require('@/lib/api-v1/platforms'),
      access: require('@/lib/access/user-access'),
    }
  })
  jest.dontMock('@/lib/platforms/common/platform-rules.json')
  return modules
}

describe('launched: nothing is gated', () => {
  const { gated, clientLinks, connectLinks, apiPlatforms } = withGate(null)

  it('holds no platform, so Google Business Profile and Slack are public', () => {
    expect(gated.GATED_PLATFORMS).toEqual([])
    expect(gated.PUBLIC_PLATFORMS).toContain('google_business')
    expect(gated.PUBLIC_PLATFORMS).toContain('slack')
    expect(gated.PUBLIC_PLATFORMS).toHaveLength(14)
    expect(gated.canUsePlatform('google_business', null)).toBe(true)
  })

  it('offers Google Business Profile everywhere: client links, connect links, GET /api/v1/platforms', async () => {
    expect(clientLinks.isClientConnectPlatform('google_business')).toBe(true)
    const links = await connectLinks.buildConnectLinks('stranger', 'ws1')
    expect(links.urls.google_business).toMatch(/^https:\/\/antwork\.io\/connect\/google_business\?/)
    expect(links.requirements.google_business).toContain('Google Business Profile')
    expect(apiPlatforms.publicPlatforms().map((p) => p.id)).toContain('google_business')
  })

  it('offers Slack to everyone: connect links, GET /api/v1/platforms', async () => {
    expect(gated.canUsePlatform('slack', { gatedPlatforms: [] })).toBe(true)
    const links = await connectLinks.buildConnectLinks('stranger', 'ws1')
    expect(links.urls.slack).toMatch(/^https:\/\/antwork\.io\/connect\/slack\?/)
    expect(links.requirements.slack).toContain('Slack workspace')
    expect(apiPlatforms.publicPlatforms().map((p) => p.id)).toContain('slack')
  })
})

describe('the mechanism, with Bluesky gated', () => {
  const { gated, server, clientLinks, connectLinks, apiPlatforms, access } = withGate(['bluesky'])

  it('takes the gated platform out of every public list', () => {
    expect(gated.GATED_PLATFORMS).toEqual(['bluesky'])
    expect(gated.PUBLIC_PLATFORMS).not.toContain('bluesky')
    // Fourteen live networks, less Bluesky.
    expect(gated.PUBLIC_PLATFORMS).toHaveLength(13)
  })

  it('lets the allowlisted emails and account ids through, case-insensitively, on the server', () => {
    const canUse = server.canUsePlatformForUser
    expect(canUse('bluesky', { uid: 'x', email: 'Gated-Tester@example.test' })).toBe(true)
    expect(canUse('bluesky', { uid: 'x', email: 'tester-1@example.com' })).toBe(true)
    // an allow-listed account, by id (scope-review.ts)
    expect(canUse('bluesky', { uid: 'TestUid010000000000000000000' })).toBe(true)
    expect(canUse('bluesky', { uid: 'x', email: 'someone@example.com' })).toBe(false)
    expect(canUse('bluesky', null)).toBe(false)
    expect(canUse('linkedin', null)).toBe(true)
  })

  it('hands the browser the outcome as a flag, and the browser reads only that', () => {
    expect(access.accessFlagsFor({ uid: 'x', email: 'Tester-1@example.com' }).gatedPlatforms).toEqual(['bluesky'])
    expect(access.accessFlagsFor({ uid: 'x', email: 'someone@example.com' }).gatedPlatforms).toEqual([])
    expect(gated.canUsePlatform('bluesky', { gatedPlatforms: ['bluesky'] })).toBe(true)
    expect(gated.canUsePlatform('bluesky', { gatedPlatforms: [] })).toBe(false)
    expect(gated.canUsePlatform('bluesky', null)).toBe(false)
    expect(gated.canUsePlatform('linkedin', null)).toBe(true)
  })

  it('reads the email from Firebase Auth on the server, and never lets a client link through', async () => {
    expect(await server.canUsePlatformById('bluesky', 'tester')).toBe(true)
    expect(await server.canUsePlatformById('bluesky', 'stranger')).toBe(false)
    expect(await server.canUsePlatformById('bluesky', 'unknown')).toBe(false)
    expect(await server.canUsePlatformById('bluesky', 'client:link1')).toBe(false)
    expect(await server.canUsePlatformById('x', 'stranger')).toBe(true)
  })

  it('is never offered on a client link', () => {
    expect(clientLinks.CLIENT_CONNECT_PLATFORMS).not.toContain('bluesky')
    expect(clientLinks.isClientConnectPlatform('bluesky')).toBe(false)
  })

  it('is left out of GET /api/v1/platforms, which answers everyone the same', () => {
    expect(apiPlatforms.publicPlatforms().map((p) => p.id)).not.toContain('bluesky')
  })

  it('gives a tester the connect link and its requirement', async () => {
    const links = await connectLinks.buildConnectLinks('tester', 'ws1')
    expect(links.urls.bluesky).toMatch(/^https:\/\/antwork\.io\/connect\/bluesky\?/)
    expect(links.requirements.bluesky).toContain('app password')
    expect(links.notConnected).toContain('bluesky')
  })

  it('never names it to anyone else, not even as coming soon', async () => {
    const links = await connectLinks.buildConnectLinks('stranger', 'ws1')
    expect(JSON.stringify({ ...links, accounts: [] })).not.toContain('bluesky')
  })
})

describe('Connections "Add a network"', () => {
  // Source checks, as account-count-scope.test.ts does for the same panel.
  const { readFileSync } = jest.requireActual('fs') as typeof import('fs')
  const TAB = readFileSync('src/components/workspace/socials-tab.tsx', 'utf8')
  const PANEL = readFileSync('src/components/connections/add-network-panel.tsx', 'utf8')

  it('offers the panel only the networks this user may use, and selects among them', () => {
    expect(TAB).toContain('PLATFORM_ORDER.filter((platform) => canUsePlatform(platform, access))')
    expect(TAB).toContain('platforms={offeredPlatforms}')
    expect(TAB).toContain('offeredPlatforms.includes(pickedPlatform)')
  })

  it('lists and counts those networks, so a gated one is absent, not "coming soon"', () => {
    expect(PANEL).toContain("placeholder={t('search', { count: platforms.length })}")
    expect(PANEL).toMatch(/\? platforms\.filter\(/)
    expect(PANEL).not.toMatch(/PLATFORM_ORDER\.(filter|length)/)
  })

  it('has the Google Business Profile before-you-connect guide in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(readFileSync(`src/messages/${locale}.json`, 'utf8'))
      const guide = messages.socials.networkGuide.google_business
      for (const key of ['need', 'needBody', 'step1Title', 'step1Body', 'step2Title', 'step2Body', 'step3Title', 'step3Body']) {
        expect(guide[key]).toBeTruthy()
        expect(guide[key]).not.toContain('—')
      }
    }
  })
})

describe('public pages', () => {
  // Every public count and list goes through PUBLIC_PLATFORMS; reading the
  // rules file's keys directly would announce a gated platform.
  it('never count the rules file directly', () => {
    const { execSync } = jest.requireActual('child_process') as typeof import('child_process')
    const hits = execSync(
      "grep -rlE 'Object\\.(keys|entries)\\(PLATFORM_TEXT_LIMITS\\)' 'src/app/[locale]/(public)' src/components || true",
      { encoding: 'utf8' }
    ).trim()
    expect(hits).toBe('')
  })
})
