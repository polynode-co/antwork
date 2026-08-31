import { BookOpen, Gauge, Layers, Terminal, type LucideIcon } from 'lucide-react'
import { getMessages, createTranslator } from '@/lib/translations'

/**
 * The pages under `/docs`, in reading order.
 *
 * One list, two readers: the cards on `/docs` and the section rail on every
 * page beneath it. It used to live inside `docs/page.tsx`, which made the index
 * the only surface that knew the section had four pages — so a reader who
 * landed on `/docs/limits` from a search result could see its own headings and
 * nothing else, and `/docs/limits` had exactly one inbound link in the whole
 * site.
 *
 * `docs-index-coverage.test.ts` reads this file: a directory added under
 * `docs/` with no entry here fails, and an entry pointing at a directory that
 * no longer exists fails too.
 */
export const DOCS_SURFACES: ReadonlyArray<{
  href: string
  key: string
  icon: LucideIcon
}> = [
  { href: '/docs/mcp', key: 'mcp', icon: BookOpen },
  { href: '/docs/cli', key: 'cli', icon: Terminal },
  { href: '/docs/platforms', key: 'platforms', icon: Layers },
  { href: '/docs/limits', key: 'limits', icon: Gauge },
]

export interface DocsSectionNavItem {
  href: string
  label: string
  current: boolean
}

/**
 * The rail's section list for one page.
 *
 * Titles come from `docsIndex.surfaces.<key>.name`, the same strings the cards
 * use, so the two never disagree about what a page is called.
 */
export function docsSectionNav(locale: string, currentHref: string): DocsSectionNavItem[] {
  const t = createTranslator(getMessages(locale), 'docsIndex.surfaces')
  return DOCS_SURFACES.map((s) => ({
    href: s.href,
    label: t(`${s.key}.name`),
    current: s.href === currentHref,
  }))
}
