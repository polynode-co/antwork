import { ANTWORK_MCP_NAME, ANTWORK_MCP_URL, MCP_CLIENTS } from '@/lib/mcp-install'
import { PLANS } from '@/lib/billing/entitlements'
import { RECENT_DISCONNECT_WINDOW_MS } from '@/lib/socials/switch-account'

/**
 * The values `/docs/mcp/troubleshooting` states, taken from the code that owns
 * them so the page cannot drift from what the product does.
 *
 * The copy in `docsMcp.troubleshooting.sections` carries `{placeholders}` for
 * these, and `test/unit/mcp-troubleshooting.test.ts` fails if a placeholder is
 * typed out as a number or the consent lifetime stops matching the agent.
 */

/** Mirrors `AUTH_CODE_TTL` in agent-service/app/oauth/storage.py; the test reads it. */
export const CONSENT_REQUEST_TTL_MINUTES = 10

export interface TroubleshootItem {
  id: string
  title: string
  body: string
  /** Renders the matching commands under the body. */
  command?: 'gemini' | 'codex'
}

export interface TroubleshootSection {
  id: string
  title: string
  items: TroubleshootItem[]
}

/** The command lines each `command` key renders, built from the install constants. */
export function troubleshootCommands(key: TroubleshootItem['command']): string[] {
  if (key === 'gemini') {
    const gemini = MCP_CLIENTS.find((c) => c.id === 'gemini-cli')
    return gemini?.install.kind === 'command' ? [gemini.install.command] : []
  }
  if (key === 'codex') {
    return [
      `codex mcp login ${ANTWORK_MCP_NAME}`,
      `codex mcp add ${ANTWORK_MCP_NAME} --url ${ANTWORK_MCP_URL}`,
    ]
  }
  return []
}

/** Fills the `{placeholders}` the copy uses with the values from code. */
export function fillTroubleshootCopy(text: string, prompt: string): string {
  const values: Record<string, string> = {
    url: ANTWORK_MCP_URL,
    allowance: String(PLANS.free.accounts),
    builderAccounts: String(PLANS.builder.accounts),
    businessAccounts: String(PLANS.business.accounts),
    scaleAccounts: String(PLANS.scale.accounts),
    agencyAccounts: String(PLANS.agency.accounts),
    switchMinutes: String(RECENT_DISCONNECT_WINDOW_MS / 60_000),
    ttl: String(CONSENT_REQUEST_TTL_MINUTES),
    prompt,
  }
  return Object.keys(values).reduce(
    (out, key) => out.split(`{${key}}`).join(values[key]),
    text
  )
}
