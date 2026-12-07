'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import { useRouter } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { docsIcon } from '@/components/docs/docs-icons'
import { MethodBadge } from '@/components/docs/docs-primitives'
import type { DocsNavPage } from '@/lib/docs-surfaces'

export interface DocsSearchEntry extends DocsNavPage {
  /** The page's one-line description, searched as well as shown. */
  lede: string
}

/**
 * ⌘K search over the docs.
 *
 * It searches the pages — name, section, description, and for an endpoint its
 * method and path — rather than full text. Nineteen pages is a list you can
 * filter in the browser with no index to build or keep in step, and every hit
 * lands on a page whose "On this page" rail takes the reader the rest of the
 * way.
 */
function matches(entry: DocsSearchEntry, terms: string[]): boolean {
  const hay = `${entry.label} ${entry.section} ${entry.lede} ${entry.method ?? ''} ${entry.href}`.toLowerCase()
  return terms.every((term) => hay.includes(term))
}

/** The event that opens the palette from anywhere on the page (the docs home's big search). */
const OPEN_EVENT = 'antwork:docs-search'

export function openDocsSearch() {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

/**
 * The docs bar's search box, and the palette it opens. ⌘K and `openDocsSearch`
 * open the same palette, so the page has one search, not one per entry point.
 */
export function DocsSearchTrigger({ entries }: { entries: DocsSearchEntry[] }) {
  const t = useTranslations('docsChrome.search')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((v) => !v)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_EVENT, onOpen)
    }
  }, [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('label')}
        className="w-full lg:w-[300px] h-[34px] shrink-0 flex items-center gap-2 px-3 bg-paper border border-[#D8D3C9] rounded-[8px] text-left hover:border-ink-muted transition-colors"
      >
        <Search aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" strokeWidth={2} />
        <span className="flex-1 min-w-0 truncate font-sans text-[13px] text-[#8C857D]">{t('label')}</span>
        <kbd className="hidden md:inline font-mono text-[11px] text-[#8C857D]">⌘K</kbd>
      </button>
      {open && <SearchDialog entries={entries} onClose={() => setOpen(false)} />}
    </>
  )
}

function SearchDialog({ entries, onClose }: { entries: DocsSearchEntry[]; onClose: () => void }) {
  const t = useTranslations('docsChrome.search')
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const results = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    return terms.length ? entries.filter((e) => matches(e, terms)) : entries
  }, [entries, query])

  useEffect(() => {
    inputRef.current?.focus()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const go = useCallback(
    (entry: DocsSearchEntry | undefined) => {
      if (!entry) return
      onClose()
      router.push(entry.href)
    },
    [onClose, router]
  )

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
    else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setCursor((c) => Math.min(c + 1, results.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => Math.max(c - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      go(results[cursor])
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('label')}
      className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh] bg-ink/30"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-[560px] bg-paper border-[1.5px] border-ink rounded-[6px] shadow-[0_4px_0_#525252] overflow-hidden">
        <div className="flex items-center gap-2.5 px-4 border-b border-[#D8D3C9]">
          <Search aria-hidden="true" className="w-4 h-4 shrink-0 text-[#8C857D]" strokeWidth={2} />
          <input
            ref={inputRef}
            id="docs-search-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setCursor(0)
            }}
            onKeyDown={onKeyDown}
            placeholder={t('placeholder')}
            aria-label={t('label')}
            className="flex-1 py-3.5 bg-transparent font-sans text-[15px] text-ink placeholder:text-[#8C857D] outline-none"
          />
          <kbd className="px-1.5 py-px bg-band border border-[#D8D3C9] rounded-[3px] font-mono text-[11px] text-ink-muted">
            esc
          </kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2" role="listbox">
          {results.length === 0 ? (
            <li className="px-3 py-6 text-center font-sans text-[13.5px] text-ink-muted">
              {t('empty', { query })}
            </li>
          ) : (
            results.map((entry, i) => {
              const Icon = docsIcon(entry.key)
              return (
                <li key={entry.href} role="option" aria-selected={i === cursor}>
                  <button
                    type="button"
                    onMouseEnter={() => setCursor(i)}
                    onClick={() => go(entry)}
                    className={cn(
                      'w-full flex items-start gap-3 px-3 py-2.5 rounded-[4px] text-left',
                      i === cursor ? 'bg-white outline outline-[1.5px] -outline-offset-[0.75px] outline-ink' : ''
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className={cn('w-4 h-4 shrink-0 mt-0.5', i === cursor ? 'text-flame' : 'text-ink-muted')}
                      strokeWidth={1.75}
                    />
                    <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                      <span className="flex items-center gap-2">
                        <span className="font-sans text-[14px] font-semibold text-ink">{entry.label}</span>
                        {entry.method && <MethodBadge method={entry.method} />}
                        <span className="ml-auto font-mono text-[10px] tracking-[0.1em] uppercase text-[#8C857D]">
                          {entry.section}
                        </span>
                      </span>
                      <span className="font-sans text-[12.5px] leading-[18px] text-ink-muted line-clamp-2">
                        {entry.lede}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })
          )}
        </ul>
        <div className="px-4 py-2 border-t border-[#D8D3C9] bg-band font-mono text-[10.5px] text-ink-muted">
          {t('hint')}
        </div>
      </div>
    </div>
  )
}
