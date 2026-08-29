'use client'

import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Sub, ToolTable, type ToolTableRow } from '@/components/docs/docs-primitives'

export interface ToolCategory {
  id: string
  /** Full heading above the category's table. */
  title: string
  /** Short label for the segmented control — the full title never fits. */
  tab: string
  rows: ToolTableRow[]
}

/**
 * The tool reference, with a category filter over it.
 *
 * Thirty-five tools in seven stacked tables is a wall: a reader who knows they
 * want the publishing tools scrolls past four unrelated tables to reach them.
 * The tabs pick one category, the text field matches on name and description
 * across all of them, and both narrow the same list rather than fighting.
 *
 * Filtering is client-side over data already in the payload — no request, and
 * the whole catalog is still in the server-rendered HTML for crawlers.
 */
export function ToolCatalog({
  categories,
  allLabel,
  filterPlaceholder,
  emptyLabel,
  headers,
}: {
  categories: ToolCategory[]
  allLabel: string
  filterPlaceholder: string
  emptyLabel: string
  headers: { name: string; kind: string; desc: string }
}) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  const total = useMemo(
    () => categories.reduce((sum, c) => sum + c.rows.length, 0),
    [categories]
  )

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return categories
      .filter((c) => activeId === null || c.id === activeId)
      .map((c) => ({
        ...c,
        rows: needle
          ? c.rows.filter(
              (r) =>
                r.name.toLowerCase().includes(needle) ||
                r.desc.toLowerCase().includes(needle)
            )
          : c.rows,
      }))
      .filter((c) => c.rows.length > 0)
  }, [categories, activeId, query])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex overflow-x-auto max-w-full border-[1.5px] border-ink rounded-[4px]">
          <TabButton
            label={allLabel}
            count={total}
            active={activeId === null}
            onClick={() => setActiveId(null)}
          />
          {categories.map((c) => (
            <TabButton
              key={c.id}
              label={c.tab}
              count={c.rows.length}
              active={activeId === c.id}
              onClick={() => setActiveId(c.id)}
            />
          ))}
        </div>

        <label className="flex items-center gap-2 w-full sm:w-[210px] px-[11px] py-[7px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] focus-within:border-ink transition-colors">
          <Search aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" strokeWidth={2} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={filterPlaceholder}
            aria-label={filterPlaceholder}
            className="w-full min-w-0 bg-transparent border-0 p-0 font-sans text-[12.5px] text-ink placeholder:text-ink-muted focus:outline-none"
          />
        </label>
      </div>

      {visible.length === 0 ? (
        <p className="px-4 py-6 bg-band border border-rule rounded-[4px] font-sans text-[13.5px] text-ink-muted text-center">
          {emptyLabel}
        </p>
      ) : (
        visible.map((c) => (
          <div key={c.id} className="flex flex-col gap-2.5">
            <Sub>{c.title}</Sub>
            <ToolTable rows={c.rows} headers={headers} />
          </div>
        ))
      )}
    </div>
  )
}

function TabButton({
  label,
  count,
  active,
  onClick,
}: {
  label: string
  count: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'shrink-0 flex items-center gap-1.5 px-3 py-2 border-r-[1.5px] border-ink last:border-r-0 transition-colors',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40 focus-visible:ring-inset',
        active ? 'bg-flame-tint' : 'bg-paper hover:bg-band'
      )}
    >
      <span
        className={cn(
          'font-sans text-[12.5px] whitespace-nowrap',
          active ? 'font-semibold text-ink' : 'text-ink-soft'
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          'font-mono text-[10px] font-semibold tabular-nums',
          active ? 'text-flame' : 'text-[#8C857D]'
        )}
      >
        {count}
      </span>
    </button>
  )
}
