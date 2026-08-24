'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

export interface DocsTocItem {
  id: string
  title: string
  /** Optional nested entries (e.g. per-client subsections under "Quick start").
   *  Renders indented under the parent and participates in scroll-spy. */
  subItems?: { id: string; title: string }[]
}

interface DocsTocProps {
  items: DocsTocItem[]
  contactLabel?: string
  headerLabel?: string
}

/**
 * The docs rail — a numbered mono index rather than legal's ruled list.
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
    <aside className="hidden lg:flex w-[200px] shrink-0 h-fit sticky top-24 flex-col gap-3.5">
      <span className="font-mono text-[11px] tracking-[0.12em] text-[#A8A29B] uppercase">
        {headerLabel}
      </span>
      <span className="h-px bg-[#EAE7E0]" />
      <nav className="flex flex-col gap-3">
        {allItems.map((item, i) => {
          const active = activeId === item.id
          const childActive = item.subItems?.some((s) => s.id === activeId)
          return (
            <div key={item.id} className="flex flex-col gap-2">
              {/* Number in its own column so a title that wraps stays in a
                  block rather than running back under the digits. */}
              <a
                href={`#${item.id}`}
                className={cn(
                  'flex gap-2.5 font-mono text-[11px] tracking-[0.12em] uppercase transition-colors',
                  active || childActive
                    ? 'text-[#1A1A1A] font-bold'
                    : 'text-[#A8A29B] hover:text-[#1A1A1A]'
                )}
              >
                <span className="shrink-0">{String(i + 1).padStart(2, '0')}</span>
                <span className="leading-[1.5]">{item.title}</span>
              </a>
              {item.subItems && item.subItems.length > 0 ? (
                <div className="flex flex-col gap-1.5 pl-6">
                  {item.subItems.map((sub) => (
                    <a
                      key={sub.id}
                      href={`#${sub.id}`}
                      className={cn(
                        'font-sans text-[12px] leading-[1.4] transition-colors',
                        activeId === sub.id
                          ? 'text-[#FF6D1F]'
                          : 'text-[#A8A29B] hover:text-[#1A1A1A]'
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
    </aside>
  )
}
