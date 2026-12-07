'use client'

import { Search } from 'lucide-react'
import { openDocsSearch } from '@/components/docs/docs-search'

/**
 * The docs home's big search. It is a button that opens the docs bar's palette
 * (`openDocsSearch`), so the page has one search with one index, not a second
 * one that could disagree with it.
 */
export function DocsHomeSearch({ placeholder }: { placeholder: string }) {
  return (
    <button
      type="button"
      onClick={openDocsSearch}
      aria-haspopup="dialog"
      className="w-full max-w-[640px] h-[52px] flex items-center gap-2.5 px-4 bg-paper border border-[#D8D3C9] rounded-[12px] text-left shadow-[0_1px_2px_rgba(26,26,26,0.04)] hover:border-ink-muted transition-colors"
    >
      <Search aria-hidden="true" className="w-[18px] h-[18px] shrink-0 text-[#8C857D]" strokeWidth={2} />
      <span className="flex-1 min-w-0 truncate font-sans text-[15px] text-[#8C857D]">{placeholder}</span>
      <kbd className="hidden sm:inline px-1.5 py-0.5 border border-[#D8D3C9] rounded-[5px] font-mono text-[11px] text-[#8C857D]">
        ⌘K
      </kbd>
    </button>
  )
}
