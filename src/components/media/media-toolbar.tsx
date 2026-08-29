'use client'

import React from 'react'
import { ArrowUpDown, ChevronDown, Search } from 'lucide-react'

import { cn } from '@/lib/utils'

export type MediaTypeTab = 'all' | 'image' | 'video' | 'document' | 'unused'
export type MediaSortKey = 'newest' | 'oldest' | 'largest' | 'name'

export const MEDIA_SORTS: MediaSortKey[] = ['newest', 'oldest', 'largest', 'name']

/**
 * Type tabs, search and sort — the one control strip over any media grid.
 *
 * The library page and the compose picker show the same three controls over the
 * same files, so they are one component rather than two that drift. The tab set
 * is a prop because the picker has nothing to do with the page's "unused" tab:
 * you are choosing what to attach, not auditing what nothing uses.
 */
export function MediaToolbar({
  tabs,
  counts,
  activeTab,
  onTabChange,
  query,
  onQueryChange,
  sort,
  onSortChange,
  labels,
  className,
}: {
  tabs: MediaTypeTab[]
  counts: Record<MediaTypeTab, number>
  activeTab: MediaTypeTab
  onTabChange: (tab: MediaTypeTab) => void
  query: string
  onQueryChange: (query: string) => void
  sort: MediaSortKey
  onSortChange: (sort: MediaSortKey) => void
  labels: {
    tab: (tab: MediaTypeTab) => string
    sort: (sort: MediaSortKey) => string
    sortLabel: string
    searchPlaceholder: string
  }
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-4', className)}>
      {/* Five segments at their natural width are wider than a phone, and both
          callers sit in a frame that clips, so the last tabs were unreachable.
          The strip scrolls instead; the negative margin gives its hard shadow
          back the 2px that `overflow-x` would otherwise clip. */}
      <div className="min-w-0 max-w-full overflow-x-auto pb-[3px] -mb-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max items-stretch border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] overflow-hidden">
          {tabs.map((tab, i) => {
            const active = tab === activeTab
            return (
              <button
                key={tab}
                type="button"
                onClick={() => onTabChange(tab)}
                aria-pressed={active}
                className={cn(
                  'shrink-0 whitespace-nowrap flex items-center gap-[7px] px-[13px] py-[8px] font-sans text-[13px] transition-colors',
                  i < tabs.length - 1 && 'border-r-[1.5px] border-ink',
                  active
                    ? 'bg-flame-tint text-ink font-semibold'
                    : 'bg-paper text-ink-soft hover:bg-band'
                )}
              >
                {labels.tab(tab)}
                <span
                  className={cn(
                    'font-mono text-[10px] font-semibold tabular-nums',
                    active ? 'text-flame' : 'text-[#8C857D]'
                  )}
                >
                  {counts[tab]}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 w-[230px] max-w-full px-3 py-[8px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] focus-within:border-ink transition-colors">
          <Search className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={labels.searchPlaceholder}
            aria-label={labels.searchPlaceholder}
            className="w-full bg-transparent font-sans text-[13px] text-ink placeholder:text-ink-muted focus:outline-none"
          />
        </div>

        <div className="relative flex items-center gap-2 px-3 py-[8px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] focus-within:border-ink transition-colors">
          <ArrowUpDown className="w-[13px] h-[13px] shrink-0 text-[#8C857D]" />
          <select
            value={sort}
            onChange={(e) => onSortChange(e.target.value as MediaSortKey)}
            aria-label={labels.sortLabel}
            className="appearance-none bg-transparent pr-4 font-sans text-[13px] text-ink-soft focus:outline-none cursor-pointer"
          >
            {MEDIA_SORTS.map((key) => (
              <option key={key} value={key}>
                {labels.sort(key)}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 w-3 h-3 text-[#8C857D]" />
        </div>
      </div>
    </div>
  )
}

/**
 * Search, then type, then sort — in that order, because the tab counts have to
 * describe the searched set or they contradict the grid under them.
 */
export function filterAndSortMedia<
  T extends { name: string; type: string; url?: string; size: number; uploadedAt: Date; usedInPosts: number },
>(
  files: T[],
  {
    query,
    tab,
    sort,
    kindOf,
  }: {
    query: string
    tab: MediaTypeTab
    sort: MediaSortKey
    kindOf: (file: T) => string
  }
): { searched: T[]; counts: Record<MediaTypeTab, number>; visible: T[] } {
  const needle = query.trim().toLowerCase()
  const searched = needle ? files.filter((f) => f.name.toLowerCase().includes(needle)) : files

  const counts: Record<MediaTypeTab, number> = {
    all: searched.length,
    image: 0,
    video: 0,
    document: 0,
    unused: 0,
  }
  for (const file of searched) {
    const kind = kindOf(file)
    if (kind === 'image' || kind === 'video' || kind === 'document') counts[kind] += 1
    if (file.usedInPosts === 0) counts.unused += 1
  }

  const matching = searched.filter((file) => {
    if (tab === 'all') return true
    if (tab === 'unused') return file.usedInPosts === 0
    return kindOf(file) === tab
  })

  const visible = [...matching].sort((a, b) => {
    switch (sort) {
      case 'oldest':
        return a.uploadedAt.getTime() - b.uploadedAt.getTime()
      case 'largest':
        return b.size - a.size
      case 'name':
        return a.name.localeCompare(b.name)
      default:
        return b.uploadedAt.getTime() - a.uploadedAt.getTime()
    }
  })

  return { searched, counts, visible }
}
