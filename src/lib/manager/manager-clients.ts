import { MCP_CLIENTS, resolveMcpClient, type McpClientId } from '@/lib/mcp-install'

export interface ManagerClient {
  id: McpClientId | 'other'
  /** The app's name, or null when no AI is connected yet. */
  name: string | null
  logo?: string
  invert?: boolean
}

/**
 * Every AI app the user has connected, most recently used first, so the
 * manager can be set up in whichever one they pick. Resolved by app
 * (`resolveMcpClient`): claude.ai, Desktop and Claude Code all register as
 * "Claude", and only the surface the agent recorded tells them apart.
 *
 * A "Claude" connection with no surface yet (it connected before the agent
 * recorded one, as some did on 2026-10-15) could be any of them,
 * so it offers Claude Code next to Claude rather than guessing.
 */
export function managerClientOptions(
  clients: readonly { clientName: string; surface?: string | null; lastActiveAt: string | null; createdAt: string | null }[],
): ManagerClient[] {
  const seen = (c: (typeof clients)[number]) => Date.parse(c.lastActiveAt ?? c.createdAt ?? '') || 0
  const out: ManagerClient[] = []
  const add = (meta: ReturnType<typeof resolveMcpClient>) => {
    if (meta && !out.some((o) => o.id === meta.id)) out.push({ id: meta.id, name: meta.name, logo: meta.logo, invert: meta.invert })
  }
  for (const c of [...clients].sort((a, b) => seen(b) - seen(a))) {
    const meta = resolveMcpClient(c)
    add(meta)
    if (meta?.id === 'claude-desktop' && !c.surface) add(MCP_CLIENTS.find((m) => m.id === 'claude-code'))
  }
  return out
}
