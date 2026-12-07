'use client'

import { Link, usePathname } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { DocsSearchTrigger, type DocsSearchEntry } from '@/components/docs/docs-search'
import { docsTabOf, type DocsTabKey } from '@/lib/docs-nav-match'
import { REPOSITORY_URL } from '@/lib/repository'

/**
 * The docs bar, under the site header: search (⌘K), the five tabs and the
 * repository. The site header above it carries the product (sign in, start
 * free, language), so this bar carries only what a reader looks things up with.
 *
 * On a phone it stacks: the search on its own row, the tabs scrolling sideways
 * under it.
 */
export function DocsBar({
  searchEntries,
  tabs,
  navLabel,
}: {
  searchEntries: DocsSearchEntry[]
  tabs: { key: DocsTabKey; href: string; label: string }[]
  navLabel: string
}) {
  const pathname = usePathname()
  const active = docsTabOf(pathname)

  return (
    <div className="lg:sticky lg:top-[var(--docs-header-h)] z-40 bg-band border-b border-rule">
      <div className="flex flex-col lg:flex-row lg:items-center lg:h-[52px] lg:gap-6 lg:px-10">
        <div className="px-4 pt-3 pb-1 lg:p-0">
          <DocsSearchTrigger entries={searchEntries} />
        </div>
        <nav
          aria-label={navLabel}
          className="docs-scrollbar flex items-stretch gap-1 h-[46px] lg:h-full px-2 lg:px-0 overflow-x-auto lg:flex-1"
        >
          {tabs.map((tab) => {
            const current = tab.key === active
            return (
              <Link
                key={tab.key}
                href={tab.href as never}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'shrink-0 flex items-center px-3 border-b-2 font-sans text-[14px] whitespace-nowrap transition-colors',
                  current
                    ? 'border-flame font-semibold text-ink'
                    : 'border-transparent text-ink-soft hover:text-ink'
                )}
              >
                {tab.label}
              </Link>
            )
          })}
          <a
            href={REPOSITORY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 flex items-center px-3 lg:px-0 lg:ml-auto font-sans text-[13px] text-ink-soft hover:text-ink whitespace-nowrap transition-colors"
          >
            GitHub ↗
          </a>
        </nav>
      </div>
    </div>
  )
}
