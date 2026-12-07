'use client'

import { useEffect, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'

export interface DocsTocItem {
  id: string
  title: string
  /** Mono note on the right of the row — "22 tools", "4 scopes". */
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
  contactLabel,
  headerLabel = 'On this page',
  help,
}: DocsTocProps) {
  const [activeId, setActiveId] = useState(items[0]?.id || '')

  // `contactLabel` is undefined on pages that do not render the contact
  // section, and a row pointing at an anchor that is not there is worse than
  // no row.
  const allItems: DocsTocItem[] = useMemo(
    () => (contactLabel ? [...items, { id: 'contact', title: contactLabel }] : items),
    [items, contactLabel]
  )

  useEffect(() => {
    if (allItems.length === 0) return

    const ids = allItems.flatMap((i) => [i.id, ...(i.subItems?.map((s) => s.id) ?? [])])
    const headings = ids
      .map((id) => document.getElementById(id))
      .filter(Boolean) as HTMLElement[]

    const handleScroll = () => {
      const scrollY = window.scrollY + 140
      let current = allItems[0]?.id || ''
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
  }, [allItems])


  return (
    <aside className="hidden xl:flex w-[208px] shrink-0 h-fit sticky top-[calc(var(--docs-header-h)+80px)] flex-col gap-2.5 order-last pt-1">
      <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D] pb-1">
        {headerLabel}
      </span>
      <nav className="flex flex-col">
        {allItems.map((item) => {
          const active = activeId === item.id
          const childActive = item.subItems?.some((s) => s.id === activeId)
          const on = active || childActive
          return (
            <div key={item.id} className="flex flex-col">
              <a
                href={`#${item.id}`}
                aria-current={on ? 'true' : undefined}
                className={cn(
                  'flex items-baseline gap-2 py-[5px] pl-2.5 font-sans text-[13px] leading-[18px] transition-colors',
                  on
                    ? 'border-l-2 border-flame -ml-px font-semibold text-ink'
                    : 'border-l border-[#D8D3C9] text-ink-muted hover:text-ink'
                )}
              >
                <span className="flex-1 min-w-0">{item.title}</span>
                {item.meta && (
                  <span className="shrink-0 font-mono text-[9px] text-[#8C857D] whitespace-nowrap">{item.meta}</span>
                )}
              </a>
              {item.subItems && item.subItems.length > 0 ? (
                <div className="flex flex-col border-l border-[#D8D3C9]">
                  {item.subItems.map((sub) => (
                    <a
                      key={sub.id}
                      href={`#${sub.id}`}
                      className={cn(
                        'py-1 pl-5 font-sans text-[12px] leading-[1.4] transition-colors',
                        activeId === sub.id ? 'text-flame font-semibold' : 'text-ink-muted hover:text-ink'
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
        <div className="mt-3 flex flex-col gap-1.5 p-3.5 bg-white border border-[#D8D3C9] rounded-[4px]">
          <span className="font-sans text-[12.5px] font-semibold text-ink">{help.title}</span>
          <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">{help.body}</span>
        </div>
      )}
    </aside>
  )
}
