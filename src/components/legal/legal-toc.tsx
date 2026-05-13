'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

export interface LegalTocItem {
  id: string
  title: string
  /** Optional nested entries (e.g. per-client subsections under "Quick start").
   *  Renders indented under the parent and participates in scroll-spy. */
  subItems?: { id: string; title: string }[]
}

interface LegalTocProps {
  items: LegalTocItem[]
  /** Override the hardcoded "Contact" label appended at the end. */
  contactLabel?: string
  /** Override the hardcoded "On this page" header. */
  headerLabel?: string
}

export function LegalToc({ items, contactLabel = 'Contact', headerLabel = 'On this page' }: LegalTocProps) {
  const [activeId, setActiveId] = useState(items[0]?.id || '')

  useEffect(() => {
    if (items.length === 0) return

    // Include sub-item ids so scroll-spy highlights e.g. "Cursor" when the
    // user scrolls into that ClientInstallBlock, not just "Quick start".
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

  const allItems: LegalTocItem[] = [...items, { id: 'contact', title: contactLabel }]

  return (
    <aside className="hidden lg:block w-[220px] flex-shrink-0 h-fit sticky top-[105px]">
      <div className="border-l border-[#E5E2DC] pl-5 py-1 flex flex-col gap-3">
        <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
          {headerLabel}
        </span>
        <nav className="flex flex-col gap-2">
          {allItems.map((item) => {
            const active = activeId === item.id
            return (
              <div key={item.id} className="flex flex-col gap-1.5">
                <a
                  href={`#${item.id}`}
                  className={cn(
                    'block font-sans text-[13px] leading-[1.4] transition-colors',
                    active
                      ? 'text-[#FF6D1F] font-semibold'
                      : 'text-[#777777] hover:text-[#1A1A1A]'
                  )}
                >
                  {item.title}
                </a>
                {item.subItems && item.subItems.length > 0 ? (
                  <div className="flex flex-col gap-1 pl-3 border-l border-[#E5E2DC]">
                    {item.subItems.map((sub) => {
                      const subActive = activeId === sub.id
                      return (
                        <a
                          key={sub.id}
                          href={`#${sub.id}`}
                          className={cn(
                            'block font-sans text-[12px] leading-[1.4] transition-colors',
                            subActive
                              ? 'text-[#FF6D1F] font-semibold'
                              : 'text-[#999999] hover:text-[#1A1A1A]'
                          )}
                        >
                          {sub.title}
                        </a>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            )
          })}
        </nav>
      </div>
    </aside>
  )
}
