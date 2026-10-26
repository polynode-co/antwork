'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { CHANGE_TYPES, type ChangeType, type ChangelogEntry, type ChangelogItem } from '@/lib/changelog-shared'
import { ChangelogInline } from './changelog-inline'
import { ChangelogMedia } from './changelog-media'
import { cn } from '@/lib/utils'

type Filter = 'all' | ChangeType

const noSubscribe = () => () => {}
const todayUtc = () => Math.floor(Date.now() / 86_400_000)

export interface ChangelogFeedLabels {
  all: string
  filterLabel: string
  types: Record<ChangeType, string>
  releasesSince: string
  latest: string
  railLabel: string
}

export interface ChangelogMonth {
  key: string
  label: string
  slugs: string[]
}

/**
 * The changelog as one timeline: every release open, every change listed,
 * and each release's clips right after its changes, so the pictures sit
 * between one release and the next. Type filters narrow the list; a month
 * rail follows the scroll.
 *
 * Everything is in the server render (entries, items, anchors); the client
 * only filters and writes the relative dates, which would go stale in an
 * hourly-revalidated page.
 */
export function ChangelogFeed({
  entries,
  months,
  counts,
  labels,
  locale,
  formattedDates,
}: {
  entries: ChangelogEntry[]
  months: ChangelogMonth[]
  counts: Record<Filter, number>
  labels: ChangelogFeedLabels
  locale: string
  formattedDates: Record<string, string>
}) {
  const [filter, setFilter] = useState<Filter>('all')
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
    const els = visible.map((e) => document.getElementById(e.slug)).filter((el): el is HTMLElement => !!el)
    const observer = new IntersectionObserver(
      (records) => {
        const top = records.filter((r) => r.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (top) setActive(top.target.id)
      },
      { rootMargin: '-96px 0px -60% 0px' }
    )
    els.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [visible])

  const relative = (date: string) => {
    if (today === null) return null
    const days = today - Math.floor(new Date(`${date}T12:00:00Z`).getTime() / 86_400_000)
    const text = new Intl.RelativeTimeFormat(locale === 'es' ? 'es' : 'en', { numeric: 'auto' }).format(-days, 'day')
    return text.charAt(0).toLocaleUpperCase() + text.slice(1)
  }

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

      <div className="mx-auto flex max-w-[1360px] gap-16 px-[18px] pb-24 md:px-10">
        <nav aria-label={labels.railLabel} className="hidden w-[200px] shrink-0 lg:block">
          <div className="sticky top-24 flex flex-col gap-7 pt-14">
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

        {/* The timeline: one line down the left, a dot per release. */}
        <ol className="relative min-w-0 flex-1 pt-14 before:absolute before:top-14 before:bottom-0 before:left-[5px] before:w-px before:bg-rule-strong md:before:left-[7px]">
          {visible.map((entry, idx) => {
            const media = entry.items.filter((i): i is ChangelogItem & { media: NonNullable<ChangelogItem['media']> } => !!i.media)
            const latest = idx === 0 && entry.slug === entries[0].slug
            return (
              <li key={entry.slug} id={entry.slug} className="relative scroll-mt-24 pb-16 pl-8 md:pl-12">
                <span
                  className={cn(
                    'absolute left-0 top-[6px] h-[11px] w-[11px] rounded-full border-2 md:h-[15px] md:w-[15px]',
                    latest ? 'border-flame bg-flame' : 'border-ink bg-paper'
                  )}
                  aria-hidden
                />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <a href={`#${entry.slug}`} className="font-mono text-[13px] font-semibold text-ink hover:text-flame">
                    <time dateTime={entry.date}>{formattedDates[entry.slug]}</time>
                  </a>
                  <span className="font-mono text-[11px] text-ink-muted" suppressHydrationWarning>{relative(entry.date)}</span>
                  {latest && (
                    <span className="inline-flex items-center gap-1.5 rounded-[3px] bg-flame-tint px-2 py-[3px] font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-flame">
                      {labels.latest}
                    </span>
                  )}
                </div>

                <article className="mt-3 min-w-0">
                  <h2 className="font-sans text-[26px] font-bold leading-[1.2] tracking-[-0.02em] text-ink md:text-[30px]">{entry.title}</h2>
                  <p className="mt-3 max-w-[760px] font-sans text-[17px] leading-[1.55] text-ink-soft">{entry.summary}</p>
                  <ul className="mt-6 flex flex-col">
                    {entry.items.map((item, i) => (
                      <ItemRow key={i} item={item} label={labels.types[item.type]} />
                    ))}
                  </ul>
                </article>

                {media.length > 0 && (
                  <div className={cn('mt-8 grid gap-6', media.length > 1 && 'md:grid-cols-2')}>
                    {media.map((item, i) => (
                      <figure key={i} className={cn('flex flex-col gap-2.5', media.length > 2 && i === 0 && 'md:col-span-2')}>
                        <ChangelogMedia media={item.media} />
                        {item.featured && (
                          <figcaption className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
                            {item.featured}
                          </figcaption>
                        )}
                      </figure>
                    ))}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </>
  )
}

function ItemRow({ item, label }: { item: ChangelogItem; label: string }) {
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
      </span>
    </li>
  )
}
