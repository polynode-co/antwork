'use client'

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronDown, ArrowRight } from 'lucide-react'
import { CHANGE_TYPES, type ChangeType, type ChangelogEntry, type ChangelogItem } from '@/lib/changelog-shared'
import { ChangelogInline } from './changelog-inline'
import { ChangelogMedia } from './changelog-media'
import { cn } from '@/lib/utils'

/** Entries shown open at the top; older ones collapse into "Earlier releases". */
const OPEN_ENTRIES = 2
/** Items an open entry shows before "Show N more changes". */
const ITEMS_SHOWN = 5

type Filter = 'all' | ChangeType

const noSubscribe = () => () => {}
const todayUtc = () => Math.floor(Date.now() / 86_400_000)

export interface ChangelogFeedLabels {
  all: string
  filterLabel: string
  types: Record<ChangeType, string>
  releasesSince: string
  latest: string
  /** Templates with `#` for the number; the page fills ICU plurals server-side per count. */
  showMore: Record<number, string>
  showFewer: string
  earlier: string
  changes: Record<number, string>
  railLabel: string
}

export interface ChangelogMonth {
  key: string
  label: string
  slugs: string[]
}

/**
 * The changelog below the hero: type filters, the newest entries open, older
 * ones one click away, and a month rail that follows the scroll.
 *
 * Everything is in the server render (entries, items, anchors); the client
 * only filters, expands, and writes the relative dates, which would go stale
 * in an hourly-revalidated page.
 */
export function ChangelogFeed({
  entries,
  months,
  counts,
  labels,
  locale,
  formattedDates,
  band,
  bandSlugs = [],
}: {
  entries: ChangelogEntry[]
  months: ChangelogMonth[]
  counts: Record<Filter, number>
  labels: ChangelogFeedLabels
  locale: string
  formattedDates: Record<string, string>
  band?: ReactNode
  /** Entries whose featured items the band already shows; their clips are not repeated below. */
  bandSlugs?: string[]
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [active, setActive] = useState(entries[0]?.slug)
  // The day, on the client only: the server render is cached for an hour, so
  // "3 days ago" written there would go stale.
  const today = useSyncExternalStore(noSubscribe, todayUtc, () => null)

  const visible = useMemo(
    () =>
      entries
        .map((e) => ({ ...e, items: filter === 'all' ? e.items : e.items.filter((i) => i.type === filter) }))
        .filter((e) => e.items.length > 0),
    [entries, filter]
  )

  useEffect(() => {
    const els = entries.map((e) => document.getElementById(e.slug)).filter((el): el is HTMLElement => !!el)
    const observer = new IntersectionObserver(
      (records) => {
        const top = records.filter((r) => r.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (top) setActive(top.target.id)
      },
      { rootMargin: '-96px 0px -60% 0px' }
    )
    els.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [entries, visible])

  const relative = (date: string) => {
    if (today === null) return null
    const days = today - Math.floor(new Date(`${date}T12:00:00Z`).getTime() / 86_400_000)
    const text = new Intl.RelativeTimeFormat(locale === 'es' ? 'es' : 'en', { numeric: 'auto' }).format(-days, 'day')
    return text.charAt(0).toLocaleUpperCase() + text.slice(1)
  }

  const open = visible.slice(0, OPEN_ENTRIES)
  const earlier = visible.slice(OPEN_ENTRIES)
  const tabs: Filter[] = ['all', ...CHANGE_TYPES]
  const tabLabel = (f: Filter) => (f === 'all' ? labels.all : labels.types[f])

  return (
    <>
      <div className="border-y border-rule bg-paper">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-[18px] py-3 md:px-10">
          <div role="tablist" aria-label={labels.filterLabel} className="flex flex-wrap gap-1">
            {tabs.map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  'flex items-center gap-2 rounded-[3px] px-3 py-2 font-sans text-[13px] font-semibold transition-colors',
                  filter === f ? 'bg-ink text-paper' : 'text-ink hover:bg-band'
                )}
              >
                {f !== 'all' && <span className={cn('h-[5px] w-[5px]', f === 'new' ? 'bg-flame' : 'bg-ink', filter === f && 'bg-paper')} aria-hidden />}
                {tabLabel(f)}
                <span className={cn('font-mono text-[11px]', filter === f ? 'text-paper/70' : 'text-ink-muted')}>{counts[f]}</span>
              </button>
            ))}
          </div>
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">{labels.releasesSince}</span>
        </div>
      </div>

      {band}

      <div className="mx-auto flex max-w-[1360px] gap-16 px-[18px] pb-24 md:px-10">
        <nav aria-label={labels.railLabel} className="hidden w-[200px] shrink-0 lg:block">
          <div className="sticky top-24 flex flex-col gap-7 pt-12">
            {months.map((m) => (
              <div key={m.key} className="flex flex-col gap-3">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">{m.label}</span>
                <ul className="flex flex-col">
                  {m.slugs.map((slug) => {
                    const e = entries.find((x) => x.slug === slug)!
                    const on = slug === active
                    return (
                      <li key={slug}>
                        <a
                          href={`#${slug}`}
                          className={cn(
                            'flex gap-2.5 border-l-2 py-1.5 pl-3.5 transition-colors',
                            on ? 'border-flame' : 'border-transparent hover:border-rule-strong'
                          )}
                        >
                          <span className={cn('font-mono text-[11px] font-semibold', on ? 'text-flame' : 'text-ink-muted')}>{e.date.slice(8)}</span>
                          <span className={cn('font-sans text-[13px] leading-[1.4]', on ? 'font-semibold text-ink' : 'text-ink-soft')}>{e.title}</span>
                        </a>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        <div className="min-w-0 flex-1">
          {open.map((entry, idx) => {
            const all = expanded[entry.slug]
            const items = all ? entry.items : entry.items.slice(0, ITEMS_SHOWN)
            const hidden = entry.items.length - ITEMS_SHOWN
            return (
              <section
                key={entry.slug}
                id={entry.slug}
                className="scroll-mt-24 grid gap-4 border-b border-rule py-12 md:grid-cols-[150px_1fr] md:gap-12"
              >
                <div className="flex flex-col gap-1.5">
                  <a href={`#${entry.slug}`} className="font-mono text-[13px] font-semibold text-ink hover:text-flame">
                    <time dateTime={entry.date}>{formattedDates[entry.slug]}</time>
                  </a>
                  <span className="font-mono text-[11px] text-ink-muted" suppressHydrationWarning>{relative(entry.date)}</span>
                  {idx === 0 && entry.slug === entries[0].slug && (
                    <span className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-[3px] bg-flame-tint px-2 py-[3px] font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-flame">
                      <span className="h-[5px] w-[5px] rounded-full bg-flame" aria-hidden />
                      {labels.latest}
                    </span>
                  )}
                </div>
                <article className="min-w-0">
                  <h2 className="font-sans text-[26px] font-bold leading-[1.2] tracking-[-0.02em] text-ink md:text-[30px]">{entry.title}</h2>
                  <p className="mt-3 max-w-[720px] font-sans text-[17px] leading-[1.55] text-ink-soft">{entry.summary}</p>
                  <ul className="mt-6 flex flex-col">
                    {items.map((item, i) => (
                      <ItemRow key={i} item={item} label={labels.types[item.type]} hideMedia={!!item.featured && bandSlugs.includes(entry.slug)} />
                    ))}
                  </ul>
                  {hidden > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpanded((s) => ({ ...s, [entry.slug]: !all }))}
                      className="mt-5 flex items-center gap-1.5 font-sans text-[14px] font-semibold text-flame hover:underline"
                    >
                      {all ? labels.showFewer : labels.showMore[hidden]}
                      <ChevronDown className={cn('h-4 w-4 transition-transform', all && 'rotate-180')} aria-hidden />
                    </button>
                  )}
                </article>
              </section>
            )
          })}

          {earlier.length > 0 && (
            <div className="pt-12">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">{labels.earlier}</h2>
              <div className="mt-4 border-t border-rule">
                {earlier.map((entry) => (
                  <details key={entry.slug} id={entry.slug} className="group scroll-mt-24 border-b border-rule">
                    <summary className="grid cursor-pointer list-none gap-2 py-5 md:grid-cols-[150px_1fr_auto] md:items-center md:gap-12 [&::-webkit-details-marker]:hidden">
                      <time dateTime={entry.date} className="font-mono text-[13px] text-ink-muted">{formattedDates[entry.slug]}</time>
                      <span className="min-w-0">
                        <span className="block font-sans text-[17px] font-semibold text-ink">{entry.title}</span>
                        <span className="mt-1 block font-sans text-[14px] leading-[1.5] text-ink-muted">{entry.summary}</span>
                      </span>
                      <span className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
                        {labels.changes[entry.items.length]}
                        <ArrowRight className="h-4 w-4 text-ink transition-transform group-open:rotate-90" aria-hidden />
                      </span>
                    </summary>
                    <ul className="flex flex-col pb-6 md:ml-[198px]">
                      {entry.items.map((item, i) => (
                        <ItemRow key={i} item={item} label={labels.types[item.type]} hideMedia={!!item.featured && bandSlugs.includes(entry.slug)} />
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}

function ItemRow({ item, label, hideMedia }: { item: ChangelogItem; label: string; hideMedia?: boolean }) {
  const isNew = item.type === 'new'
  return (
    <li className="flex flex-col gap-2 border-b border-rule-soft py-4 last:border-b-0 sm:flex-row sm:gap-0">
      <span className="w-[100px] shrink-0 pt-[3px]">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-[3px] px-[7px] py-[3px] font-mono text-[10px] font-semibold uppercase tracking-[0.1em]',
            isNew ? 'bg-flame-tint text-flame' : 'bg-band text-ink'
          )}
        >
          <span className={cn('h-[5px] w-[5px]', isNew ? 'bg-flame' : 'bg-ink')} aria-hidden />
          {label}
        </span>
      </span>
      <span className="min-w-0 flex-1 font-sans text-[16px] leading-[1.6] text-ink">
        <ChangelogInline text={item.text} />
        {item.media && !hideMedia && <ChangelogMedia media={item.media} className="mt-3" />}
      </span>
    </li>
  )
}
