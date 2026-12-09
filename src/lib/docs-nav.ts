import { getMessages, createTranslator } from '@/lib/translations'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'
import { REPOSITORY_URL } from '@/lib/repository'
import { DOCS_SECTIONS, type DocsMethod } from '@/lib/docs-surfaces'
import { DOCS_TABS, type DocsTabKey } from '@/lib/docs-nav-match'

/**
 * The docs' navigation: the tabs in the docs bar and the sidebar beside every
 * page.
 *
 * `docs-surfaces.ts` is the catalogue of every page (search, previous/next,
 * breadcrumbs). This file is the curated way in: five tabs, and a sidebar
 * grouped by what a reader came to do. An API reference page swaps the sidebar
 * for the endpoint list, which is too long to sit beside every other page.
 *
 * Hrefs here may carry a `#section` (a network on `/docs/platforms`) or point
 * outside `/docs` (the changelog, the repository's own documents). A page that
 * the sidebar does not list still lights up its nearest parent: `/docs/mcp/auth`
 * marks "MCP server".
 */

const repoFile = (file: string) => `${REPOSITORY_URL}/blob/dev/${file}`

interface NavItemDef {
  /** Key under `docsNav.items`. */
  key: string
  href: string
  /** Key into `DOCS_ICON`. Only the Tools & agents rows carry one. */
  icon?: string
  /** A "see all" row, set quieter than the pages above it. */
  more?: boolean
}

interface NavGroupDef {
  key: 'start' | 'tools' | 'networks' | 'help' | 'selfHosting' | 'project'
  items: ReadonlyArray<NavItemDef>
}

/** The five networks the sidebar names; the rest are one link away. */
const SIDEBAR_NETWORKS = ['linkedin', 'instagram', 'tiktok', 'youtube', 'x'] as const

export const DOCS_SIDEBAR: ReadonlyArray<NavGroupDef> = [
  {
    key: 'start',
    items: [
      { key: 'overview', href: '/docs' },
      { key: 'quickstart', href: '/docs/quickstart' },
      { key: 'connectAi', href: '/docs/mcp#quick-start' },
      { key: 'connectAccounts', href: '/docs/troubleshooting/connect-account' },
      { key: 'instagramConnect', href: '/docs/troubleshooting/instagram-connect' },
      { key: 'facebookConnect', href: '/docs/troubleshooting/facebook-connect' },
      { key: 'limits', href: '/docs/limits' },
      { key: 'troubleshooting', href: '/docs/troubleshooting' },
    ],
  },
  {
    key: 'tools',
    items: [
      { key: 'integrationTools', href: '/docs/mcp/tools', icon: 'mcpTools' },
      { key: 'mcp', href: '/docs/mcp', icon: 'mcp' },
      { key: 'cli', href: '/docs/cli', icon: 'cli' },
      { key: 'api', href: '/docs/api', icon: 'api' },
      { key: 'noCode', href: '/docs/zapier', icon: 'zapier' },
      { key: 'claudeCode', href: '/automate/claude-code', icon: 'claudeCode' },
      { key: 'agents', href: '/docs/skills', icon: 'agents' },
      { key: 'autopilot', href: '/docs/autopilot', icon: 'autopilot' },
      { key: 'webhooks', href: '/docs/api/webhooks', icon: 'apiWebhooks' },
    ],
  },
  {
    key: 'networks',
    items: [
      ...SIDEBAR_NETWORKS.map((p) => ({ key: p, href: `/docs/platforms#${p}` })),
      { key: 'allNetworks', href: '/docs/platforms', more: true },
    ],
  },
  {
    // The troubleshooting pages people are sent to most, by how many hit each.
    key: 'help',
    items: [
      { key: 'tsPostFailed', href: '/docs/troubleshooting/post-failed' },
      { key: 'tsDisconnected', href: '/docs/troubleshooting/account-disconnected' },
      { key: 'tsSignIn', href: '/docs/troubleshooting/sign-in' },
      { key: 'tsPlanLimits', href: '/docs/troubleshooting/plan-limits' },
      { key: 'tsComments', href: '/docs/troubleshooting/comments' },
      { key: 'tsMedia', href: '/docs/troubleshooting/media' },
      { key: 'allTroubleshooting', href: '/docs/troubleshooting', more: true },
    ],
  },
  {
    key: 'selfHosting',
    items: [
      { key: 'selfHosting', href: '/docs/self-hosting' },
      { key: 'shLocal', href: '/docs/self-hosting/run-locally' },
      { key: 'shFirebase', href: '/docs/self-hosting/firebase' },
      { key: 'shApps', href: '/docs/self-hosting/platform-apps' },
      { key: 'shScheduling', href: '/docs/self-hosting/scheduled-publishing' },
      { key: 'shConfig', href: '/docs/self-hosting/configuration' },
      { key: 'shUpgrades', href: '/docs/self-hosting/upgrades' },
    ],
  },
  {
    key: 'project',
    items: [
      { key: 'contributing', href: repoFile('CONTRIBUTING.md') },
      { key: 'security', href: repoFile('SECURITY.md') },
      { key: 'licence', href: repoFile('TRADEMARKS.md') },
      { key: 'changelog', href: '/changelog' },
    ],
  },
]

/** A sidebar row as the client sees it: serialisable, labelled. */
export interface DocsNavItem {
  href: string
  label: string
  icon?: string
  method?: DocsMethod
  more?: boolean
}

export interface DocsNavGroup {
  key: string
  label: string
  items: DocsNavItem[]
}

export interface DocsNav {
  /** Every page outside the API reference. */
  main: DocsNavGroup[]
  /** The API reference tab: the endpoint list. */
  api: DocsNavGroup[]
  tabs: { key: DocsTabKey; href: string; label: string }[]
}

/** The labelled navigation for a locale. The client picks the tree by path. */
export function docsNav(locale: string): DocsNav {
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsNav')
  const surfaces = createTranslator(messages, 'docsIndex.surfaces')
  const sections = createTranslator(messages, 'docsIndex.sections')

  const main = DOCS_SIDEBAR.map((g) => ({
    key: g.key,
    label: t(`groups.${g.key}`),
    items: g.items.map((i) => ({
      href: i.href,
      label: i.key === 'allNetworks' ? t('items.allNetworks', { count: String(PUBLIC_PLATFORMS.length) }) : t(`items.${i.key}`),
      ...(i.icon ? { icon: i.icon } : {}),
      ...(i.more ? { more: true } : {}),
    })),
  }))

  const rest = DOCS_SECTIONS.find((s) => s.key === 'rest')
  const api = rest
    ? [
        {
          key: 'rest',
          label: sections('rest'),
          items: rest.pages.map((p) => ({
            href: p.href,
            label: surfaces(`${p.key}.name`),
            icon: p.key,
            ...(p.method ? { method: p.method } : {}),
          })),
        },
      ]
    : []

  const tabs = DOCS_TABS.map((tab) => ({ ...tab, label: t(`tabs.${tab.key}`) }))
  return { main, api, tabs }
}
