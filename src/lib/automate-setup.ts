import { CHATGPT_APP_URL, CLAUDE_AI_ADD_CONNECTOR_URL, MCP_CLIENTS } from '@/lib/mcp-install'
import { officialListingUrl } from '@/lib/official-listings'

/**
 * Where a page's connect button (`ConnectCta`) sends its reader: the client's
 * official listing when the page asks for it (`listing`, from
 * `showsOfficialListing`), else the same entry the in-app install panel uses.
 */
export function connectTarget(client: string, listing = false): string {
  const listed = listing ? officialListingUrl(client) : null
  if (listed) return listed
  const install = MCP_CLIENTS.find((c) => c.id === client)?.install
  if (install?.kind === 'deeplink-copy') return install.deeplinkUrl
  if (install?.kind === 'deeplink') return install.url
  return client === 'chatgpt' ? CHATGPT_APP_URL : CLAUDE_AI_ADD_CONNECTOR_URL
}

/**
 * The setup card on an /automate leaf, before and after the handoff to Claude
 * (design: "Automate leaf v3" frames in antwork.pen, 2026-10-21).
 *
 * A visitor to an /automate leaf may click Connect first, on a phone, and the
 * handoff is where a setup can stall, so the card answers the three known
 * stalls when the reader comes back.
 */

/**
 * The link the setup card opens, or null when the client is not set up through
 * claude.ai's add-connector dialog (ChatGPT has its own card; Grok's dialog is
 * a different site with different stalls).
 *
 * The link carries Antwork's name and server URL, which claude.ai fills into
 * the dialog (`claudeAddConnectorUrl`, #3185).
 *
 * On a phone this is the same link as on desktop. claude.ai's iOS
 * apple-app-site-association (fetched again 2026-11-20) claims
 * `/customize/connectors` with `modal=add-custom-connector` for the Claude iOS
 * app, and the two extra query items do not stop that match, so a tap opens
 * the app on the add-connector screen when it is installed and claude.ai in
 * the browser when it is not. Whether the app fills the fields in is unseen,
 * which is why the card keeps its copy step.
 */
export function claudeAiSetupHref(client: string): string | null {
  const install = MCP_CLIENTS.find((c) => c.id === client)?.install
  return install?.kind === 'deeplink-copy' && install.deeplinkUrl === CLAUDE_AI_ADD_CONNECTOR_URL
    ? install.deeplinkUrl
    : null
}

export type AutomatePage = 'hub' | 'leaf'

/**
 * Where the hero's primary link points when the page renders a plain link
 * (every client but Claude and ChatGPT, whose hero holds a `ConnectCta`).
 * A hub for a one-click client (Cursor, VS Code) opens the app's install
 * deeplink; everything else jumps to the setup band. The phone bar reads the
 * same value, so the two cannot drift.
 */
export function automateHeroHref(client: string, page: AutomatePage): string {
  const install = MCP_CLIENTS.find((c) => c.id === client)?.install
  return page === 'hub' && install?.kind === 'deeplink' && install.url ? install.url : '#connect'
}

/**
 * The phone's sticky bottom bar on an /automate page: the hero's primary action
 * again, same label, same link, same `ai_connect_attempted` (only `ConnectCta`
 * sends one; the plain links send nothing, here as in the hero).
 *
 * - `connect`: Claude, ChatGPT and Perplexity's hub, a `ConnectCta` to the
 *   client's official listing.
 * - `link`: everyone else, always `#connect`, the setup band. Deliberately NOT
 *   `automateHeroHref`: on a Cursor or VS Code hub that is the `cursor://` /
 *   `vscode:` install link, which does nothing on a phone, and the bar only
 *   ever shows on a phone. Nobody runs these clients there, so the useful move
 *   is the steps to take back to their computer.
 * - null: a Claude leaf, whose setup card owns its bar (`ClaudeLeafSetup`,
 *   with the "Back to the Claude app" return state), or an unknown client.
 */
export type PhoneBar = { kind: 'connect'; client: 'claude-desktop' | 'chatgpt' | 'perplexity' } | { kind: 'link'; href: string }

export function phoneBarFor(client: string, page: AutomatePage): PhoneBar | null {
  if (!MCP_CLIENTS.some((c) => c.id === client)) return null
  if (page === 'leaf' && claudeAiSetupHref(client) !== null) return null
  if (client === 'claude-desktop' || client === 'chatgpt') return { kind: 'connect', client }
  if (client === 'perplexity' && page === 'hub') return { kind: 'connect', client }
  return { kind: 'link', href: '#connect' }
}

/** The four steps the return-state tracker walks, in order. */
export const SETUP_STEPS = ['copy', 'add', 'signin', 'connect'] as const
export type SetupStep = (typeof SETUP_STEPS)[number]

/** Where a returning reader most likely is: the URL is copied, the connector is not added yet. */
export const RETURN_STEP: SetupStep = 'add'

export type StuckItem = 'connectors' | 'limit' | 'platform'

/**
 * The "Stuck?" answers. The first two are true of every claude.ai setup. The
 * third is the platform's own gate (Instagram's Business or Creator rule), and
 * only exists where the platform has a `prerequisite`: a platform without one
 * has no known stall to answer, so nothing is made up for it.
 */
export function stuckItems(platformPrerequisite?: string): StuckItem[] {
  return platformPrerequisite?.trim() ? ['connectors', 'limit', 'platform'] : ['connectors', 'limit']
}

/** Same breakpoint the hero card switches at (Tailwind `md`), plus touch-first devices. */
export const PHONE_MEDIA_QUERY = '(max-width: 767px), (pointer: coarse)'

export const SETUP_STARTED_KEY = 'antwork:automate-setup-started'
export const SETUP_RETURN_VIEWED_KEY = 'antwork:setup-return-viewed'

export type SetupStart = { client: string; copied: boolean }

/** Reads the session flag written when the reader clicked Connect. Anything malformed reads as no flag. */
export function parseSetupStart(raw: string | null | undefined): SetupStart | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<SetupStart>
    return typeof v?.client === 'string' && v.client ? { client: v.client, copied: v.copied === true } : null
  } catch {
    // error-reporting: log-only — a hand-edited or stale sessionStorage value is not a defect.
    return null
  }
}

/**
 * Records the handoff for this tab. sessionStorage can be missing or throw
 * (private mode, blocked storage); the handoff itself never depends on it.
 */
export function markSetupStarted(client: string, copied: boolean): void {
  try {
    window.sessionStorage.setItem(SETUP_STARTED_KEY, JSON.stringify({ client, copied } satisfies SetupStart))
  } catch {
    // error-reporting: log-only — without storage the card simply stays in its first state.
  }
}

export function readSetupStarted(client: string): SetupStart | null {
  try {
    const start = parseSetupStart(window.sessionStorage.getItem(SETUP_STARTED_KEY))
    return start && start.client === client ? start : null
  } catch {
    // error-reporting: log-only — blocked storage means no return state, nothing more.
    return null
  }
}

export function clearSetupStarted(): void {
  try {
    window.sessionStorage.removeItem(SETUP_STARTED_KEY)
  } catch {
    // error-reporting: log-only — blocked storage, nothing to clear.
  }
}

/** True the first time in this session; the return view is counted once per session. */
export function claimReturnViewed(): boolean {
  try {
    if (window.sessionStorage.getItem(SETUP_RETURN_VIEWED_KEY)) return false
    window.sessionStorage.setItem(SETUP_RETURN_VIEWED_KEY, '1')
    return true
  } catch {
    // error-reporting: log-only — without storage, count it; a duplicate beats a blind spot.
    return true
  }
}
