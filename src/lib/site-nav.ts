/**
 * The site's own link lists: the sources and destinations every public page
 * links to from its footer.
 *
 * Derived, never typed, so a new source or platform shows up on its own:
 * sources come from `automateSourcesByKind()` (the `/automate` hubs), networks
 * from the platform rules file (one `/socials/<platform>` hub each).
 *
 * Server only in practice: `automation-pages` is the cluster's full copy, so
 * importing this from a client component would ship all of it to the browser.
 * `LandingFooter` calls it on the server and hands the client view the result.
 */

import {
  automateSourcesByKind,
  automationSlug,
  getPlatformFacts,
  hasAutomationLeafPage,
} from '@/lib/automation-pages'
import type { McpClientId, SourceKind } from '@/lib/mcp-install'
import { MCP_CLIENTS } from '@/lib/mcp-install'
import { type Platform } from '@/lib/platforms/common/text-validations'
import { getPlatformLogo } from '@/lib/platform-utils'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';
import { socialsPath } from '@/components/socials/socials-content'

/**
 * Shorter labels for the Networks menu, where each name gets one row of a
 * three-column grid. Everywhere else keeps the full display name.
 */
const NAV_SHORT_NAMES: Partial<Record<Platform, string>> = {
  google_business: 'Google Business',
}

export interface SiteNavLink {
  name: string
  href: string
  /** The source's or network's own mark, from public/. The header menus show it; the footer does not. */
  logo?: string
}

/**
 * The header's AI agents menu, one column per group, in this order. The footer
 * folds them into three columns, AI agents, Coding agents and Integrations;
 * the header has the room to split them, so a reader looking for their coding tool does not scan past the bots.
 * Every `SourceKind` belongs to exactly one group (`automation-linking.test.ts`).
 */
export const SOURCE_GROUPS = [
  { id: 'aiAgents', kinds: ['chat'] },
  { id: 'devTools', kinds: ['coding'] },
  { id: 'agentsBots', kinds: ['agent'] },
  { id: 'automationMessaging', kinds: ['automation', 'messaging'] },
] as const satisfies ReadonlyArray<{ id: string; kinds: readonly SourceKind[] }>

export type SourceGroupId = (typeof SOURCE_GROUPS)[number]['id']

export interface SiteNavSourceGroup {
  id: SourceGroupId
  links: SiteNavLink[]
}

export interface SiteNav {
  /** The chat apps and the agents and bots: everything a reader would call an AI agent. */
  aiApps: SiteNavLink[]
  /** The leaf guides, under the AI apps. */
  popularGuides: SiteNavLink[]
  /** The coding agents and the editors that run them. */
  codingAgents: SiteNavLink[]
  /** Everything else you post from (automation, messaging), in `SOURCE_KINDS` order. */
  integrations: SiteNavLink[]
  /** Every place Antwork posts to. */
  networks: SiteNavLink[]
  /** Every source hub again, split into the header menu's `SOURCE_GROUPS`. */
  sourceGroups: SiteNavSourceGroup[]
}

/** Kinds that go in the footer's AI agents column. */
export const AI_APP_KINDS: readonly SourceKind[] = ['chat', 'agent']
/** Kinds that go in its Coding agents column; every other kind goes in Integrations. */
export const CODING_KINDS: readonly SourceKind[] = ['coding']

/**
 * Four `/automate/<client>/<platform>` leaves (2026-10-26).
 * ChatGPT cites them, so they keep a sitewide link after the footer's Guides
 * column went. Each must be a leaf page; `automation-linking.test.ts` checks.
 */
export const POPULAR_GUIDES: ReadonlyArray<{ client: McpClientId; platform: Platform }> = [
  { client: 'claude-desktop', platform: 'instagram' },
  { client: 'claude-desktop', platform: 'youtube' },
  { client: 'chatgpt', platform: 'instagram' },
  { client: 'chatgpt', platform: 'facebook' },
]

export function siteNav(): SiteNav {
  const groups = automateSourcesByKind()
  const links = (pick: (kind: SourceKind) => boolean): SiteNavLink[] =>
    groups
      .filter((g) => pick(g.kind))
      .flatMap((g) => g.sources.map((s) => ({ name: s.name, href: s.href, ...(s.mark ? { logo: s.mark.src } : {}) })))

  return {
    aiApps: links((k) => AI_APP_KINDS.includes(k)),
    popularGuides: POPULAR_GUIDES.filter(({ client, platform }) => hasAutomationLeafPage(client, platform)).map(
      ({ client, platform }) => ({
        name: `${getPlatformFacts(platform).displayName} × ${MCP_CLIENTS.find((c) => c.id === client)?.name ?? client}`,
        href: `/automate/${automationSlug(client)}/${platform}`,
      })
    ),
    codingAgents: links((k) => CODING_KINDS.includes(k)),
    integrations: links((k) => !AI_APP_KINDS.includes(k) && !CODING_KINDS.includes(k)),
    networks: (PUBLIC_PLATFORMS as Platform[]).map((slug) => {
      const logo = getPlatformLogo(slug)
      const name = NAV_SHORT_NAMES[slug] ?? getPlatformFacts(slug).displayName
      return { name, href: socialsPath(slug), ...(logo ? { logo } : {}) }
    }),
    sourceGroups: SOURCE_GROUPS.map((g) => ({
      id: g.id,
      links: links((k) => (g.kinds as readonly SourceKind[]).includes(k)),
    })).filter((g) => g.links.length > 0),
  }
}
