import fs from 'fs'
import path from 'path'
import {
  AUTOMATION_LEAF_PAGES,
  AUTOMATION_MATRIX,
  CLIENT_ANGLE,
  FREE_FAQ_HELD_OUT,
  automationClients,
  automationSlug,
  clientFromSlug,
  freePlanFaq,
  PLATFORM_ANGLE,
  getClientFacts,
  getPlatformFacts,
  hasAutomationLeafPage,
  hasFreePlanFaq,
  isAutomationPair,
} from '@/lib/automation-pages'
import { PAID_PLANS, PLANS } from '@/lib/billing/entitlements'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import { PERPLEXITY_PLUGIN_DOWNLOAD_PATH, PERPLEXITY_PLUGIN_GITHUB_URL } from '@/lib/perplexity-plugin'
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs'
import { ANTWORK_MCP_NAME, ANTWORK_MCP_URL, CHATGPT_APP_URL, CURSOR_CLOUD_CLIENT_NAME, INSTALL_GRID_CLIENTS, MCP_CLIENTS, matchMcpClient } from '@/lib/mcp-install'

const LOCALES = ['en', 'es'] as const

describe('/automate/<client>/<platform> content', () => {
  it('has locale-complete content for every declared pair', () => {
    // A pair reaching generateStaticParams without both locales renders a page
    // that throws at build time, not a page in English. The bilingual rule for
    // public routes has to hold before the route exists, not after.
    for (const { client, platform } of AUTOMATION_MATRIX) {
      for (const locale of LOCALES) {
        expect(CLIENT_ANGLE[client]?.[locale]).toBeDefined()
        expect(PLATFORM_ANGLE[platform]?.[locale]).toBeDefined()
      }
    }
  })

  it('only declares pairs whose client actually exists', () => {
    const known = new Set(MCP_CLIENTS.map((c) => c.id))
    for (const { client } of AUTOMATION_MATRIX) {
      expect(known.has(client)).toBe(true)
    }
  })

  it('rejects pairs that were never declared', () => {
    expect(isAutomationPair('openclaw', 'linkedin')).toBe(true)
    expect(isAutomationPair('cursor', 'linkedin')).toBe(true)
    // The matrix is the full cross product now, so the only pairs left to
    // reject are ones outside it entirely: a client we do not document and a
    // platform we do not post to.
    expect(isAutomationPair('copilot', 'linkedin')).toBe(false)
    expect(isAutomationPair('openclaw', 'mastodon')).toBe(true)
    expect(isAutomationPair('openclaw', 'myspace')).toBe(false)
    expect(isAutomationPair('copilot', 'myspace')).toBe(false)
  })
})

describe('numbers are derived, never typed', () => {
  // The reason this test exists: the character-limit table was hand-written in
  // three skill files and published TikTok as 4000 when the enforced cap is
  // 2200. Anything a reader could act on has to come from platform-rules.json,
  // which is what the publishers validate against.
  it('reports the same text limit the server enforces', () => {
    for (const { platform } of AUTOMATION_MATRIX) {
      expect(getPlatformFacts(platform).textLimit).toBe(PLATFORM_TEXT_LIMITS[platform])
    }
  })

  it.each([
    ['leaf', 'src/app/[locale]/(public)/automate/[client]/[platform]/page.tsx'],
    // The hub renders each platform's lede and could just as easily grow a
    // "3,000 characters" of its own.
    ['hub', 'src/app/[locale]/(public)/automate/[client]/page.tsx'],
  ])('does not hardcode a limit or media size in the %s page source', (_name, route) => {
    const page = fs.readFileSync(path.join(process.cwd(), route), 'utf8')
    // Every enforced limit, in both the bare and thousands-separated forms a
    // human would actually type. `3000` and `3,000` are the same mistake.
    const limits = Object.values(PLATFORM_TEXT_LIMITS)
    const forms = limits.flatMap((n) => [
      String(n),
      n.toLocaleString('en-US'),
      n.toLocaleString('es-ES'),
    ])
    const pattern = new RegExp(
      `(?<![\\d.])(${[...new Set(forms)].map((f) => f.replace('.', '\\.')).join('|')})(?![\\d.])`,
      'g'
    )
    expect(page.match(pattern) ?? []).toEqual([])
  })

  it('localises the derived media ceilings', () => {
    // Caught on the first render: the resolution/duration column was built with
    // hardcoded English ("up to 1920x1080 · 30 min max") and shipped untranslated
    // onto the Spanish page, which is exactly the English-only public content the
    // bilingual rule forbids. Derived strings need a locale as much as prose does.
    const en = getPlatformFacts('linkedin', 'en').media.map((m) => m.ceiling).join(' ')
    const es = getPlatformFacts('linkedin', 'es').media.map((m) => m.ceiling).join(' ')
    expect(en).toContain('up to')
    expect(es).not.toContain('up to')
    expect(es).toContain('hasta')
    expect(en).not.toContain('hasta')
  })

  it('publishes a duration ceiling at the precision the rule has', () => {
    // X caps video at 140 seconds. This rounded to whole minutes and published
    // "2 min max" — twenty seconds short, in the understating direction, which
    // is the one that makes a writer trim a clip that would have been accepted.
    //
    // Read from the rules rather than asserting "2 min 20s", so the day X
    // changes its cap this still checks the right thing.
    const seconds = getPlatformSpecs('x')?.mediaTypes.video?.maxDurationSeconds
    expect(seconds).toBeDefined()
    expect(seconds! % 60).not.toBe(0) // the case the rounding destroyed

    const ceiling = getPlatformFacts('x').media.find((m) => m.type === 'video')!.ceiling
    expect(ceiling).toContain(`${Math.floor(seconds! / 60)} min ${seconds! % 60}s`)
  })

  it('leaves whole-minute ceilings alone', () => {
    // The fix must not turn "3 min" into "3 min 0s" on the seven platforms
    // whose caps are already round.
    for (const platform of ['youtube', 'linkedin', 'threads', 'tiktok'] as const) {
      const seconds = getPlatformSpecs(platform)?.mediaTypes.video?.maxDurationSeconds
      expect(seconds! % 60).toBe(0)
      const ceiling = getPlatformFacts(platform).media.find((m) => m.type === 'video')!.ceiling
      expect(ceiling).toContain(`${seconds! / 60} min`)
      expect(ceiling).not.toContain('0s')
    }
  })

  it('builds a media table from the rules file', () => {
    const facts = getPlatformFacts('linkedin')
    const types = facts.media.map((m) => m.type)
    // LinkedIn is the only supported platform that takes a document.
    expect(types).toContain('document')
    expect(facts.canMixImageAndVideo).toBe(false)
    expect(facts.canMixDocumentWithMedia).toBe(false)
    expect(facts.maxTotalItems).toBeGreaterThan(0)
  })
})

describe('every page earns its own existence', () => {
  // The failure mode these pages invite is 128 URLs that differ by a
  // find-and-replace of the platform name. A page with nothing platform-specific
  // to say should not ship.
  it('gives each platform at least three facts unique to it', () => {
    for (const { platform } of AUTOMATION_MATRIX) {
      for (const locale of LOCALES) {
        expect(PLATFORM_ANGLE[platform][locale].only.length).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('does not reuse the same body copy across two platforms', () => {
    const seen = new Map<string, string>()
    for (const platform of Object.keys(PLATFORM_ANGLE)) {
      for (const locale of LOCALES) {
        for (const item of PLATFORM_ANGLE[platform][locale].only) {
          const key = `${locale}:${item.body}`
          const prior = seen.get(key)
          expect(prior ?? platform).toBe(platform)
          seen.set(key, platform)
        }
      }
    }
  })

  it('shapes the example prompts around the platform', () => {
    for (const { platform } of AUTOMATION_MATRIX) {
      const facts = getPlatformFacts(platform)
      for (const locale of LOCALES) {
        const prompts = PLATFORM_ANGLE[platform][locale].prompts
        expect(prompts.length).toBeGreaterThanOrEqual(3)
        // At least one prompt has to name the platform, or it is generic copy
        // that would read identically on any other page.
        expect(
          prompts.some((p) => p.toLowerCase().includes(facts.displayName.toLowerCase()))
        ).toBe(true)
      }
    }
  })
})

describe('install instructions come from the client registry', () => {
  it('uses the same command the docs page shows', () => {
    const facts = getClientFacts('openclaw')
    const meta = MCP_CLIENTS.find((c) => c.id === 'openclaw')!
    expect(meta.install.kind).toBe('command')
    if (meta.install.kind === 'command') {
      expect(facts.install).toBe(meta.install.command)
    }
  })

  it('never presents an API key, because there is not one', () => {
    // The wedge against every other social MCP server is that connecting does
    // not involve pasting a key into a URL. If that ever stops being true the
    // copy on these pages is wrong.
    for (const { client } of AUTOMATION_MATRIX) {
      expect(getClientFacts(client).install.toLowerCase()).not.toContain('api_key')
      expect(getClientFacts(client).install.toLowerCase()).not.toContain('apikey')
    }
  })
})

describe('Hermes Agent', () => {
  // One hub, built from Hermes's docs, and nothing more until the flow has
  // been run end to end: no leaf pages and no in-app install card.
  it('has a hub at /automate/hermes in both locales', () => {
    expect(automationClients()).toContain('hermes')
    expect(automationSlug('hermes')).toBe('hermes')
    for (const locale of LOCALES) {
      const angle = CLIENT_ANGLE.hermes[locale]
      expect(angle.lede.length).toBeGreaterThan(0)
      expect(angle.steps).toHaveLength(3)
      expect(angle.faq?.length).toBeGreaterThan(0)
    }
  })

  it('has no leaf pages', () => {
    expect(AUTOMATION_LEAF_PAGES.filter((p) => p.client === 'hermes')).toEqual([])
  })

  it('installs with OAuth over the shared server URL, and is not offered as a card', () => {
    expect(getClientFacts('hermes').install).toBe(
      `hermes mcp add ${ANTWORK_MCP_NAME} --url ${ANTWORK_MCP_URL} --auth oauth`
    )
    expect(INSTALL_GRID_CLIENTS.map((c) => c.id)).not.toContain('hermes')
  })

  it('has no em dashes in its copy', () => {
    expect(JSON.stringify(CLIENT_ANGLE.hermes)).not.toContain('\u2014')
  })
})

describe('Grok', () => {
  // One hub, built from xAI's docs (docs.x.ai/grok/connectors), and nothing
  // more until the flow has been run end to end: no leaf pages and no in-app
  // install card.
  it('has a hub at /automate/grok in both locales', () => {
    expect(automationClients()).toContain('grok')
    expect(automationSlug('grok')).toBe('grok')
    for (const locale of LOCALES) {
      const angle = CLIENT_ANGLE.grok[locale]
      expect(angle.lede.length).toBeGreaterThan(0)
      expect(angle.steps).toHaveLength(3)
      expect(angle.faq?.length).toBeGreaterThan(0)
    }
  })

  it('has no leaf pages', () => {
    expect(AUTOMATION_LEAF_PAGES.filter((p) => p.client === 'grok')).toEqual([])
  })

  it('opens grok.com/connectors with the shared server URL to paste, and is not offered as a card', () => {
    const meta = MCP_CLIENTS.find((c) => c.id === 'grok')!
    expect(meta.install).toMatchObject({
      kind: 'deeplink-copy',
      deeplinkUrl: 'https://grok.com/connectors',
      clipboardValue: ANTWORK_MCP_URL,
    })
    expect(getClientFacts('grok').install).toBe(ANTWORK_MCP_URL)
    expect(INSTALL_GRID_CLIENTS.map((c) => c.id)).not.toContain('grok')
  })

  it('has no em dashes in its copy', () => {
    expect(JSON.stringify(CLIENT_ANGLE.grok)).not.toContain('\u2014')
  })
})

describe('Meta Muse', () => {
  // One hub, built from third-party guides (Meta publishes no connector docs),
  // and nothing more until the flow has been run end to end: no leaf pages and
  // no in-app install card.
  it('has a hub at /automate/muse in both locales', () => {
    expect(automationClients()).toContain('muse')
    expect(automationSlug('muse')).toBe('muse')
    for (const locale of LOCALES) {
      const angle = CLIENT_ANGLE.muse[locale]
      expect(angle.lede.length).toBeGreaterThan(0)
      expect(angle.steps).toHaveLength(3)
      expect(angle.faq?.length).toBeGreaterThan(0)
    }
  })

  it('has no leaf pages', () => {
    expect(AUTOMATION_LEAF_PAGES.filter((p) => p.client === 'muse')).toEqual([])
  })

  it('copies the shared server URL, and is not offered as a card', () => {
    const meta = MCP_CLIENTS.find((c) => c.id === 'muse')!
    expect(meta.install).toMatchObject({ kind: 'paste-url', url: ANTWORK_MCP_URL })
    expect(getClientFacts('muse').install).toBe(ANTWORK_MCP_URL)
    expect(INSTALL_GRID_CLIENTS.map((c) => c.id)).not.toContain('muse')
  })

  it('has no em dashes in its copy', () => {
    expect(JSON.stringify(CLIENT_ANGLE.muse)).not.toContain('—')
  })
})

describe('Grok Bot', () => {
  // Run end to end on 2026-10-24 (a custom connector by URL) and 2026-10-29
  // (from its own catalog, as "antwork-skills"). It signs in through Cursor's
  // cloud-agent callback and registers as "Cursor".
  it('has a hub at /automate/grok-bot in both locales', () => {
    expect(automationClients()).toContain('grok-bot')
    expect(automationSlug('grok-bot')).toBe('grok-bot')
    for (const locale of LOCALES) {
      const angle = CLIENT_ANGLE['grok-bot'][locale]
      expect(angle.steps).toHaveLength(3)
      expect(angle.faq?.length).toBeGreaterThan(0)
    }
  })

  it('has no leaf pages and is not offered as a card', () => {
    expect(AUTOMATION_LEAF_PAGES.filter((p) => p.client === 'grok-bot')).toEqual([])
    expect(getClientFacts('grok-bot').install).toBe(ANTWORK_MCP_URL)
    expect(INSTALL_GRID_CLIENTS.map((c) => c.id)).not.toContain('grok-bot')
  })

  it('tells Grok apart from Grok Bot on both pages', () => {
    expect(JSON.stringify(CLIENT_ANGLE.grok.en.faq)).toContain('Grok Bot')
    expect(JSON.stringify(CLIENT_ANGLE['grok-bot'].en.faq)).toContain('grok.com')
  })

  it('names both apps on the cloud-callback consent screen instead of matching one', () => {
    expect(matchMcpClient(CURSOR_CLOUD_CLIENT_NAME)).toBeUndefined()
    expect(matchMcpClient('Cursor')?.id).toBe('cursor')
  })

  it('has no em dashes in its copy', () => {
    expect(JSON.stringify(CLIENT_ANGLE['grok-bot'])).not.toContain('—')
  })
})

describe('OpenAI dots', () => {
  // A dot uses the plugins installed in ChatGPT, so it takes Antwork's
  // official ChatGPT plugin: the hub is the agent template, not a page of its own.
  it('has a hub at /automate/openai-dots, set up through the ChatGPT plugin', () => {
    expect(automationClients()).toContain('openai-dots')
    expect(automationSlug('openai-dots')).toBe('openai-dots')
    expect(MCP_CLIENTS.find((c) => c.id === 'openai-dots')?.install).toMatchObject({ kind: 'deeplink', url: CHATGPT_APP_URL })
    for (const locale of LOCALES) {
      const angle = CLIENT_ANGLE['openai-dots'][locale]
      expect(angle.setupMessages).toBe('aiNative.mcpInstall.openaiDots')
      expect(angle.faq?.length).toBeGreaterThan(0)
      expect(JSON.stringify(angle)).not.toContain('—')
    }
  })

  it('has no leaf pages, no install card, and is never matched as a registering app', () => {
    expect(AUTOMATION_LEAF_PAGES.filter((p) => p.client === 'openai-dots')).toEqual([])
    expect(INSTALL_GRID_CLIENTS.map((c) => c.id)).not.toContain('openai-dots')
    expect(matchMcpClient('OpenAI dots')?.id).toBe('openai-dots')
    expect(matchMcpClient('ChatGPT')?.id).toBe('chatgpt')
    expect(matchMcpClient('openai-mcp')?.id).not.toBe('openai-dots')
  })
})

describe('Claude Duet', () => {
  // Anthropic's agent (research preview 2026-10-21). It uses the connected apps
  // of the Claude account, so the setup is claude.ai's custom connector. Not
  // run end to end by us.
  it('has a hub at /automate/claude-duet in both locales', () => {
    expect(automationClients()).toContain('claude-duet')
    expect(automationSlug('claude-duet')).toBe('claude-duet')
    for (const locale of LOCALES) {
      const angle = CLIENT_ANGLE['claude-duet'][locale]
      expect(angle.steps).toHaveLength(3)
      expect(angle.prerequisite).toBeTruthy()
      expect(angle.faq?.length).toBeGreaterThan(0)
      expect(angle.seeAlso?.client).toBe('claude-desktop')
    }
  })

  it('is set up as a claude.ai connector, with no leaf pages and no card', () => {
    expect(AUTOMATION_LEAF_PAGES.filter((p) => p.client === 'claude-duet')).toEqual([])
    expect(getClientFacts('claude-duet').install).toBe(ANTWORK_MCP_URL)
    expect(INSTALL_GRID_CLIENTS.map((c) => c.id)).not.toContain('claude-duet')
  })

  it('has no em dashes in its copy', () => {
    expect(JSON.stringify(CLIENT_ANGLE['claude-duet'])).not.toContain('—')
  })
})

describe('n8n and Make', () => {
  // Built from n8n's docs and node source and Make's MCP Client app docs
  // (2026-10-24); neither run end to end by us yet.
  const WORKFLOW_TOOLS = ['n8n', 'make'] as const

  it('have hubs in both locales, hidden from the install grid, with no leaves', () => {
    for (const client of WORKFLOW_TOOLS) {
      expect(automationClients()).toContain(client)
      expect(automationSlug(client)).toBe(client)
      expect(AUTOMATION_LEAF_PAGES.filter((p) => p.client === client)).toEqual([])
      expect(INSTALL_GRID_CLIENTS.map((c) => c.id)).not.toContain(client)
      expect(getClientFacts(client).install).toBe(ANTWORK_MCP_URL)
      expect(matchMcpClient(client === 'n8n' ? 'n8n' : 'Make')?.id).toBe(client)
      for (const locale of LOCALES) {
        const angle = CLIENT_ANGLE[client][locale]
        expect(angle.steps).toHaveLength(3)
        expect(angle.faq?.length).toBeGreaterThan(0)
      }
    }
  })

  it('state the draft-first rule in both locales', () => {
    for (const client of WORKFLOW_TOOLS) {
      expect(CLIENT_ANGLE[client].en.lede).toMatch(/drafts only; publishing stays your step in Antwork/)
      expect(CLIENT_ANGLE[client].es.lede).toMatch(/solo crean borradores; publicar sigue siendo un paso tuyo en Antwork/)
    }
  })

  it('have no em dashes in their copy', () => {
    for (const client of WORKFLOW_TOOLS) {
      expect(JSON.stringify(CLIENT_ANGLE[client])).not.toContain('—')
    }
  })

  describe('the n8n template', () => {
    const wf = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'public/templates/n8n/rss-to-antwork-drafts.json'), 'utf8')
    ) as {
      nodes: { name: string; type: string; typeVersion: number; parameters: Record<string, unknown> }[]
      connections: Record<string, Record<string, { node: string; type: string; index: number }[][]>>
    }
    const byType = (type: string) => wf.nodes.find((n) => n.type === type)

    it('is a well-formed n8n workflow: every connection names a node', () => {
      const names = new Set(wf.nodes.map((n) => n.name))
      expect(names.size).toBe(wf.nodes.length)
      for (const [from, outputs] of Object.entries(wf.connections)) {
        expect(names.has(from)).toBe(true)
        for (const targets of Object.values(outputs).flat()) {
          for (const target of targets) expect(names.has(target.node)).toBe(true)
        }
      }
    })

    it('wires RSS through the article into an AI Agent with Antwork as its MCP tool', () => {
      const trigger = byType('n8n-nodes-base.rssFeedReadTrigger')
      const agent = byType('@n8n/n8n-nodes-langchain.agent')
      const mcp = byType('@n8n/n8n-nodes-langchain.mcpClientTool')
      expect(trigger && agent && mcp).toBeTruthy()
      // Follow the main path from the trigger: it must reach the agent.
      const seen: string[] = []
      let at: string | undefined = trigger!.name
      while (at && !seen.includes(at)) {
        seen.push(at)
        at = wf.connections[at]?.main?.[0]?.[0]?.node
      }
      expect(seen).toContain(agent!.name)
      expect(wf.connections[mcp!.name].ai_tool[0][0]).toEqual({ node: agent!.name, type: 'ai_tool', index: 0 })
      expect(mcp!.parameters.endpointUrl).toBe('https://api.antwork.io/mcp')
      expect(mcp!.parameters.serverTransport).toBe('httpStreamable')
    })

    it('lets the agent only draft, and schedules only after a Slack approval', () => {
      const mcp = byType('@n8n/n8n-nodes-langchain.mcpClientTool')!
      expect(mcp.parameters.include).toBe('selected')
      const tools = mcp.parameters.includeTools as string[]
      expect(tools).toContain('create_post')
      expect(tools).not.toContain('schedule_post')
      expect(tools).not.toContain('publish_post')
      const agent = byType('@n8n/n8n-nodes-langchain.agent')!
      const system = (agent.parameters.options as { systemMessage: string }).systemMessage
      expect(system).toContain('get_post_context')
      expect(system).toContain('You cannot schedule or publish')

      const approval = wf.nodes.find((n) => n.type === 'n8n-nodes-base.slack' && n.parameters.operation === 'sendAndWait')!
      expect(approval).toBeTruthy()
      const gate = wf.connections[approval.name].main[0][0].node
      const approvedPath = wf.connections[gate].main[0][0].node
      const schedule = wf.nodes.find((n) => n.name === approvedPath)!
      expect(String(schedule.parameters.url)).toMatch(/^=https:\/\/antwork\.io\/api\/v1\/campaigns\/.+\/schedule$/)
      // The only call that sends anything sits behind the approval.
      const sends = wf.nodes.filter((n) => /\/(schedule|publish)$/.test(String(n.parameters.url ?? '')))
      expect(sends.map((n) => n.name)).toEqual([schedule.name])
    })

    it('is linked from the n8n hub', () => {
      expect(JSON.stringify(CLIENT_ANGLE.n8n.en.faq)).toContain('templates/n8n/rss-to-antwork-drafts.json')
      const hub = fs.readFileSync(path.join(process.cwd(), 'src/app/[locale]/(public)/automate/[client]/page.tsx'), 'utf8')
      expect(hub).toContain("n8n: '/templates/n8n/rss-to-antwork-drafts.json'")
    })
  })
})

describe('Perplexity, Mistral Vibe (Le Chat) and the Gemini app', () => {
  // Hubs built from the vendors' docs (2026-10-24, Gemini 2026-10-26) and
  // nothing more until each flow has been run end to end: no leaf pages and no
  // in-app install card.
  it.each([
    ['perplexity', 'perplexity', 'https://www.perplexity.ai/computer/plugins'],
    ['le-chat', 'le-chat', 'https://chat.mistral.ai/connections'],
    ['gemini-app', 'gemini', 'https://gemini.google.com/apps'],
  ] as const)('%s has a hub at /automate/%s that opens %s with the URL to paste', (client, slug, deeplinkUrl) => {
    expect(automationClients()).toContain(client)
    expect(automationSlug(client)).toBe(slug)
    for (const locale of LOCALES) {
      const angle = CLIENT_ANGLE[client][locale]
      expect(angle.lede.length).toBeGreaterThan(0)
      expect(angle.steps).toHaveLength(3)
      // Perplexity's listing names no plan, so its hub states no gate.
      if (client === 'perplexity') expect(angle.prerequisite).toBeUndefined()
      else expect(angle.prerequisite).toBeTruthy()
      expect(angle.faq?.length).toBeGreaterThan(0)
    }
    expect(AUTOMATION_LEAF_PAGES.filter((p) => p.client === client)).toEqual([])
    const meta = MCP_CLIENTS.find((c) => c.id === client)!
    expect(meta.install).toMatchObject({ kind: 'deeplink-copy', deeplinkUrl, clipboardValue: ANTWORK_MCP_URL })
    expect(getClientFacts(client).install).toBe(ANTWORK_MCP_URL)
    expect(INSTALL_GRID_CLIENTS.map((c) => c.id)).not.toContain(client)
    expect(JSON.stringify(CLIENT_ANGLE[client])).not.toContain('—')
  })

  it('names the consent screen for either Mistral registration name', () => {
    // DCR names are not known yet; Le Chat was renamed Vibe on 2026-08-12.
    for (const name of ['Mistral Vibe', 'Le Chat', 'Mistral AI', 'mistral']) {
      expect(matchMcpClient(name)?.id).toBe('le-chat')
    }
    expect(matchMcpClient('Perplexity')?.id).toBe('perplexity')
    expect(matchMcpClient('Perplexity Computer')?.id).toBe('perplexity')
    // The longer name still wins across aliases.
    expect(matchMcpClient('Claude Code')?.id).toBe('claude-code')
  })

  it('leads Perplexity with its listing, then the plugin (ZIP, GitHub import) and the connector', () => {
    for (const locale of LOCALES) {
      const angle = CLIENT_ANGLE.perplexity[locale]
      expect(angle.steps[1].title).toContain('Connect')
      // Nothing to download or paste on the main path.
      expect(JSON.stringify(angle.steps)).not.toMatch(/ZIP|Add custom|api\.antwork\.io/)
      const [zip, github, connector] = angle.otherPaths!.items
      expect(zip.link?.href).toBe(PERPLEXITY_PLUGIN_DOWNLOAD_PATH)
      // The upload path as Perplexity's menu names it.
      expect(zip.body).toMatch(/Add custom.*Upload plugin or skill.*Submit/)
      // Plugins with skills need a plan with Computer.
      expect(zip.body).toContain('Computer')
      expect(github.copy).toBe(PERPLEXITY_PLUGIN_GITHUB_URL)
      expect(github.body).toContain('Import plugin from GitHub')
      expect(connector.copy).toBe(ANTWORK_MCP_URL)
      // Custom connectors are the path the Free plan lacks.
      expect(connector.body).toContain('Free')
      // The searches it targets, in the title, the H1 and the FAQ.
      expect(angle.metaTitle).toMatch(/Perplexity/)
      expect(angle.metaTitle).toMatch(/MCP/)
      expect(angle.heroPrefix).toMatch(/MCP/)
      const questions = angle.faq!.map((f) => f.question).join(' ')
      expect(questions).toMatch(/MCP/)
      expect(questions).toMatch(/plugin/)
    }
    expect(PERPLEXITY_PLUGIN_GITHUB_URL).toBe('https://github.com/polynode-co/antwork-skills/tree/main/perplexity/antwork')
  })

  it('tells Le Chat readers it is now Vibe', () => {
    expect(CLIENT_ANGLE['le-chat'].en.lede).toContain('Le Chat')
    expect(CLIENT_ANGLE['le-chat'].es.lede).toContain('Le Chat')
  })
})

describe('the Gemini app hub', () => {
  it('is served at /automate/gemini, not under its id', () => {
    expect(automationSlug('gemini-app')).toBe('gemini')
    expect(clientFromSlug('gemini')).toBe('gemini-app')
    expect(clientFromSlug('gemini-app')).toBeNull()
    // Gemini CLI keeps its own id and URL.
    expect(automationSlug('gemini-cli')).toBe('gemini-cli')
    expect(clientFromSlug('gemini-cli')).toBe('gemini-cli')
  })

  it('states only what Google documents, and no plan', () => {
    for (const locale of LOCALES) {
      const prerequisite = CLIENT_ANGLE['gemini-app'][locale].prerequisite ?? ''
      expect(prerequisite).toMatch(/18/)
      expect(prerequisite).toMatch(/Keep Activity/)
      expect(prerequisite).not.toMatch(/AI Pro|Ultra/)
    }
    expect(CLIENT_ANGLE['gemini-app'].en.prerequisite).toContain('Google may limit availability by country and plan')
  })
})

describe('Antigravity CLI and Gemini CLI', () => {
  it('each have a hub, Antigravity among the coding sources', () => {
    expect(automationClients()).toEqual(expect.arrayContaining(['antigravity', 'gemini-cli']))
    expect(MCP_CLIENTS.find((c) => c.id === 'antigravity')?.sourceKind).toBe('coding')
    for (const locale of LOCALES) {
      expect(CLIENT_ANGLE.antigravity[locale].lede.length).toBeGreaterThan(0)
      expect(JSON.stringify(CLIENT_ANGLE.antigravity[locale])).not.toContain('—')
      expect(JSON.stringify(CLIENT_ANGLE['gemini-cli'][locale])).not.toContain('—')
    }
  })

  it('link to each other', () => {
    for (const locale of LOCALES) {
      expect(CLIENT_ANGLE['gemini-cli'][locale].seeAlso?.client).toBe('antigravity')
      expect(CLIENT_ANGLE.antigravity[locale].seeAlso?.client).toBe('gemini-cli')
    }
  })

  it('keeps the verified Antigravity flow and narrows Gemini CLI to the users it still serves', () => {
    const agy = JSON.stringify(CLIENT_ANGLE.antigravity.en)
    expect(agy).toContain('Unauthorized [Auth Needed]')
    expect(agy).toContain('Authenticate')
    expect(agy).toContain('Workspace')
    const gemini = CLIENT_ANGLE['gemini-cli'].en
    expect(gemini.lede).not.toMatch(/agy mcp add/)
    expect(gemini.prerequisite).toMatch(/API key/)
    expect(JSON.stringify(gemini.steps)).toContain('/mcp auth antwork')
  })
})

describe('"Is it free?" on the AI x network leaves', () => {
  it('holds out only real leaves', () => {
    for (const key of FREE_FAQ_HELD_OUT) {
      const [locale, pair] = key.split(':')
      const [client, platform] = pair.split('/')
      expect(LOCALES).toContain(locale)
      expect(hasAutomationLeafPage(client, platform)).toBe(true)
    }
  })

  it('is on every other leaf, in both locales, and on no held-out one', () => {
    for (const { client, platform } of AUTOMATION_LEAF_PAGES) {
      for (const locale of LOCALES) {
        expect(hasFreePlanFaq(client, platform, locale)).toBe(!FREE_FAQ_HELD_OUT.has(`${locale}:${client}/${platform}`))
      }
    }
    expect(hasFreePlanFaq('claude-desktop', 'youtube', 'en')).toBe(false)
    expect(hasFreePlanFaq('claude-desktop', 'youtube', 'es')).toBe(true)
    expect(hasFreePlanFaq('openclaw', 'linkedin', 'en')).toBe(false)
  })

  it('reads its figures from the plan table', () => {
    const en = freePlanFaq('en', 'Claude')
    expect(en.question).toBe('Is it free?')
    expect(en.answer).toBe(en.lead + en.linkText + en.tail)
    expect(en.answer).toContain(`${PLANS.free.accounts} connected social accounts`)
    expect(en.answer).toContain(`${PLANS.free.postsPerMonth} posts a month`)
    expect(en.answer).toContain(`$${PLANS.builder.monthlyUsd} a month for ${PLANS.builder.accounts} accounts`)
    expect(en.answer).toContain(`${PLANS.trialDays}-day trial`)

    const es = freePlanFaq('es', 'Claude')
    expect(es.question).toBe('¿Es gratis?')
    expect(es.answer).toBe(es.lead + es.linkText + es.tail)
    expect(es.answer).toContain(`${PLANS.free.accounts} cuentas sociales conectadas`)
    expect(es.answer).toContain(`${PLANS.free.postsPerMonth} publicaciones al mes`)
    expect(es.answer).toContain(`${PLANS.builder.monthlyUsd} $ al mes por ${PLANS.builder.accounts} cuentas`)
    expect(es.answer).toContain(`prueba de ${PLANS.trialDays} días`)
  })

  it('says only what every paid plan adds over Free', () => {
    // The answer says the paid plans add unlimited posts, analytics and
    // comments; a plan that dropped one of those would make it wrong.
    expect(PLANS.free.postsPerMonth).not.toBeNull()
    expect(PLANS.free.analytics).toBe(false)
    expect(PLANS.free.comments).toBe(false)
    for (const plan of PAID_PLANS) {
      expect(PLANS[plan].postsPerMonth).toBeNull()
      expect(PLANS[plan].analytics).toBe(true)
      expect(PLANS[plan].comments).toBe(true)
    }
  })
})
