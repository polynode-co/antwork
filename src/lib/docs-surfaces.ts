import type { LucideIcon } from 'lucide-react'
import { getMessages, createTranslator } from '@/lib/translations'
import { DOCS_ICON } from '@/components/docs/docs-icons'

/**
 * Every page under `/docs`, grouped the way the sidebar shows them, in reading
 * order.
 *
 * The catalogue: the search palette, the previous/next pair at the foot of each
 * page and the breadcrumb read it. The sidebar is curated separately
 * (`docs-nav.ts`) and links into these pages; on an API reference page it shows
 * the `rest` group from here. The
 * REST API used to be one page carrying nine topics; it is nine pages now, and
 * the endpoint pages carry their HTTP method so the sidebar can badge them.
 *
 * Icons live in `docs-icons.ts` rather than here because the sidebar is a
 * client component and this module pulls in the message catalogue: the server
 * hands the client the page `key`, and the client looks the icon up.
 *
 * `docs-index-coverage.test.ts` reads this file's source: a directory added
 * under `docs/` with no entry here fails, an entry pointing at a directory that
 * no longer exists fails, and every `key: …, icon:` entry must have a name,
 * lede and meta in both locales under `docsIndex.surfaces`.
 */
export type DocsSectionKey = 'start' | 'connect' | 'rest' | 'tools' | 'reference' | 'selfHosting' | 'help'

/** `DEL` / `PAT` rather than `DELETE` / `PATCH`: the sidebar badge is four characters wide at most. */
export type DocsMethod = 'GET' | 'POST' | 'DEL' | 'PAT' | 'PUT'

export interface DocsPage {
  href: string
  /** Key under `docsIndex.surfaces` for the name, lede and card meta. */
  key: string
  icon: LucideIcon
  method?: DocsMethod
}

export interface DocsSectionDef {
  key: DocsSectionKey
  pages: ReadonlyArray<DocsPage>
}

export const DOCS_SECTIONS: ReadonlyArray<DocsSectionDef> = [
  {
    key: 'start',
    pages: [
      { href: '/docs', key: 'index', icon: DOCS_ICON.index },
      { href: '/docs/quickstart', key: 'quickstart', icon: DOCS_ICON.quickstart },
    ],
  },
  {
    key: 'connect',
    pages: [
      { href: '/docs/mcp', key: 'mcp', icon: DOCS_ICON.mcp },
      { href: '/docs/mcp/auth', key: 'mcpAuth', icon: DOCS_ICON.mcpAuth },
      { href: '/docs/mcp/tools', key: 'mcpTools', icon: DOCS_ICON.mcpTools },
      { href: '/docs/autopilot', key: 'autopilot', icon: DOCS_ICON.autopilot },
      { href: '/docs/mcp/troubleshooting', key: 'mcpTroubleshooting', icon: DOCS_ICON.mcpTroubleshooting },
    ],
  },
  {
    key: 'rest',
    pages: [
      { href: '/docs/api', key: 'api', icon: DOCS_ICON.api },
      { href: '/docs/api/keys', key: 'apiKeys', icon: DOCS_ICON.apiKeys },
      { href: '/docs/api/create-post', key: 'apiCreate', icon: DOCS_ICON.apiCreate, method: 'POST' },
      { href: '/docs/api/get-post', key: 'apiGet', icon: DOCS_ICON.apiGet, method: 'GET' },
      { href: '/docs/api/list-posts', key: 'apiList', icon: DOCS_ICON.apiList, method: 'GET' },
      { href: '/docs/api/update-post', key: 'apiUpdate', icon: DOCS_ICON.apiUpdate, method: 'PAT' },
      { href: '/docs/api/send-post', key: 'apiSend', icon: DOCS_ICON.apiSend, method: 'POST' },
      { href: '/docs/api/batch', key: 'apiBatch', icon: DOCS_ICON.apiBatch, method: 'POST' },
      { href: '/docs/api/delete-post', key: 'apiDelete', icon: DOCS_ICON.apiDelete, method: 'DEL' },
      { href: '/docs/api/list-accounts', key: 'apiAccounts', icon: DOCS_ICON.apiAccounts, method: 'GET' },
      { href: '/docs/api/get-account', key: 'apiAccount', icon: DOCS_ICON.apiAccount, method: 'GET' },
      { href: '/docs/api/platform-posts', key: 'apiPlatformPosts', icon: DOCS_ICON.apiPlatformPosts, method: 'POST' },
      { href: '/docs/api/list-workspaces', key: 'apiWorkspaces', icon: DOCS_ICON.apiWorkspaces, method: 'GET' },
      { href: '/docs/api/create-workspace', key: 'apiWorkspaceCreate', icon: DOCS_ICON.apiWorkspaceCreate, method: 'POST' },
      { href: '/docs/api/update-workspace', key: 'apiWorkspaceUpdate', icon: DOCS_ICON.apiWorkspaceUpdate, method: 'PAT' },
      { href: '/docs/api/connect-urls', key: 'apiConnectUrls', icon: DOCS_ICON.apiConnectUrls, method: 'GET' },
      { href: '/docs/api/platforms', key: 'apiPlatforms', icon: DOCS_ICON.apiPlatforms, method: 'GET' },
      { href: '/docs/api/performance', key: 'apiPerformance', icon: DOCS_ICON.apiPerformance, method: 'GET' },
      { href: '/docs/api/daily', key: 'apiDaily', icon: DOCS_ICON.apiDaily, method: 'GET' },
      { href: '/docs/api/usage', key: 'apiUsage', icon: DOCS_ICON.apiUsage, method: 'GET' },
      { href: '/docs/api/list-media', key: 'apiMedia', icon: DOCS_ICON.apiMedia, method: 'GET' },
      { href: '/docs/api/upload-media', key: 'apiMediaUpload', icon: DOCS_ICON.apiMediaUpload, method: 'POST' },
      { href: '/docs/api/delete-media', key: 'apiMediaDelete', icon: DOCS_ICON.apiMediaDelete, method: 'DEL' },
      { href: '/docs/api/webhooks', key: 'apiWebhooks', icon: DOCS_ICON.apiWebhooks },
      { href: '/docs/api/idempotency', key: 'apiIdempotency', icon: DOCS_ICON.apiIdempotency },
      { href: '/docs/api/errors', key: 'apiErrors', icon: DOCS_ICON.apiErrors },
    ],
  },
  {
    key: 'tools',
    pages: [
      { href: '/docs/cli', key: 'cli', icon: DOCS_ICON.cli },
      { href: '/docs/skills', key: 'skills', icon: DOCS_ICON.skills },
      { href: '/docs/zapier', key: 'zapier', icon: DOCS_ICON.zapier },
      { href: '/docs/slack', key: 'slack', icon: DOCS_ICON.slack },
    ],
  },
  {
    key: 'reference',
    pages: [
      { href: '/docs/platforms', key: 'platforms', icon: DOCS_ICON.platforms },
      { href: '/docs/instagram-professional', key: 'instagramProfessional', icon: DOCS_ICON.instagramProfessional },
      { href: '/docs/limits', key: 'limits', icon: DOCS_ICON.limits },
    ],
  },
  {
    // The README's "Running it yourself", a page per step. The overview is the
    // summary; each step page carries the README's own text for that step.
    key: 'selfHosting',
    pages: [
      { href: '/docs/self-hosting', key: 'selfHosting', icon: DOCS_ICON.selfHosting },
      { href: '/docs/self-hosting/run-locally', key: 'shLocal', icon: DOCS_ICON.shLocal },
      { href: '/docs/self-hosting/firebase', key: 'shFirebase', icon: DOCS_ICON.shFirebase },
      { href: '/docs/self-hosting/platform-apps', key: 'shApps', icon: DOCS_ICON.shApps },
      { href: '/docs/self-hosting/scheduled-publishing', key: 'shScheduling', icon: DOCS_ICON.shScheduling },
      { href: '/docs/self-hosting/configuration', key: 'shConfig', icon: DOCS_ICON.shConfig },
      { href: '/docs/self-hosting/upgrades', key: 'shUpgrades', icon: DOCS_ICON.shUpgrades },
    ],
  },
  {
    // Social accounts and posts. Connecting an AI client has its own page
    // under `connect`.
    key: 'help',
    pages: [
      { href: '/docs/troubleshooting', key: 'troubleshooting', icon: DOCS_ICON.troubleshooting },
      { href: '/docs/troubleshooting/connect-account', key: 'tsConnect', icon: DOCS_ICON.tsConnect },
      { href: '/docs/troubleshooting/instagram-connect', key: 'tsInstagramConnect', icon: DOCS_ICON.tsInstagramConnect },
      { href: '/docs/troubleshooting/facebook-connect', key: 'tsFacebookConnect', icon: DOCS_ICON.tsFacebookConnect },
      { href: '/docs/troubleshooting/account-disconnected', key: 'tsDisconnected', icon: DOCS_ICON.tsDisconnected },
      { href: '/docs/troubleshooting/instagram-disconnected', key: 'tsInstagram', icon: DOCS_ICON.tsInstagram },
      { href: '/docs/troubleshooting/sign-in', key: 'tsSignIn', icon: DOCS_ICON.tsSignIn },
      { href: '/docs/troubleshooting/post-failed', key: 'tsPostFailed', icon: DOCS_ICON.tsPostFailed },
      { href: '/docs/troubleshooting/plan-limits', key: 'tsPlanLimits', icon: DOCS_ICON.tsPlanLimits },
      { href: '/docs/troubleshooting/comments', key: 'tsComments', icon: DOCS_ICON.tsComments },
      { href: '/docs/troubleshooting/media', key: 'tsMedia', icon: DOCS_ICON.tsMedia },
      { href: '/docs/troubleshooting/autopilot', key: 'tsAutopilot', icon: DOCS_ICON.tsAutopilot },
    ],
  },
]

/** Every docs URL, flat, in reading order. Drives prev/next. */
export const DOCS_READING_ORDER: ReadonlyArray<DocsPage> = DOCS_SECTIONS.flatMap((s) => s.pages)

/** A page as the client sees it: serialisable, named, no component in it. */
export interface DocsNavPage {
  href: string
  key: string
  label: string
  method?: DocsMethod
  /** The section's name, for the search palette's grouping. */
  section: string
}

export interface DocsNavSection {
  key: DocsSectionKey
  label: string
  pages: DocsNavPage[]
}

function translators(locale: string) {
  const messages = getMessages(locale)
  const surfaces = createTranslator(messages, 'docsIndex.surfaces')
  const sections = createTranslator(messages, 'docsIndex.sections')
  return { name: (key: string) => surfaces(`${key}.name`), section: (key: string) => sections(key) }
}

/** The sidebar's tree, labelled. Which entry is current is decided client-side. */
export function docsNavTree(locale: string): DocsNavSection[] {
  const t = translators(locale)
  return DOCS_SECTIONS.map((s) => ({
    key: s.key,
    label: t.section(s.key),
    pages: s.pages.map((p) => ({
      href: p.href,
      key: p.key,
      label: t.name(p.key),
      method: p.method,
      section: t.section(s.key),
    })),
  }))
}

/** Every page's name, keyed by href. The mobile bar names the current page. */
export function docsPageNames(locale: string): Record<string, string> {
  const t = translators(locale)
  return Object.fromEntries(DOCS_READING_ORDER.map((p) => [p.href, t.name(p.key)]))
}

/** The section a page sits in, named. The breadcrumb's middle crumb. */
export function docsSectionOf(locale: string, href: string): string | null {
  const section = DOCS_SECTIONS.find((s) => s.pages.some((p) => p.href === href))
  return section ? translators(locale).section(section.key) : null
}

/** The pages either side of `currentHref`, for the foot of the page. */
export function docsNeighbours(locale: string, currentHref: string) {
  const t = translators(locale)
  const i = DOCS_READING_ORDER.findIndex((p) => p.href === currentHref)
  if (i === -1) return { prev: null, next: null }
  const at = (n: number) => {
    const p = DOCS_READING_ORDER[n]
    return p ? { href: p.href, label: t.name(p.key) } : null
  }
  return { prev: at(i - 1), next: at(i + 1) }
}
