/**
 * The site's own link lists: the sources and destinations every public page
 * links to from its header menus.
 *
 * Derived, never typed, so a new source or platform shows up on its own:
 * sources come from `automateSourcesByKind()` (the `/automate` hubs), networks
 * from the platform rules file (one `/socials/<platform>` hub each).
 *
 * Server only in practice: `automation-pages` is the cluster's full copy, so
 * importing this from a client component would ship all of it to the browser.
 * `LandingHeader` calls it on the server and hands the client view the result.
 */

import { automateSourcesByKind, getPlatformFacts } from '@/lib/automation-pages'
import type { SourceKind } from '@/lib/mcp-install'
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
  /** The source's or network's own mark, from public/. The header menus show it. */
  logo?: string
}

/**
 * The header's AI agents menu, one column per group, in this order, so a
 * reader looking for their coding tool does not scan past the bots.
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
  /** Every place Antwork posts to. */
  networks: SiteNavLink[]
  /** Every source hub, split into the header menu's `SOURCE_GROUPS`. */
  sourceGroups: SiteNavSourceGroup[]
}

export function siteNav(): SiteNav {
  const groups = automateSourcesByKind()
  const links = (pick: (kind: SourceKind) => boolean): SiteNavLink[] =>
    groups
      .filter((g) => pick(g.kind))
      .flatMap((g) => g.sources.map((s) => ({ name: s.name, href: s.href, ...(s.mark ? { logo: s.mark.src } : {}) })))

  return {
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
