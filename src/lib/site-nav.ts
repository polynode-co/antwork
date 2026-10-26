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
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'

export interface SiteNavLink {
  name: string
  href: string
}

export interface SiteNav {
  /** The chat apps. */
  aiApps: SiteNavLink[]
  /** The leaf guides, under the AI apps. */
  popularGuides: SiteNavLink[]
  /** Everything else you post from, in `SOURCE_KINDS` order. */
  agents: SiteNavLink[]
  /** Every place Antwork posts to. */
  networks: SiteNavLink[]
}

/** Kinds that go in the AI apps column; every other kind goes in Agents & automation. */
export const AI_APP_KINDS: readonly SourceKind[] = ['chat']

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
  const links = (pick: (kind: SourceKind) => boolean) =>
    groups.filter((g) => pick(g.kind)).flatMap((g) => g.sources.map((s) => ({ name: s.name, href: s.href })))

  return {
    aiApps: links((k) => AI_APP_KINDS.includes(k)),
    popularGuides: POPULAR_GUIDES.filter(({ client, platform }) => hasAutomationLeafPage(client, platform)).map(
      ({ client, platform }) => ({
        name: `${getPlatformFacts(platform).displayName} × ${MCP_CLIENTS.find((c) => c.id === client)?.name ?? client}`,
        href: `/automate/${automationSlug(client)}/${platform}`,
      })
    ),
    agents: links((k) => !AI_APP_KINDS.includes(k)),
    networks: (Object.keys(PLATFORM_TEXT_LIMITS) as Platform[]).map((slug) => ({
      name: getPlatformFacts(slug).displayName,
      href: `/socials/${slug}`,
    })),
  }
}
