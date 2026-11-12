'use client'

import React from 'react'
import { ChevronDown, Search } from 'lucide-react'

import { cn } from '@/lib/utils'

export type MediaTypeTab = 'all' | 'image' | 'video' | 'document' | 'unused'
export type MediaSortKey = 'newest' | 'oldest' | 'largest' | 'name'

export const MEDIA_SORTS: MediaSortKey[] = ['newest', 'oldest', 'largest', 'name']

/**
 * Type tabs, search and sort: the one control strip over any media grid.
 *
 * The library page and the compose picker show the same three controls over the
 * same files, so they are one component rather than two that drift. The tab set
 * is a prop because the picker has nothing to do with the page's "unused" tab:
 * you are choosing what to attach, not auditing what nothing uses.
 *
 * The look is the v3 workspace pages' (Posts v3, Media v3): underlined tabs
 * with mono counts over a full-width search and a "Sort Newest" select.
 * `trailing` sits beside the sort (the page's Grid / List switch on a phone).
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
  trailing,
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
    tabsLabel: string
    sort: (sort: MediaSortKey) => string
    sortLabel: string
    searchPlaceholder: string
  }
  trailing?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col', className)}>
      {/* Five tabs at their natural width are wider than a phone, and both
          callers sit in a frame that clips, so the strip scrolls sideways. */}
      <div className="overflow-x-auto border-b border-rule [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max gap-6" role="tablist" aria-label={labels.tabsLabel}>
          {tabs.map((tab) => {
            const active = tab === activeTab
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(tab)}
                className={cn(
                  '-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 pb-2.5 pt-1 font-sans text-[13.5px] transition-colors',
                  active ? 'border-ink font-semibold text-ink' : 'border-transparent text-ink-soft hover:text-ink'
                )}
              >
                {labels.tab(tab)}
                <span
                  className={cn(
                    'font-mono text-[10.5px] tabular-nums',
                    active ? 'rounded-[3px] bg-band px-1.5 text-ink-soft' : 'text-ink-muted'
                  )}
                >
                  {counts[tab]}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 pt-4">
        <div className="flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-[4px] border border-rule-strong bg-white px-3 transition-colors focus-within:border-ink">
          <Search className="h-3.5 w-3.5 shrink-0 text-ink-warm" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={labels.searchPlaceholder}
            aria-label={labels.searchPlaceholder}
            className="w-full bg-transparent font-sans text-[13px] text-ink placeholder:text-ink-muted focus:outline-none"
          />
        </div>

        <label className="relative flex h-9 items-center gap-1.5 rounded-[4px] border border-rule-strong bg-white pl-3 pr-8 transition-colors focus-within:border-ink">
          <span className="font-sans text-[13px] text-ink-muted">{labels.sortLabel}</span>
          <select
            value={sort}
            onChange={(e) => onSortChange(e.target.value as MediaSortKey)}
            aria-label={labels.sortLabel}
            className="cursor-pointer appearance-none bg-transparent font-sans text-[13px] font-semibold text-ink focus:outline-none"
          >
            {MEDIA_SORTS.map((key) => (
              <option key={key} value={key}>
                {labels.sort(key)}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 h-3 w-3 text-ink-warm" />
        </label>

        {trailing}
      </div>
    </div>
  )
}

/**
 * Search, then type, then sort, in that order, because the tab counts have to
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
