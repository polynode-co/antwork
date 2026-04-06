'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

export interface TocItem {
  id: string
  label: string
}

interface DocsTocProps {
  items: TocItem[]
}

export function DocsToc({ items }: DocsTocProps) {
  const [activeId, setActiveId] = useState<string>(items[0]?.id || '')

  useEffect(() => {
    if (items.length === 0) return

    const headings = items
      .map((item) => document.getElementById(item.id))
      .filter(Boolean) as HTMLElement[]

    const handleScroll = () => {
      const scrollY = window.scrollY + 120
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

  if (items.length === 0) return null

  return (
    <aside className="hidden lg:block w-[200px] flex-shrink-0 h-fit sticky top-[105px]">
      <div className="pl-2 pr-4 py-10 space-y-2.5">
        <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase">
          on this page
        </span>
        <div className="h-px bg-[#1a1a1a]" />
        <nav className="space-y-0.5">
          {items.map((item) => {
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
                {item.label}
              </a>
            )
          })}
        </nav>
      </div>
    </aside>
  )
}
