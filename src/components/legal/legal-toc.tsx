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

  const allItems = [...items, { id: 'contact', title: 'contact' }]

  return (
    <aside className="hidden lg:block w-[200px] flex-shrink-0 h-fit sticky top-[105px]">
      <div className="space-y-2">
        <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase">
          on this page
        </span>
        <div className="h-px bg-[#1a1a1a]" />
        <nav className="space-y-0.5">
          {allItems.map((item) => {
            const active = activeId === item.id
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                className={cn(
                  'block font-jetbrains text-[11px] py-1 px-2.5 lowercase transition-colors',
                  active
                    ? 'text-palette-orange border-l-2 border-palette-orange -ml-px'
                    : 'text-[#6B7280] hover:text-[#FAFAFA]'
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
