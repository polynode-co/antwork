/**
 * Per-client MCP install helpers.
 *
 * Goal: turn the manual "open settings, paste URL" dance into one click where the
 * client supports a custom URL scheme (Cursor, VS Code) and into one copy where it
 * doesn't (Claude Desktop, ChatGPT, etc).
 *
 * String fields are i18n keys (under `aiNative.mcpInstall.<id>.*`), not literal copy —
 * the install-instructions component translates them at render time. This keeps the
 * installer data file free of locale-specific text while letting both EN and ES users
 * follow the same install flow.
 */

import { CHATGPT_APP_LISTING_URL, CLAUDE_PLUGIN_LISTING_URL } from '@/lib/official-listings'

export const ANTWORK_MCP_URL =
  process.env.NEXT_PUBLIC_MCP_URL || 'https://api.antwork.io/mcp'

export const ANTWORK_MCP_NAME = 'antwork'

export type McpClientId =
  | 'claude-code'
  | 'claude-desktop'
  | 'cursor'
  | 'chatgpt'
  | 'vscode'
  | 'windsurf'
  | 'codex'
  | 'gemini-cli'
  | 'antigravity'
  | 'openclaw'
  | 'hermes'
  | 'grok'
  | 'muse'
  | 'grok-bot'
  | 'openai-dots'
  | 'claude-duet'
  | 'n8n'
  | 'make'
  | 'perplexity'
  | 'le-chat'
  | 'gemini-app'

export type InstallMethod =
  | { kind: 'deeplink'; url: string; labelKey: string }
  | {
      /** Opens the target URL in a new tab and writes `clipboardValue` to the
       *  clipboard on click. Each field is shown with its own copy button. */
      kind: 'deeplink-copy'
      deeplinkUrl: string
      labelKey: string
      clipboardValue: string
      fields: Array<{ value: string; labelKey: string }>
    }
  | { kind: 'command'; command: string; descriptionKey: string }
  | { kind: 'paste-config'; config: string; descriptionKey: string; settingsPath?: string }
  | { kind: 'paste-url'; url: string; descriptionKey: string }

/**
 * What kind of place a reader drives Antwork from. Groups the sources on
 * `/automate` and `/integrations`, so a new client lands in its group by
 * declaring this, not by someone editing either page. Sources that are not MCP
 * clients (Zapier, the messaging apps) declare it in `AUTOMATE_STANDALONE_SOURCES`.
 */
export type SourceKind = 'chat' | 'coding' | 'agent' | 'automation' | 'messaging'

export interface McpClientMeta {
  id: McpClientId
  /** Which group this client sits in on `/automate` and `/integrations`. */
  sourceKind: SourceKind
  name: string
  logo: string
  invert?: boolean
  /** Translation keys (under `aiNative.mcpInstall.<id>.stepN`) for the install steps.
   *  Keep to 2-4 short lines. */
  stepKeys: string[]
  /** The actual install affordance — deeplink, command, or paste. */
  install: InstallMethod
  /** 1-indexed step the install action visually attaches to. Default 1. */
  attachInstallAfterStep?: number
  /**
   * The client's official listing, as the signed-in app's main way in: a
   * button to the listing (on step 1) and the listing's own steps, with
   * `install` and its steps offered below as the second option. Only
   * `InstallInstructions` reads it. The public pages choose their own link
   * (`connectTarget`, `claudeAiSetupHref`) and keep reading `install`.
   */
  appListing?: { url: string; labelKey: string; stepKeys: string[] }
  /** Plan / feature gate the user must already have. Translation keys for label/detail
   *  (under `aiNative.mcpInstall.<id>.prereqLabel/prereqDetail`). */
  prerequisite?: { labelKey: string; detailKey: string; learnMoreUrl?: string }
  /** A public page with the full setup for this client, recorded on video.
   *  `media` is the same recording, played inline in the install modal. */
  walkthrough?: { href: string; labelKey: string; media?: WalkthroughMedia }
  /** Still supported, and still has its `/automate` page, but not offered as a
   *  card. Windsurf left the grid on 2026-09-26, when Codex took its place. */
  hideFromInstallGrid?: boolean
  /** Extra names matched only exactly, case-insensitively, never as a
   *  substring: a registration name too generic to look for inside other
   *  names (the Gemini app registers as "Google"). */
  exactMatchNames?: string[]
  /** Keep this client out of the substring pass altogether, so it is matched
   *  only by an exact `name`, `matchNames` or `exactMatchNames` entry. For a
   *  name that is an ordinary word inside other apps' names ("Make" in
   *  "Makerkit"). */
  exactOnly?: boolean
  /** Other names the app may register with in dynamic client registration,
   *  matched like `name` by `matchMcpClient`. For an app whose registration
   *  name is not known yet, or that was renamed (Le Chat is now Vibe). */
  matchNames?: string[]
}

/** The file, poster and subtitle tracks of a recorded walkthrough. The hub page
 *  builds its full `WalkthroughVideo` on top of these, so both surfaces play
 *  the same upload. */
export interface WalkthroughMedia {
  file: string
  poster: string
  captions: Record<string, string>
  /** Seconds. */
  duration: number
  /** Width / height. Cropped to the recorded window, so wider than 16:9. */
  aspect?: number
}

/** The recording's screen, cropped out of its 1920x1080 stage below the drawn
 *  URL bar (it hid the top of the page, and the viewer has a real one). */
const WINDOW_ASPECT = 1750 / 906

export const CLAUDE_WALKTHROUGH: WalkthroughMedia = {
  file: 'claude-setup-2026-09-c.mp4',
  poster: '/automate/claude-setup-poster.jpg',
  captions: { en: '/automate/claude-setup.en.vtt', es: '/automate/claude-setup.es.vtt' },
  duration: 59,
  aspect: WINDOW_ASPECT,
}

const cursorConfig = JSON.stringify({ url: ANTWORK_MCP_URL })
// btoa works in both browser and modern Node — Buffer would break the client bundle.
const cursorDeeplink = `cursor://anysphere.cursor-deeplink/mcp/install?name=${ANTWORK_MCP_NAME}&config=${btoa(cursorConfig)}`

const vscodeConfig = JSON.stringify({
  name: ANTWORK_MCP_NAME,
  url: ANTWORK_MCP_URL,
  type: 'http',
})
const vscodeDeeplink = `vscode:mcp/install?${encodeURIComponent(vscodeConfig)}`

const PRODUCTION_MCP_URL = 'https://api.antwork.io/mcp'

/**
 * The name Antwork's connector gets in Claude, for the server at *mcpUrl*.
 * Production is "Antwork"; any other server (dev, a local agent) says which it
 * is, so someone with both added can tell them apart in Claude's list.
 */
export function claudeConnectorName(mcpUrl: string): string {
  if (mcpUrl === PRODUCTION_MCP_URL) return 'Antwork'
  let host = ''
  try {
    host = new URL(mcpUrl).hostname
  } catch {
    // error-reporting: log-only — a malformed NEXT_PUBLIC_MCP_URL is still not production.
  }
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ? 'Antwork local' : 'Antwork dev'
}

/** The connector name this build shows in its Claude setup steps and prefills in Claude's dialog. */
export const CLAUDE_CONNECTOR_NAME = claudeConnectorName(ANTWORK_MCP_URL)

/**
 * claude.ai's "Add custom connector" dialog, opened with the name and the
 * server URL already filled in (#3185): the person only presses Continue.
 * Claude reads them from `connectorName` and `connectorUrl` and shows a note
 * that the connector was suggested by an external link (checked on claude.ai,
 * 2026-11-20). The older guesses `&name=` / `&url=` were never read, and for a
 * while made claude.ai bounce the link to a dead end; do not bring them back.
 *
 * `modal=add-custom-connector` stays first and unchanged: it is the query item
 * claude.ai's iOS apple-app-site-association claims as a universal link, and
 * the extra items do not stop that match. Whether the mobile apps fill the
 * fields in is not something we have seen, so every entry point still copies
 * the URL on click and keeps its copy-paste steps.
 */
export function claudeAddConnectorUrl(name: string, mcpUrl: string): string {
  return `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(name)}&connectorUrl=${encodeURIComponent(mcpUrl)}`
}

/**
 * Every link to that dialog, built once, here. In the signed-in app it is the
 * second option, under the plugin page (`appListing`).
 */
export const CLAUDE_AI_ADD_CONNECTOR_URL = claudeAddConnectorUrl(CLAUDE_CONNECTOR_NAME, ANTWORK_MCP_URL)

// Antwork's official app in ChatGPT's app directory, under the name this
// module's readers already import. The URL itself lives with the other
// listings in `official-listings.ts`.
export const CHATGPT_APP_URL = CHATGPT_APP_LISTING_URL

const fullJsonConfig = JSON.stringify(
  {
    mcpServers: {
      [ANTWORK_MCP_NAME]: { url: ANTWORK_MCP_URL },
    },
  },
  null,
  2
)

export const MCP_CLIENTS: McpClientMeta[] = [
  {
    id: 'claude-desktop',
    sourceKind: 'chat',
    name: 'Claude',
    logo: '/claude-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.claudeDesktop.step1',
      'aiNative.mcpInstall.claudeDesktop.step2',
      'aiNative.mcpInstall.claudeDesktop.step3',
    ],
    install: {
      kind: 'deeplink-copy',
      deeplinkUrl: CLAUDE_AI_ADD_CONNECTOR_URL,
      labelKey: 'aiNative.mcpInstall.claudeDesktop.buttonLabel',
      // The dialog opens with both filled in. The fields below are the
      // fallback for where it opens empty (the mobile apps): the URL is what
      // goes on the clipboard since it's the long/painful value to retype.
      clipboardValue: ANTWORK_MCP_URL,
      fields: [
        { value: CLAUDE_CONNECTOR_NAME, labelKey: 'aiNative.mcpInstall.claudeDesktop.nameLabel' },
        { value: ANTWORK_MCP_URL, labelKey: 'aiNative.mcpInstall.claudeDesktop.urlLabel' },
      ],
    },
    attachInstallAfterStep: 1,
    appListing: {
      url: CLAUDE_PLUGIN_LISTING_URL,
      labelKey: 'aiNative.mcpInstall.claudeDesktop.buttonLabel',
      stepKeys: [
        'aiNative.mcpInstall.claudeListing.step1',
        'aiNative.mcpInstall.claudeListing.step2',
        'aiNative.mcpInstall.claudeListing.step3',
      ],
    },
    prerequisite: {
      labelKey: 'aiNative.mcpInstall.claudeDesktop.prereqLabel',
      detailKey: 'aiNative.mcpInstall.claudeDesktop.prereqDetail',
      learnMoreUrl: 'https://support.anthropic.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp',
    },
    walkthrough: {
      // The URL slug is `claude` (AUTOMATION_URL_SLUGS); this module cannot
      // import automation-pages, which imports it.
      href: '/automate/claude',
      labelKey: 'aiNative.mcpInstall.claudeDesktop.walkthrough',
      media: CLAUDE_WALKTHROUGH,
    },
  },
  {
    id: 'chatgpt',
    sourceKind: 'chat',
    name: 'ChatGPT',
    logo: '/mcp-clients/chatgpt-logo.png',
    invert: true,
    stepKeys: [
      'aiNative.mcpInstall.chatgpt.step1',
      'aiNative.mcpInstall.chatgpt.step2',
      'aiNative.mcpInstall.chatgpt.step3',
    ],
    install: {
      kind: 'deeplink',
      url: CHATGPT_APP_URL,
      labelKey: 'aiNative.mcpInstall.chatgpt.buttonLabel',
    },
    attachInstallAfterStep: 1,
  },
  {
    id: 'claude-code',
    sourceKind: 'coding',
    name: 'Claude Code',
    logo: '/claude-code-bot-icon.png',
    stepKeys: [
      'aiNative.mcpInstall.claudeCode.step1',
      'aiNative.mcpInstall.claudeCode.step2',
    ],
    install: {
      kind: 'command',
      command: `claude mcp add ${ANTWORK_MCP_NAME} --transport http ${ANTWORK_MCP_URL}`,
      descriptionKey: 'aiNative.mcpInstall.claudeCode.description',
    },
    prerequisite: {
      labelKey: 'aiNative.mcpInstall.claudeCode.prereqLabel',
      detailKey: 'aiNative.mcpInstall.claudeCode.prereqDetail',
      learnMoreUrl: 'https://docs.anthropic.com/en/docs/claude-code/overview',
    },
  },
  {
    id: 'codex',
    sourceKind: 'coding',
    name: 'Codex',
    logo: '/mcp-clients/codex-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.codex.step1',
      'aiNative.mcpInstall.codex.step2',
    ],
    install: {
      kind: 'command',
      // `add` only records the server; `login` runs the OAuth flow, and without
      // it the first tool call fails unauthenticated. The CLI, the IDE extension
      // and the desktop app all read ~/.codex/config.toml, so this one line
      // covers the three (developers.openai.com/codex/mcp, 2026-09-26).
      command: `codex mcp add ${ANTWORK_MCP_NAME} --url ${ANTWORK_MCP_URL} && codex mcp login ${ANTWORK_MCP_NAME}`,
      descriptionKey: 'aiNative.mcpInstall.codex.description',
    },
  },
  {
    id: 'openclaw',
    sourceKind: 'agent',
    name: 'OpenClaw',
    logo: '/openclaw-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.openclaw.step1',
      'aiNative.mcpInstall.openclaw.step2',
    ],
    install: {
      kind: 'command',
      command: `mcporter config add ${ANTWORK_MCP_NAME} --url ${ANTWORK_MCP_URL} --auth oauth`,
      descriptionKey: 'aiNative.mcpInstall.openclaw.description',
    },
  },
  {
    id: 'hermes',
    sourceKind: 'agent',
    name: 'Hermes Agent',
    logo: '/mcp-clients/hermes-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.hermes.step1',
      'aiNative.mcpInstall.hermes.step2',
    ],
    install: {
      kind: 'command',
      // `hermes mcp add <name> --url <url> --auth oauth` registers a remote
      // server; on first connect Hermes opens the browser and waits for the
      // OAuth callback on a loopback port, which our dynamic client
      // registration accepts. `hermes mcp login <name>` re-runs that flow.
      // Sources (2026-10-21):
      // hermes-agent.nousresearch.com/docs/reference/cli-commands
      // hermes-agent.nousresearch.com/docs/user-guide/features/mcp
      command: `hermes mcp add ${ANTWORK_MCP_NAME} --url ${ANTWORK_MCP_URL} --auth oauth`,
      descriptionKey: 'aiNative.mcpInstall.hermes.description',
    },
    // Built from Hermes's docs and not yet run end to end by us, so it gets
    // its /automate page but no install card until someone has connected
    // through it.
    hideFromInstallGrid: true,
  },
  {
    id: 'grok',
    sourceKind: 'chat',
    name: 'Grok',
    logo: '/mcp-clients/grok-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.grok.step1',
      'aiNative.mcpInstall.grok.step2',
      'aiNative.mcpInstall.grok.step3',
    ],
    install: {
      kind: 'deeplink-copy',
      // grok.com/connectors, then New Connector, then Custom: enter the MCP
      // server URL and complete any authentication it asks for. The server has
      // to be reachable over the public internet, which ours is. The docs say
      // nothing about prefilling the dialog, so we open the page bare and copy
      // the URL, like the Claude handoff. Source (2026-10-21):
      // https://docs.x.ai/grok/connectors
      deeplinkUrl: 'https://grok.com/connectors',
      labelKey: 'aiNative.mcpInstall.grok.buttonLabel',
      clipboardValue: ANTWORK_MCP_URL,
      fields: [{ value: ANTWORK_MCP_URL, labelKey: 'aiNative.mcpInstall.grok.urlLabel' }],
    },
    attachInstallAfterStep: 1,
    // Built from xAI's docs and not yet run end to end by us, so it gets its
    // /automate page but no install card until someone has connected through it.
    hideFromInstallGrid: true,
  },
  {
    id: 'muse',
    sourceKind: 'agent',
    name: 'Meta Muse',
    logo: '/mcp-clients/muse-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.muse.step1',
      'aiNative.mcpInstall.muse.step2',
      'aiNative.mcpInstall.muse.step3',
    ],
    // Meta publishes no connector docs (2026-10-21). Third-party guides agree
    // on a remote custom connector: a public HTTPS URL over streamable HTTP,
    // added from a chat message ("Add my ... connector: <url>") or, in some
    // builds, Settings > Connectors > Add custom connector, then an OAuth
    // sign-in link. Sources: anythingmcp.com/guides/clients/muse,
    // postiz.com/blog/meta-muse-ai-connectors-schedule-social-media-posts.
    // No web URL to open, so the URL is copied. US and Canada only so far.
    install: { kind: 'paste-url', url: ANTWORK_MCP_URL, descriptionKey: 'aiNative.mcpInstall.muse.description' },
    attachInstallAfterStep: 1,
    // Not yet run end to end by us, so it gets its /automate page but no
    // install card until someone has connected through it.
    hideFromInstallGrid: true,
  },
  {
    id: 'claude-duet',
    sourceKind: 'agent',
    name: 'Claude Duet',
    // Duet's own app icon, not Claude's mark.
    logo: '/mcp-clients/claude-duet-logo.svg',
    stepKeys: [
      'aiNative.mcpInstall.claudeDuet.step1',
      'aiNative.mcpInstall.claudeDuet.step2',
      'aiNative.mcpInstall.claudeDuet.step3',
    ],
    // Anthropic's agent (research preview 2026-10-21, US Pro and Max, web and
    // iOS). It takes the connected apps of the Claude account it runs on
    // (MacRumors, Computerworld, 2026-10-21), so Antwork is added the way it
    // is for claude.ai, as a custom connector, and Duet picks it up. Anthropic
    // has published no Duet-specific connector notes, and we have not run it
    // end to end in Duet. No `appListing`: Claude's help center does not name
    // Duet among the places plugins work (read 2026-12-30).
    install: {
      kind: 'deeplink-copy',
      deeplinkUrl: CLAUDE_AI_ADD_CONNECTOR_URL,
      labelKey: 'aiNative.mcpInstall.claudeDesktop.buttonLabel',
      clipboardValue: ANTWORK_MCP_URL,
      fields: [
        { value: CLAUDE_CONNECTOR_NAME, labelKey: 'aiNative.mcpInstall.claudeDesktop.nameLabel' },
        { value: ANTWORK_MCP_URL, labelKey: 'aiNative.mcpInstall.claudeDesktop.urlLabel' },
      ],
    },
    attachInstallAfterStep: 1,
    // Not yet run end to end by us, so it gets its /automate page but no
    // install card until someone has connected through it.
    hideFromInstallGrid: true,
  },
  {
    id: 'grok-bot',
    sourceKind: 'agent',
    name: 'Grok Bot',
    // Grok Bot's own app icon, not the Grok chat app's mark.
    logo: '/mcp-clients/grok-bot-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.grokBot.step1',
      'aiNative.mcpInstall.grokBot.step2',
      'aiNative.mcpInstall.grokBot.step3',
    ],
    // Run end to end by us on 2026-10-24: send Grok Bot the server URL, it
    // looks for Antwork in its plugin catalog, then offers "Add Antwork as a
    // connector?"; the sign-in card opens Antwork's consent page. xAI's Grok
    // Bot docs do not mention custom connectors. It signs in through Cursor's
    // cloud-agent callback and registers as "Cursor" (see
    // CURSOR_CLOUD_CLIENT_NAME).
    install: { kind: 'paste-url', url: ANTWORK_MCP_URL, descriptionKey: 'aiNative.mcpInstall.grokBot.description' },
    attachInstallAfterStep: 1,
    // Kept out of the install grid, like Grok and Muse: its page carries it.
    hideFromInstallGrid: true,
  },
  {
    // OpenAI dots, ChatGPT's always-on agents (launched 2026-09-29). A dot uses
    // the plugins installed and enabled in ChatGPT, so it reaches Antwork
    // through the official ChatGPT plugin: the same listing as `chatgpt`. Not
    // yet run in a live dot (no Pro or Business Premium account on hand,
    // 2026-10-31); the hub's copy stays inside OpenAI's documentation.
    id: 'openai-dots',
    sourceKind: 'agent',
    name: 'OpenAI dots',
    // ChatGPT's mark: dots live inside ChatGPT and have no logo of their own.
    logo: '/mcp-clients/chatgpt-logo.png',
    invert: true,
    stepKeys: [
      'aiNative.mcpInstall.openaiDots.step1',
      'aiNative.mcpInstall.openaiDots.step2',
      'aiNative.mcpInstall.openaiDots.step3',
    ],
    install: {
      kind: 'deeplink',
      url: CHATGPT_APP_URL,
      labelKey: 'aiNative.mcpInstall.openaiDots.buttonLabel',
    },
    attachInstallAfterStep: 1,
    prerequisite: {
      labelKey: 'aiNative.mcpInstall.openaiDots.prereqLabel',
      detailKey: 'aiNative.mcpInstall.openaiDots.prereqDetail',
      learnMoreUrl: 'https://openai.com/index/introducing-dots/',
    },
    // It connects as ChatGPT (same plugin, same OAuth client), so it is never
    // matched by registration name and never offered as its own install card.
    exactOnly: true,
    hideFromInstallGrid: true,
  },
  {
    // n8n's MCP Client Tool node, a tool sub-node of the AI Agent node. Field
    // labels are from the node's own source (Endpoint, Server Transport with
    // "HTTP Streamable", Authentication with "MCP OAuth2" / "Bearer Auth"),
    // because the docs page still shows the v1 "SSE Endpoint" field. The MCP
    // OAuth2 credential has "Use Dynamic Client Registration" on by default,
    // which our /oauth/register accepts. Sources (2026-10-24):
    // https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolmcp/
    // https://docs.n8n.io/integrations/builtin/credentials/mcp/
    // github.com/n8n-io/n8n packages/@n8n/nodes-langchain/nodes/mcp/McpClientTool/McpClientTool.node.ts
    // github.com/n8n-io/n8n packages/@n8n/nodes-langchain/nodes/mcp/shared/descriptions.ts
    id: 'n8n',
    sourceKind: 'automation',
    name: 'n8n',
    logo: '/mcp-clients/n8n-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.n8n.step1',
      'aiNative.mcpInstall.n8n.step2',
      'aiNative.mcpInstall.n8n.step3',
    ],
    install: { kind: 'paste-url', url: ANTWORK_MCP_URL, descriptionKey: 'aiNative.mcpInstall.n8n.description' },
    attachInstallAfterStep: 1,
    // Built from n8n's docs and source, not yet run end to end by us: it gets
    // its /automate page but no install card until someone has connected.
    hideFromInstallGrid: true,
  },
  {
    // Make's MCP Client app (open beta): a connection with MCP Server set to
    // "+ New MCP Server", the URL, and the "API Key / Access token" field; the
    // modules are "Call a tool" and "Execute an action with AI". Make's docs do
    // not say how the key is sent; a connection that registers as
    // `make-app-mcp-client` authenticates with an Antwork API key, which
    // /mcp accepts as a Bearer token (agent-service/app/mcp/api_keys.py).
    // Source (2026-10-24): https://apps.make.com/mcp-client (apps.make.com/c5ZhYquO55e90hoCJ0rzt)
    id: 'make',
    sourceKind: 'automation',
    name: 'Make',
    logo: '/mcp-clients/make-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.make.step1',
      'aiNative.mcpInstall.make.step2',
      'aiNative.mcpInstall.make.step3',
    ],
    install: { kind: 'paste-url', url: ANTWORK_MCP_URL, descriptionKey: 'aiNative.mcpInstall.make.description' },
    attachInstallAfterStep: 1,
    // Not offered as a card: setup needs an API key and a scenario, which the
    // install grid's one-step cards do not describe. Its /automate page does.
    hideFromInstallGrid: true,
    // "make" is inside "Makerkit" or "Homemaker", so only Make's own names
    // count (the plain name "Make", which it registers as over OAuth when the
    // key field is blank, matches already): its handshake name and the
    // forms a user might type in ?setup=.
    exactMatchNames: ['make-app-mcp-client', 'Make MCP', 'Make MCP Client'],
    exactOnly: true,
  },
  {
    id: 'cursor',
    sourceKind: 'coding',
    name: 'Cursor',
    logo: '/cursor-logo.png',
    stepKeys: ['aiNative.mcpInstall.cursor.step1'],
    install: { kind: 'deeplink', url: cursorDeeplink, labelKey: 'aiNative.mcpInstall.cursor.buttonLabel' },
  },
  {
    id: 'vscode',
    sourceKind: 'coding',
    name: 'VS Code',
    logo: '/vscode-logo.png',
    stepKeys: ['aiNative.mcpInstall.vscode.step1'],
    install: { kind: 'deeplink', url: vscodeDeeplink, labelKey: 'aiNative.mcpInstall.vscode.buttonLabel' },
    prerequisite: {
      labelKey: 'aiNative.mcpInstall.vscode.prereqLabel',
      detailKey: 'aiNative.mcpInstall.vscode.prereqDetail',
      learnMoreUrl: 'https://code.visualstudio.com/docs/copilot/chat/mcp-servers',
    },
  },
  {
    id: 'windsurf',
    sourceKind: 'coding',
    name: 'Windsurf',
    logo: '/mcp-clients/windsurf-logo.png',
    invert: true,
    stepKeys: [
      'aiNative.mcpInstall.windsurf.step1',
      'aiNative.mcpInstall.windsurf.step2',
    ],
    install: {
      kind: 'paste-config',
      config: fullJsonConfig,
      descriptionKey: 'aiNative.mcpInstall.windsurf.description',
      settingsPath: 'Settings → MCP',
    },
    attachInstallAfterStep: 2,
    hideFromInstallGrid: true,
  },
  {
    id: 'gemini-cli',
    sourceKind: 'coding',
    name: 'Gemini CLI',
    // Its MCP handshake name. Longer than the Gemini app's "Gemini", so the
    // substring pass keeps it here.
    matchNames: ['gemini-cli', 'Gemini Code Assist'],
    logo: '/mcp-clients/gemini-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.geminiCli.step1',
      'aiNative.mcpInstall.geminiCli.step2',
      'aiNative.mcpInstall.geminiCli.step3',
    ],
    install: {
      kind: 'command',
      // `--scope user` is not optional. Without it `gemini mcp add` writes to
      // PROJECT settings, and run from the home directory — where a fresh
      // terminal opens — it prints "added to project settings", exits 0, and
      // persists nothing (0.61.0; older versions exit 1 instead). The server
      // then never loads and never calls us.
      //
      // `--skip-trust` is not optional either, and it must come LAST. In an
      // untrusted folder (a fresh terminal's home directory, for anyone who has
      // never trusted it) 0.61.0 refuses the whole command before saving
      // anything. Placed before `--scope` it breaks positional parsing and the
      // server is saved with an empty name. It only lets this one command run;
      // the folder the user launches `gemini` in still has to be trusted (step
      // 2), or the server loads as Disabled. Verified 2026-09-26 against 0.61.0.
      command: `gemini mcp add --scope user --transport http ${ANTWORK_MCP_NAME} ${ANTWORK_MCP_URL} --skip-trust`,
      descriptionKey: 'aiNative.mcpInstall.geminiCli.description',
    },
    // Since 2026-06-18 Gemini CLI serves only API-key, Vertex and Code Assist
    // Standard/Enterprise users; personal Google accounts were moved to
    // Antigravity CLI, which has its own entry and its own /automate/antigravity
    // hub. /automate/gemini-cli covers only the users Gemini CLI still serves.
    prerequisite: {
      labelKey: 'aiNative.mcpInstall.geminiCli.prereqLabel',
      detailKey: 'aiNative.mcpInstall.geminiCli.prereqDetail',
      learnMoreUrl: '/automate/gemini-cli',
    },
  },
  {
    // Antigravity CLI (`agy`), which replaced Gemini CLI for personal Google
    // accounts on 2026-06-18; Workspace accounts sign in too. Run end to end by
    // us on 2026-10-24 with 1.4.7: `agy mcp add` writes `serverUrl` to
    // ~/.gemini/config/mcp_config.json, the server shows "Unauthorized [Auth
    // Needed]" in /mcp until Authenticate, and DCR registers it as "Google
    // Antigravity" (matched by the "Antigravity" substring). Its own hub,
    // /automate/antigravity, since 2026-10-26 (it was a section of the Gemini
    // CLI page before). Off the install grid.
    id: 'antigravity',
    sourceKind: 'coding',
    name: 'Antigravity',
    logo: '/mcp-clients/antigravity-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.antigravity.step1',
      'aiNative.mcpInstall.antigravity.step2',
      'aiNative.mcpInstall.antigravity.step3',
    ],
    install: {
      kind: 'command',
      command: `agy mcp add ${ANTWORK_MCP_NAME} ${ANTWORK_MCP_URL}`,
      descriptionKey: 'aiNative.mcpInstall.antigravity.description',
    },
    hideFromInstallGrid: true,
  },
  {
    // Perplexity, from its help center only (read 2026-10-24); not yet run end
    // to end by us. Custom remote connectors live on the Plugins page
    // (perplexity.ai/computer/plugins, or Customize, then Connectors, where
    // Plugins has not rolled out): Add custom, then Connector, then Add MCP
    // connector, Remote; Name and an HTTPS MCP Server URL; Authentication
    // OAuth, API Key or None (OAuth discovers our endpoints and registers
    // dynamically); Transport Streamable HTTP or SSE; tick the
    // acknowledgement, Add, then click the card to authenticate. Its OAuth
    // callback is https://www.perplexity.ai/rest/connections/oauth_callback
    // (enterprise.perplexity.ai on the Enterprise subdomain). Members of an
    // Enterprise organization need an admin to switch on "Allow members to add
    // custom connectors", off by default. The help center does not say which
    // individual plans can add one; on 2026-10-26 a Free account's Connectors
    // page had no custom option at all. Sources:
    // https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors
    // https://www.perplexity.ai/help-center/en/articles/2026100703-where-did-connectors-and-skills-go
    // The DCR client name is not known yet; "Perplexity" is assumed.
    id: 'perplexity',
    name: 'Perplexity',
    sourceKind: 'chat',
    logo: '/mcp-clients/perplexity-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.perplexity.step1',
      'aiNative.mcpInstall.perplexity.step2',
      'aiNative.mcpInstall.perplexity.step3',
    ],
    install: {
      kind: 'deeplink-copy',
      // The help center links the Plugins page directly; nothing prefills the
      // form, so we open it bare and copy the URL, like Claude and Grok.
      deeplinkUrl: 'https://www.perplexity.ai/computer/plugins',
      labelKey: 'aiNative.mcpInstall.perplexity.buttonLabel',
      clipboardValue: ANTWORK_MCP_URL,
      fields: [{ value: ANTWORK_MCP_URL, labelKey: 'aiNative.mcpInstall.perplexity.urlLabel' }],
    },
    attachInstallAfterStep: 1,
    prerequisite: {
      labelKey: 'aiNative.mcpInstall.perplexity.prereqLabel',
      detailKey: 'aiNative.mcpInstall.perplexity.prereqDetail',
      learnMoreUrl: 'https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors',
    },
    // Built from Perplexity's docs and not yet run end to end by us, so it
    // gets its /automate page but no install card until someone has connected
    // through it.
    hideFromInstallGrid: true,
  },
  {
    // Mistral's assistant: Le Chat until 2026-08-12, now Vibe ("Le Chat has
    // become Vibe", same chat.mistral.ai URL and login; its own site says "Get
    // Mistral Vibe"). Id and URL keep `le-chat`, the name people search for.
    // Mistral's docs (read 2026-10-24) describe the form as a Custom MCP
    // Connector tab; the live UI (2026-10-26, below) differs. Per the docs:
    // Connector name (unique, no spaces or special characters), Server URL,
    // optional Description, then Connect; the auth method is auto-detected,
    // OAuth 2.1 with dynamic client registration among them. Admin-only; on
    // Free, Pro and Student plans the account owner is the admin. Each user can
    // set every function to ask each time or Always allow. The docs do not say
    // where the Connectors page sits, give no deep link to it, and name no
    // OAuth callback. Sources:
    // https://docs.mistral.ai/vibe/work/connectors/mcp-connectors
    // https://help.mistral.ai/en/articles/682992-le-chat-is-now-vibe
    // https://docs.mistral.ai/vibe (chat.mistral.ai remains the entry point)
    // Run end to end 2026-10-26 on a Free account: Connectors > Marketplace >
    // "Add a custom connector" (Connector name, Server, Description), auth
    // auto-detected as OAuth 2.1, DCR registered as `mistral-mcp-client`, and
    // list_social_accounts answered from a chat. Matched by "Mistral".
    // The app moved again by 2026-11-28 (checked in the app, #3563): sidebar
    // Context > Connectors (chat.mistral.ai/connections; the old
    // /connections/marketplace link now opens the browse-only Marketplace),
    // New connector > Add custom connector, a form with 1. Details (Server,
    // Title, optional Description) and 2. Authentication (Auto-detect), then
    // Add connector and the sign-in. A connector whose grant lapsed sits under
    // Needs attention until clicked and signed in again: our refresh tokens
    // last 30 days from their last use (REFRESH_TOKEN_TTL in oauth/storage.py).
    id: 'le-chat',
    name: 'Mistral Vibe',
    sourceKind: 'chat',
    matchNames: ['Le Chat', 'Mistral'],
    logo: '/mcp-clients/mistral-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.leChat.step1',
      'aiNative.mcpInstall.leChat.step2',
      'aiNative.mcpInstall.leChat.step3',
    ],
    install: {
      kind: 'deeplink-copy',
      deeplinkUrl: 'https://chat.mistral.ai/connections',
      labelKey: 'aiNative.mcpInstall.leChat.buttonLabel',
      clipboardValue: ANTWORK_MCP_URL,
      // The form asks for the Server first, then a free-text Title, which
      // takes the same name Claude's list shows.
      fields: [
        { value: ANTWORK_MCP_URL, labelKey: 'aiNative.mcpInstall.leChat.urlLabel' },
        { value: CLAUDE_CONNECTOR_NAME, labelKey: 'aiNative.mcpInstall.leChat.nameLabel' },
      ],
    },
    attachInstallAfterStep: 1,
    prerequisite: {
      labelKey: 'aiNative.mcpInstall.leChat.prereqLabel',
      detailKey: 'aiNative.mcpInstall.leChat.prereqDetail',
      learnMoreUrl: 'https://docs.mistral.ai/vibe/work/connectors/mcp-connectors',
    },
    // Verified, but not offered as a card: its /automate page carries it.
    hideFromInstallGrid: true,
  },
  {
    // The Gemini app (gemini.google.com), from Google's help center only (read
    // 2026-10-26), not run end to end by us: the option did not show on our
    // account. https://support.google.com/gemini/answer/17209137 documents
    // custom apps as: 18 or over and in the US, a personal Google account (not
    // work or school), Keep Activity on, English only, and added only in the
    // web app (then usable on mobile too). Settings, then Connected Apps
    // (gemini.google.com/apps), under Custom apps Add a custom app, enter the
    // MCP server URL, Next, and follow the on-screen sign-in; manual
    // credentials under Advanced features are only for a server without
    // dynamic client registration, which we support. The article names no
    // plan and no OAuth callback; agent-service's test assumes Google's
    // oauth-redirect.googleusercontent.com/r/ shape. In the chat, @ picks the
    // app for a prompt. A client registering as "Google" with MCP handshake
    // "Gemini" is most likely this app; agent-service labels that handshake `gemini_app`.
    id: 'gemini-app',
    name: 'Gemini',
    sourceKind: 'chat',
    // "Google" alone is too generic to look for inside other names.
    matchNames: ['Google Gemini', 'Gemini app'],
    exactMatchNames: ['Google'],
    logo: '/mcp-clients/gemini-logo.png',
    stepKeys: [
      'aiNative.mcpInstall.geminiApp.step1',
      'aiNative.mcpInstall.geminiApp.step2',
      'aiNative.mcpInstall.geminiApp.step3',
    ],
    install: {
      kind: 'deeplink-copy',
      // The help center links Connected Apps here; nothing prefills the form.
      deeplinkUrl: 'https://gemini.google.com/apps',
      labelKey: 'aiNative.mcpInstall.geminiApp.buttonLabel',
      clipboardValue: ANTWORK_MCP_URL,
      fields: [{ value: ANTWORK_MCP_URL, labelKey: 'aiNative.mcpInstall.geminiApp.urlLabel' }],
    },
    attachInstallAfterStep: 1,
    prerequisite: {
      labelKey: 'aiNative.mcpInstall.geminiApp.prereqLabel',
      detailKey: 'aiNative.mcpInstall.geminiApp.prereqDetail',
      learnMoreUrl: 'https://support.google.com/gemini/answer/17209137',
    },
    // Built from Google's docs and not yet run end to end by us.
    hideFromInstallGrid: true,
  },
]

/** The clients offered as cards: the install grid and the logo strips that
 *  stand for it. `matchMcpClient` still knows the hidden ones, so a Windsurf
 *  connection is still named correctly. */
export const INSTALL_GRID_CLIENTS = MCP_CLIENTS.filter((c) => !c.hideFromInstallGrid)

/** Best-effort mapping from `client_name` returned by the API to our client meta. */
/**
 * The app behind a `client_surface` label (agent-service
 * `app/analytics/client_surface.py`, stored as `last_client_surface` on the
 * OAuth client). Claude's web, desktop and mobile apps share claude.ai.
 */
const SURFACE_CLIENT: Record<string, McpClientId> = {
  claude_code: 'claude-code',
  claude_web: 'claude-desktop',
  claude_mobile: 'claude-desktop',
  chatgpt: 'chatgpt',
  codex: 'codex',
  cursor: 'cursor',
  // Grok Bot shakes hands as "Cursor"; the agent tells it apart by user agent.
  grok_bot: 'grok-bot',
  vscode: 'vscode',
  gemini_cli: 'gemini-cli',
  gemini_app: 'gemini-app',
  antigravity_cli: 'antigravity',
  openclaw: 'openclaw',
  n8n: 'n8n',
  make: 'make',
  perplexity: 'perplexity',
  mistral: 'le-chat',
}

/**
 * Which app a connected client is. The surface the agent saw on its requests
 * wins: the OAuth registration name is "Claude" for claude.ai, the desktop
 * app, mobile and Claude Code alike (Claude Code users were hidden
 * that way), so the name alone sends a terminal user to claude.ai. The name is
 * the fallback for clients that have not called a tool since the surface was
 * recorded.
 */
export function resolveMcpClient(client: { clientName: string; surface?: string | null }): McpClientMeta | undefined {
  const bySurface = client.surface ? SURFACE_CLIENT[client.surface] : undefined
  if (bySurface) return MCP_CLIENTS.find((c) => c.id === bySurface)
  return matchMcpClient(client.clientName)
}

/**
 * The consent-screen name for a sign-in through Cursor's cloud-agent callback,
 * which Grok Bot uses while registering as "Cursor". The registration cannot
 * tell Grok Bot from Cursor's own cloud agents, so the screen names both. Set
 * by `_consent_client_name` in agent-service/app/oauth/router.py.
 */
export const CURSOR_CLOUD_CLIENT_NAME = 'Grok Bot or Cursor'

export function matchMcpClient(rawName: string): McpClientMeta | undefined {
  // Names two apps on purpose; matching it to either would undo that.
  if (rawName === CURSOR_CLOUD_CLIENT_NAME) return undefined
  const lower = rawName.trim().toLowerCase()
  // exact name
  const names = (c: McpClientMeta) => [c.name, ...(c.matchNames ?? [])].map((n) => n.toLowerCase())
  const exact = MCP_CLIENTS.find(
    (c) => names(c).includes(lower) || c.exactMatchNames?.some((n) => n.toLowerCase() === lower)
  )
  if (exact) return exact
  // contains — prefer the longest matching name so "Claude Code" beats "Claude"
  // and "Gemini CLI" beats the Gemini app's "Gemini". `exactOnly` clients and
  // `exactMatchNames` stay out of this pass.
  let best: { client: McpClientMeta; length: number } | undefined
  for (const c of MCP_CLIENTS) {
    if (c.exactOnly) continue
    for (const n of names(c)) {
      if (lower.includes(n) && (!best || n.length > best.length)) best = { client: c, length: n.length }
    }
  }
  return best?.client
}
