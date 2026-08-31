'use client'

import { useEffect, useState } from 'react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import type { DocsSectionNavItem } from '@/lib/docs-surfaces'

export interface DocsTocItem {
  id: string
  title: string
  /** Mono note on the right of the row — "35 tools", "4 scopes". */
  meta?: string
  /** Optional nested entries (e.g. per-client subsections under "Quick start").
   *  Renders indented under the parent and participates in scroll-spy. */
  subItems?: { id: string; title: string }[]
}

interface DocsTocProps {
  items: DocsTocItem[]
  contactLabel?: string
  headerLabel?: string
  help?: { title: string; body: string }
  /** The other pages in the section. Rendered above the in-page index. */
  sectionNav?: DocsSectionNavItem[]
  sectionNavLabel?: string
}

/**
 * The docs rail — a numbered index, one row per section.
 *
 * The active row is a flame-tint block on a flame left rail, the same marker
 * the app sidebar and the calendar cards use, rather than the bolded mono the
 * rail used to rely on. At 11px, weight alone was not a position indicator.
 *
 * Split from `LegalToc` rather than restyled in place: the scroll-spy is the
 * same, but legal and docs no longer share a look, and changing the legal
 * pages was not the ask. The logic below is deliberately the same shape as
 * legal's so a fix to one is an obvious fix to the other.
 */
export function DocsToc({
  items,
  contactLabel = 'Contact',
  headerLabel = 'On this page',
  help,
  sectionNav,
  sectionNavLabel = 'Documentation',
}: DocsTocProps) {
  const [activeId, setActiveId] = useState(items[0]?.id || '')

  useEffect(() => {
    if (items.length === 0) return

    const ids = [
      ...items.flatMap((i) => [i.id, ...(i.subItems?.map((s) => s.id) ?? [])]),
      'contact',
    ]
    const headings = ids
      .map((id) => document.getElementById(id))
      .filter(Boolean) as HTMLElement[]

    const handleScroll = () => {
      const scrollY = window.scrollY + 140
      let current = items[0]?.id || ''
      for (const heading of headings) {
        if (heading.offsetTop <= scrollY) {
          current = heading.id
        }
      }
      setActiveId(current)
    }

    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [items])

  const allItems: DocsTocItem[] = [...items, { id: 'contact', title: contactLabel }]

  return (
    <aside className="hidden lg:flex w-[228px] shrink-0 h-fit sticky top-24 flex-col gap-3.5">
      {/* The section, before this page's own headings.
          Every docs page listed its own sections and nothing else, so the only
          surface that knew the section had four pages was the index — and a
          reader arriving on one from search had no way to see the other three
          without going back up. The current page is marked rather than linked
          away from. */}
      {sectionNav && sectionNav.length > 0 ? (
        <>
          <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
            {sectionNavLabel}
          </span>
          <span className="h-px bg-rule" />
          <nav className="flex flex-col gap-px">
            {sectionNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.current ? 'page' : undefined}
                className={cn(
                  'px-2.5 py-[7px] rounded-[3px] font-sans text-[13px] leading-[18px] transition-colors',
                  item.current
                    ? 'bg-band font-semibold text-ink'
                    : 'text-ink-soft hover:bg-band hover:text-ink'
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <span className="h-2" />
        </>
      ) : null}

      <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
        {headerLabel}
      </span>
      <span className="h-px bg-rule" />

      <nav className="flex flex-col gap-px">
        {allItems.map((item, i) => {
          const active = activeId === item.id
          const childActive = item.subItems?.some((s) => s.id === activeId)
          const on = active || childActive
          return (
            <div key={item.id} className="flex flex-col">
              <a
                href={`#${item.id}`}
                aria-current={on ? 'true' : undefined}
                className={cn(
                  'flex items-center gap-[11px] px-2.5 py-2 rounded-[3px] transition-colors',
                  on ? 'bg-flame-tint border-l-2 border-flame' : 'hover:bg-band'
                )}
              >
                <span
                  className={cn(
                    'shrink-0 font-mono text-[10px] font-semibold tabular-nums',
                    on ? 'text-flame' : 'text-[#D8D3C9]'
                  )}
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span
                  className={cn(
                    'flex-1 min-w-0 font-sans text-[13px] leading-[18px]',
                    on ? 'font-semibold text-ink' : 'text-ink-soft'
                  )}
                >
                  {item.title}
                </span>
                {item.meta && (
                  <span className="shrink-0 font-mono text-[9px] text-[#8C857D] whitespace-nowrap">
                    {item.meta}
                  </span>
                )}
              </a>
              {item.subItems && item.subItems.length > 0 ? (
                <div className="flex flex-col gap-1.5 py-1.5 pl-[34px]">
                  {item.subItems.map((sub) => (
                    <a
                      key={sub.id}
                      href={`#${sub.id}`}
                      className={cn(
                        'font-sans text-[12px] leading-[1.4] transition-colors',
                        activeId === sub.id
                          ? 'text-flame font-semibold'
                          : 'text-ink-muted hover:text-ink'
                      )}
                    >
                      {sub.title}
                    </a>
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </nav>

      {help && (
        <div className="flex flex-col gap-2 p-3.5 bg-band border border-[#D8D3C9] rounded-[4px]">
          <span className="font-sans text-[12.5px] font-semibold text-ink">{help.title}</span>
          <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">{help.body}</span>
        </div>
      )}
    </aside>
  )
}
