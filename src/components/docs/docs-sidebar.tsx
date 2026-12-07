'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Menu, X } from 'lucide-react'
import { Link, usePathname } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { docsIcon } from '@/components/docs/docs-icons'
import { MethodBadge } from '@/components/docs/docs-primitives'
import type { DocsNavGroup } from '@/lib/docs-nav'
import { currentNavHref, docsTabOf } from '@/lib/docs-nav-match'

/**
 * The section's navigation: the curated groups from `docs-nav.ts`, or on an API
 * reference page the endpoint list with each HTTP method.
 *
 * Nothing collapses: a reader should not have to know a page exists to find
 * the control that reveals it.
 *
 * Two placements, never both at once: the rail beside the article on large
 * screens, a drawer under the docs bar below that. A phone with no way between
 * docs pages is how this section used to ship.
 */
export interface DocsSidebarProps {
  nav: { main: DocsNavGroup[]; api: DocsNavGroup[] }
  /** Page name by href, for the drawer's bar. */
  pageNames: Record<string, string>
}

function useTree(nav: DocsSidebarProps['nav']) {
  // next-intl's `usePathname` has no locale prefix, which is the form the nav stores.
  const pathname = usePathname()
  const groups = docsTabOf(pathname) === 'api' ? nav.api : nav.main
  return { pathname, groups, current: currentNavHref(groups, pathname) }
}

const rowClass = 'flex items-center gap-2.5 px-2.5 py-1.5 rounded-[6px] font-sans text-[13.5px] leading-[16px] transition-colors'

function NavTree({
  groups,
  current,
  onNavigate,
}: {
  groups: DocsNavGroup[]
  current: string | null
  onNavigate: () => void
}) {
  return (
    <nav className="flex flex-col gap-6">
      {groups.map((group) => (
        <div key={group.key} className="flex flex-col gap-0.5">
          <span className="pb-1.5 font-mono text-[11px] font-semibold tracking-[0.6px] uppercase text-[#8C857D]">
            {group.label}
          </span>
          {group.items.map((item) => {
            const isCurrent = item.href === current
            const Icon = item.icon ? docsIcon(item.icon) : null
            const className = cn(
              rowClass,
              isCurrent
                ? 'bg-flame-tint font-semibold text-flame'
                : item.more
                  ? 'text-[#8C857D] hover:text-ink hover:bg-band'
                  : 'text-ink-soft hover:text-ink hover:bg-band'
            )
            const body = (
              <>
                {Icon && (
                  <span className="w-[22px] shrink-0 flex justify-center">
                    <Icon
                      aria-hidden="true"
                      className={cn('w-3.5 h-3.5', isCurrent ? 'text-flame' : 'text-[#8C857D]')}
                      strokeWidth={1.75}
                    />
                  </span>
                )}
                <span className="flex-1 min-w-0">{item.label}</span>
                {item.method && <MethodBadge method={item.method} />}
              </>
            )
            return item.href.startsWith('/') ? (
              <Link
                key={item.href}
                href={item.href as never}
                onClick={onNavigate}
                aria-current={isCurrent ? 'page' : undefined}
                className={className}
              >
                {body}
              </Link>
            ) : (
              <a key={item.href} href={item.href} target="_blank" rel="noopener" className={className}>
                {body}
              </a>
            )
          })}
        </div>
      ))}
    </nav>
  )
}

/**
 * The rail. Sticky under the site header and the docs bar, full height. It
 * returns the sticky element itself: its containing block has to be the
 * full-height column, or it unpins after its own height.
 *
 * Only the tree scrolls, and it fades out at the bottom rather than being cut
 * mid-link.
 */
export function DocsSidebarRail({ nav }: DocsSidebarProps) {
  const { groups, current } = useTree(nav)
  return (
    <div className="sticky top-[calc(var(--docs-header-h)+53px)] h-[calc(100vh-var(--docs-header-h)-53px)] flex flex-col">
      <div className="docs-scrollbar flex-1 min-h-0 overflow-y-auto pl-10 pr-6 pt-8 pb-12 [mask-image:linear-gradient(to_bottom,#000_calc(100%-32px),transparent)]">
        <NavTree groups={groups} current={current} onNavigate={() => {}} />
      </div>
    </div>
  )
}

/** The drawer, under the top bar on small screens. */
export function DocsSidebarDrawer({ nav, pageNames }: DocsSidebarProps) {
  const t = useTranslations('docsChrome')
  const [open, setOpen] = useState(false)
  const { pathname, groups, current } = useTree(nav)

  return (
    <div className="border-b border-rule bg-paper">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-2.5 px-4 py-3 text-left"
      >
        {open ? (
          <X aria-hidden="true" className="w-4 h-4 shrink-0 text-ink-soft" strokeWidth={2} />
        ) : (
          <Menu aria-hidden="true" className="w-4 h-4 shrink-0 text-ink-soft" strokeWidth={2} />
        )}
        <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {t('menu')}
        </span>
        <span className="font-sans text-[13px] font-semibold text-ink truncate">{pageNames[pathname] ?? ''}</span>
      </button>
      {open && (
        <div className="docs-scrollbar max-h-[70vh] overflow-y-auto px-4 pb-5 flex flex-col gap-5">
          <NavTree groups={groups} current={current} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}
