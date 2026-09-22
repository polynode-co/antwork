import { BookOpen, Code2, Gauge, Layers, Puzzle, Terminal, type LucideIcon } from 'lucide-react'
import { getMessages, createTranslator } from '@/lib/translations'

/**
 * The pages under `/docs`, in reading order.
 *
 * One list, three readers now: the cards on `/docs`, the sidebar in
 * `docs/layout.tsx`, and the prev/next pair at the foot of each page. It used
 * to live inside `docs/page.tsx`, which made the index the only surface that
 * knew the section had four pages — so a reader who landed on `/docs/limits`
 * from a search result could see its own headings and nothing else, and
 * `/docs/limits` had exactly one inbound link in the whole site.
 *
 * `children` exists because `/docs/mcp` was one page carrying seven topics and
 * a 37-tool catalogue. Splitting it is what gives the sidebar something to
 * hold, and a flat list of seven siblings would have hidden that four of them
 * are one subject.
 *
 * `docs-index-coverage.test.ts` reads this file, at both levels: a directory
 * added under `docs/` with no entry here fails, and an entry pointing at a
 * directory that no longer exists fails too.
 */
export type DocsGroup = 'ways' | 'rules' | 'more'

export interface DocsSurface {
  href: string
  /** Key under `docsIndex.surfaces` for the name, lede and card meta. */
  key: string
  icon: LucideIcon
  /**
   * Which heading this sits under on `/docs`.
   *
   * The index used to be one flat grid of cards under a headline that said
   * "Three ways to drive Antwork" while listing five — and only two of the five
   * are a way to drive anything. Grouping is what makes the count true and
   * stops the fifth card reading as a hole in a two-column grid.
   */
  group: DocsGroup
  children?: ReadonlyArray<{ href: string; key: string }>
}

/** Group order on the index. */
export const DOCS_GROUPS: ReadonlyArray<DocsGroup> = ['ways', 'rules', 'more']

export const DOCS_SURFACES: ReadonlyArray<DocsSurface> = [
  {
    href: '/docs/mcp',
    key: 'mcp',
    icon: BookOpen,
    group: 'ways',
    children: [
      { href: '/docs/mcp', key: 'mcpConnect' },
      { href: '/docs/mcp/auth', key: 'mcpAuth' },
      { href: '/docs/mcp/tools', key: 'mcpTools' },
      { href: '/docs/mcp/troubleshooting', key: 'mcpTroubleshooting' },
    ],
  },
  { href: '/docs/cli', key: 'cli', icon: Terminal, group: 'ways' },
  { href: '/docs/api', key: 'api', icon: Code2, group: 'ways' },
  { href: '/docs/platforms', key: 'platforms', icon: Layers, group: 'rules' },
  { href: '/docs/limits', key: 'limits', icon: Gauge, group: 'rules' },
  { href: '/docs/skills', key: 'skills', icon: Puzzle, group: 'more' },
]

/** Every docs URL, flat, in reading order. Drives prev/next. */
export const DOCS_READING_ORDER: ReadonlyArray<{ href: string; key: string }> = [
  { href: '/docs', key: 'index' },
  ...DOCS_SURFACES.flatMap((s) =>
    s.children ? s.children.map((c) => ({ href: c.href, key: c.key })) : [{ href: s.href, key: s.key }]
  ),
]

export interface DocsNavGroup {
  href: string
  label: string
  children?: { href: string; label: string }[]
}

function surfaceName(locale: string) {
  const t = createTranslator(getMessages(locale), 'docsIndex.surfaces')
  return (key: string) => t(`${key}.name`)
}

/**
 * The sidebar's tree, labelled but not yet resolved against a page.
 *
 * Names come from `docsIndex.surfaces.<key>.name`, the same strings the index
 * cards use, so the two can never disagree about what a page is called.
 *
 * Which entry is current is decided in the component from `usePathname`, not
 * here: a server layout is not handed the pathname, and the alternatives are a
 * header set in the proxy or making this whole module client-side. The labels
 * need the message catalogue, so the split falls here.
 */
export function docsNavTree(locale: string): DocsNavGroup[] {
  const name = surfaceName(locale)
  // `/docs` leads the sidebar but is not in DOCS_SURFACES: that list is also
  // the index's own card grid, and a card linking to the page it is on would
  // be the one broken row on it.
  const index: DocsNavGroup = { href: '/docs', label: name('index') }
  return [index, ...DOCS_SURFACES.map((s) => ({
    href: s.href,
    label: name(s.key),
    children: s.children?.map((c) => ({ href: c.href, label: name(c.key) })),
  }))]
}

/** Every page's name, keyed by href. The mobile bar names the current page. */
export function docsPageNames(locale: string): Record<string, string> {
  const name = surfaceName(locale)
  return Object.fromEntries(DOCS_READING_ORDER.map((p) => [p.href, name(p.key)]))
}

/** The pages either side of `currentHref`, for the foot of the page. */
export function docsNeighbours(locale: string, currentHref: string) {
  const name = surfaceName(locale)
  const i = DOCS_READING_ORDER.findIndex((p) => p.href === currentHref)
  if (i === -1) return { prev: null, next: null }
  const at = (n: number) => {
    const p = DOCS_READING_ORDER[n]
    return p ? { href: p.href, label: name(p.key) } : null
  }
  return { prev: at(i - 1), next: at(i + 1) }
}
