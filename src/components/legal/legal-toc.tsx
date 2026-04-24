'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

interface LegalTocProps {
  items: { id: string; title: string }[]
}

export function LegalToc({ items }: LegalTocProps) {
  const [activeId, setActiveId] = useState(items[0]?.id || '')

  useEffect(() => {
    if (items.length === 0) return

    const ids = [...items.map(i => i.id), 'contact']
    const headings = ids
      .map(id => document.getElementById(id))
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

  const allItems = [...items, { id: 'contact', title: 'Contact' }]

  return (
    <aside className="hidden lg:block w-[220px] flex-shrink-0 h-fit sticky top-[105px]">
      <div className="border-l border-[#E5E2DC] pl-5 py-1 flex flex-col gap-3">
        <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
          On this page
        </span>
        <nav className="flex flex-col gap-2">
          {allItems.map((item) => {
            const active = activeId === item.id
            return (
              <a
                key={item.id}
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
            )
          })}
        </nav>
      </div>
    </aside>
  )
}
