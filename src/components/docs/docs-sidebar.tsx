'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Menu, X } from 'lucide-react'
import { Link, usePathname } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { docsIcon } from '@/components/docs/docs-icons'
import { MethodBadge } from '@/components/docs/docs-primitives'
import type { DocsNavSection } from '@/lib/docs-surfaces'

/**
 * The section's navigation: every docs page, grouped, with its icon and — for
 * an endpoint — its HTTP method.
 *
 * Nothing collapses. At nineteen pages in five groups the whole tree fits on a
 * laptop screen, and a reader should not have to know a page exists to find
 * the control that reveals it.
 *
 * Two placements, never both at once: the rail beside the article on large
 * screens, a drawer under the top bar below that. A phone with no way between
 * docs pages is how this section used to ship.
 */
export interface DocsSidebarProps {
  sections: DocsNavSection[]
  /** Page name by href, for the drawer's bar. */
  pageNames: Record<string, string>
}

function NavTree({
  sections,
  pathname,
  onNavigate,
}: {
  sections: DocsNavSection[]
  pathname: string
  onNavigate: () => void
}) {
  return (
    <nav className="flex flex-col gap-[22px]">
      {sections.map((section) => (
        <div key={section.key} className="flex flex-col gap-0.5">
          <span className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
            {section.label}
          </span>
          {section.pages.map((page) => {
            const current = pathname === page.href
            const Icon = docsIcon(page.key)
            return (
              <Link
                key={page.href}
                href={page.href}
                onClick={onNavigate}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 px-2.5 py-[7px] rounded-[4px] transition-colors',
                  current
                    ? 'bg-white shadow-[0_2px_0_#525252] outline outline-[1.5px] -outline-offset-[0.75px] outline-ink'
                    : 'hover:bg-white/70'
                )}
              >
                <Icon
                  aria-hidden="true"
                  className={cn('w-3.5 h-3.5 shrink-0', current ? 'text-flame' : 'text-ink-muted')}
                  strokeWidth={1.75}
                />
                <span
                  className={cn(
                    'flex-1 min-w-0 font-sans text-[13.5px] leading-[18px]',
                    current ? 'font-semibold text-ink' : 'text-ink-soft'
                  )}
                >
                  {page.label}
                </span>
                {page.method && <MethodBadge method={page.method} />}
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}


/**
 * The rail. Sticky under the top bar and full height. It returns the sticky
 * element itself: its containing block has to be the full-height column, or it
 * unpins after its own height.
 *
 * Only the tree scrolls, and it fades out at the bottom rather than being cut
 * mid-link ("Performance" sliced in half above the footer, 2026-10-23). The
 * "Something look wrong?" card that was pinned under it is now one line at the
 * foot of each article (`DocsPageLayout`): pinned, it sat over the tree on every
 * page and every screen size.
 */
export function DocsSidebarRail({ sections }: DocsSidebarProps) {
  const pathname = usePathname()
  return (
    <div className="sticky top-[60px] h-[calc(100vh-60px)] flex flex-col">
      <div className="docs-scrollbar flex-1 min-h-0 overflow-y-auto px-4 pt-7 pb-10 [mask-image:linear-gradient(to_bottom,#000_calc(100%-32px),transparent)]">
        <NavTree sections={sections} pathname={pathname} onNavigate={() => {}} />
      </div>
    </div>
  )
}

/** The drawer, under the top bar on small screens. */
export function DocsSidebarDrawer({ sections, pageNames }: DocsSidebarProps) {
  const t = useTranslations('docsChrome')
  const [open, setOpen] = useState(false)
  // next-intl's `usePathname` has no locale prefix, which is the form the nav stores.
  const pathname = usePathname()

  return (
    <div className="border-b border-[#D8D3C9] bg-band">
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
          <NavTree sections={sections} pathname={pathname} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}
