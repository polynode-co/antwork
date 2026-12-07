/**
 * The client half of the docs navigation (`docs-nav.ts`): which tab a path is
 * under and which sidebar row it lights up. Its own module because the docs bar
 * and the sidebar are client components, and `docs-nav.ts` reads the message
 * catalogue.
 */

export type DocsTabKey = 'start' | 'tools' | 'api' | 'selfHosting' | 'changelog'

export const DOCS_TABS: ReadonlyArray<{ key: DocsTabKey; href: string }> = [
  { key: 'start', href: '/docs' },
  { key: 'tools', href: '/docs/mcp' },
  { key: 'api', href: '/docs/api' },
  { key: 'selfHosting', href: '/docs/self-hosting' },
  { key: 'changelog', href: '/changelog' },
]

/** Pages that belong to the Tools & agents tab, by path prefix. */
const TOOLS_PREFIXES = ['/docs/mcp', '/docs/cli', '/docs/zapier', '/docs/skills', '/docs/slack', '/docs/autopilot']

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/** The tab a path sits under. Takes next-intl's pathname, which has no locale prefix. */
export function docsTabOf(pathname: string): DocsTabKey {
  if (under(pathname, '/changelog')) return 'changelog'
  if (under(pathname, '/docs/api')) return 'api'
  if (under(pathname, '/docs/self-hosting')) return 'selfHosting'
  if (TOOLS_PREFIXES.some((p) => under(pathname, p))) return 'tools'
  return 'start'
}

/** The fields `currentNavHref` reads; `DocsNavGroup` from `docs-nav.ts` fits it. */
interface NavGroupLike {
  items: ReadonlyArray<{ href: string }>
}

/**
 * The row a path lights up: the exact page, else its nearest listed parent.
 * Rows with a `#section` and rows outside `/docs` never light up, so the five
 * networks do not all claim `/docs/platforms`.
 */
export function currentNavHref(groups: ReadonlyArray<NavGroupLike>, pathname: string): string | null {
  const candidates = groups
    .flatMap((g) => g.items.map((i) => i.href))
    .filter((href) => href.startsWith('/docs') && !href.includes('#'))
  if (candidates.includes(pathname)) return pathname
  const parents = candidates.filter((href) => href !== '/docs' && pathname.startsWith(`${href}/`))
  return parents.sort((a, b) => b.length - a.length)[0] ?? null
}
