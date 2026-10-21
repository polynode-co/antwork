import { getPlatformLogo } from '@/lib/platform-utils'
import { MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install'
import { automationSlug, hasAutomationLeafPage } from '@/lib/automation-pages'
import { fill, type L } from '@/components/socials/socials-content'
import { LANDING_V5 } from './landing-v5-content'
import type { OrbitMarkData } from './network-constellation'

/**
 * What the orbit diagram (`NetworkConstellation`) draws, in one place, so the
 * landing and the cluster pages that reuse it (/automate, /socials and their
 * members) show the same marks in the same order with the same links.
 */

export const ORBIT_PLATFORMS = ['instagram', 'tiktok', 'facebook', 'linkedin', 'youtube', 'x', 'threads', 'pinterest'] as const
export const ORBIT_PLATFORM_NAMES: Record<string, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  x: 'X',
  threads: 'Threads',
  pinterest: 'Pinterest',
}

/**
 * The agents on the ring: the landing's set, which is the install grid
 * (`hideFromInstallGrid` clients stay off), in the landing's order.
 */
const ORBIT_CLIENTS: McpClientId[] = ['claude-desktop', 'claude-code', 'chatgpt', 'codex', 'cursor', 'gemini-cli', 'openclaw', 'vscode']

const pick = (l: L, locale: string) => (locale === 'es' ? l.es : l.en)

/**
 * The agents, each linking to its hub, or, given the network a page is about,
 * to that agent × network page where one exists.
 */
export function orbitAgents(platform?: string): OrbitMarkData[] {
  return ORBIT_CLIENTS.map((id) => {
    const meta = MCP_CLIENTS.find((c) => c.id === id)
    if (!meta) throw new Error(`constellation-marks: unknown MCP client "${id}"`)
    const hub = `/automate/${automationSlug(id)}`
    return {
      key: id,
      name: meta.name,
      logo: meta.logo,
      href: platform && hasAutomationLeafPage(id, platform) ? `${hub}/${platform}` : hub,
    }
  })
}

/**
 * The eight networks, each linking to its `/socials` page, or, given the agent
 * a page is about, to that agent × network page where one exists.
 */
export function orbitNetworks(locale: string, client?: string): OrbitMarkData[] {
  return ORBIT_PLATFORMS.map((p) => ({
    key: p,
    name: ORBIT_PLATFORM_NAMES[p],
    logo: getPlatformLogo(p) ?? '',
    href: client && hasAutomationLeafPage(client, p) ? `/automate/${automationSlug(client)}/${p}` : `/socials/${p}`,
    detail: pick(LANDING_V5.networks.formats[p], locale),
  }))
}

/** The landing's copy for the section: eyebrow, title, sub and the two ring labels. */
export function orbitCopy(locale: string) {
  const C = LANDING_V5.networks
  const t = (l: L) => fill(pick(l, locale), { count: ORBIT_PLATFORMS.length })
  return {
    label: t(C.label),
    title: t(C.title),
    sub: t(C.sub),
    agentsRing: t(C.agentsRing),
    networksRing: t(C.networksRing),
  }
}

/** The mark for an MCP client, for the middle of its own hub's orbit. */
export function orbitClientCentre(client: string): { name: string; logo: string } | undefined {
  const meta = MCP_CLIENTS.find((c) => c.id === client)
  return meta ? { name: meta.name, logo: meta.logo } : undefined
}

/** The mark for a network, for the middle of its own page's orbit. */
export function orbitPlatformCentre(platform: string): { name: string; logo: string } | undefined {
  const logo = getPlatformLogo(platform)
  return logo ? { name: ORBIT_PLATFORM_NAMES[platform] ?? platform, logo } : undefined
}
