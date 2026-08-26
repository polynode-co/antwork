'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, Ban, BarChart3, ExternalLink } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Panel, AppEmptyState, SURFACE } from '@/components/ui/app-surface'
import { segmentClass } from '@/components/ui/app-page'
import Image from 'next/image'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { basesAreComparable, type MetricCell } from '@/lib/metrics/metric-model'
import type { PerformanceRow } from '@/lib/metrics/performance'
import { DEFAULT_SORT_DIR, sortRows, type Sort, type SortKey } from '@/lib/metrics/sort-rows'
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform'

const PAGE_SIZE = 25

/**
 * One row per (post, platform), ranked.
 *
 * Rows, not posts: a legacy multi-platform document has metrics under several
 * keys, and the table this replaces SUMMED across them — adding LinkedIn
 * impressions to TikTok views to produce a single "engagement" figure.
 *
 * The reach column is only sortable when a single platform is selected. That is
 * not a UX nicety, it is the rule made mechanical: a view and an impression are
 * different denominators, so ordering a mixed list by "reach" ranks numbers
 * that do not share a unit. Enforcing it here means a reader cannot do it by
 * accident, and nobody has to remember the caveat.
 */
export function PostPerformanceTable({
  rows,
  platforms,
  showPlatformFilter = true,
}: {
  rows: PerformanceRow[]
  platforms: string[]
  /**
   * The page header now filters by platform AND account. Where that control is
   * present this one is off: two filters over the same dimension can disagree,
   * and the reader has no way to tell which of them the numbers obeyed.
   */
  showPlatformFilter?: boolean
}) {
  const t = useTranslations('analytics')
  const locale = useLocale()
  const [platform, setPlatform] = React.useState<string>('all')
  const [sort, setSort] = React.useState<Sort>({ key: 'engagement', dir: 'desc' })
  const [page, setPage] = React.useState(0)

  // Changing the filter or the ordering always restarts at page one. Done in
  // the handlers rather than an effect: the reset is a consequence of the
  // click, not of the render.
  const selectPlatform = (next: string) => {
    setPlatform(next)
    setPage(0)
  }
  /** Same column reverses; a new column opens at its natural direction. */
  const selectSort = (key: SortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: DEFAULT_SORT_DIR[key] },
    )
    setPage(0)
  }

  const visible = React.useMemo(
    () => (platform === 'all' ? rows : rows.filter((r) => r.platform === platform)),
    [rows, platform],
  )

  /**
   * Every reach cell on screen counts the same thing.
   *
   * True for a single platform, and true for a mixed list only if every
   * platform present happens to share a basis. Checking the data rather than
   * the filter means two view-based platforms can still be ranked together.
   */
  const reachComparable = React.useMemo(() => {
    // Only cells that actually HOLD a number can be mis-ranked. A row whose
    // reach is a dash sorts to the bottom either way, so counting its absent
    // basis as a second unit made the column unsortable on any mixed list —
    // including LinkedIn beside an X account that reports no impressions at
    // all, where there is nothing to confuse.
    const bases = new Set(
      visible.filter((r) => r.metrics.impressions.state === 'measured').map((r) => r.metrics.impressions.basis),
    )
    if (bases.size > 1) return false
    const [only] = [...bases]
    return basesAreComparable(only, only)
  }, [visible])

  // Falls back when the reach column is held back but was the chosen sort —
  // switching platform filters can take a valid ordering out from under the
  // reader, and silently ranking by a mixed unit is the one thing this must not
  // do. Split into primitives so the memo can depend on them: `active` itself
  // is rebuilt every render and would defeat it.
  const refused = sort.key === 'impressions' && !reachComparable
  const activeKey: SortKey = refused ? 'engagement' : sort.key
  const activeDir = refused ? 'desc' : sort.dir
  const active: Sort = { key: activeKey, dir: activeDir }

  const sorted = React.useMemo(
    () => sortRows(visible, { key: activeKey, dir: activeDir }),
    [visible, activeKey, activeDir],
  )

  const pageRows = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const maxEngagement = Math.max(1, ...visible.map((r) => r.engagement ?? 0))

  if (!rows.length) {
    return (
      <AppEmptyState
        icon={BarChart3}
        title={t('empty.noPublished')}
        description={t('empty.noPublishedBody')}
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {showPlatformFilter && platforms.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button className={segmentClass(platform === 'all')} onClick={() => selectPlatform('all')}>
            {t('table.allPlatforms')}
          </button>
          {platforms.map((p) => (
            <button key={p} className={segmentClass(platform === p)} onClick={() => selectPlatform(p)}>
              {p === UNATTRIBUTED ? t('table.unattributed') : getPlatformDisplayName(p)}
            </button>
          ))}
        </div>
      )}

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead>
            <tr className="bg-band border-b border-rule">
              {/* The only column that does not sort. Ranking posts by the
                  alphabet answers no question anyone has of this table. */}
              <Th>{t('table.post')}</Th>
              <Th sort={active} sortKey="platform" onSort={selectSort}>
                {t('table.platform')}
              </Th>
              <Th sort={active} sortKey="publishedAt" onSort={selectSort} align="right">
                {t('table.date')}
              </Th>
              <Th
                sort={active}
                sortKey="impressions"
                onSort={selectSort}
                align="right"
                /* Held back only while the visible rows mix reach bases — a
                   view and an impression are different denominators, so the
                   ordering would rank numbers with no shared unit. Narrow with
                   the filter in the page header and it turns on. */
                disabled={!reachComparable}
                disabledReason={t('table.sortDisabled')}
              >
                {t('metric.impressions')}
              </Th>
              <Th sort={active} sortKey="likes" onSort={selectSort} align="right">
                {t('metric.likes')}
              </Th>
              <Th sort={active} sortKey="engagement" onSort={selectSort} align="right">
                {t('metric.engagement')}
              </Th>
              <Th sort={active} sortKey="rate" onSort={selectSort} align="right">
                {t('table.rate')}
              </Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr
                key={`${row.postId}:${row.platform}`}
                className="border-b border-rule last:border-b-0 hover:bg-band transition-colors"
              >
                <td className="px-3 py-2.5 max-w-[320px]">
                  <span className="block font-sans text-[12.5px] text-ink truncate">
                    {row.text || t('table.emptyPost')}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <PlatformLabel platform={row.platform} unattributed={t('table.unattributed')} />
                </td>
                <td className="px-3 py-2.5 text-right font-sans text-[12px] text-ink-muted tabular-nums">
                  {row.publishedAt
                    ? new Date(row.publishedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
                    : '—'}
                </td>
                <Cell cell={row.metrics.impressions} />
                <Cell cell={row.metrics.likes} />
                <td className="px-3 py-2.5 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <span className="font-sans text-[12.5px] font-semibold text-ink tabular-nums">
                      {row.engagement ?? '—'}
                    </span>
                    {/* Magnitude without a time axis. At roughly seven posts a
                        month a line chart interpolates between points that are
                        days apart; a bar per row does not pretend to. */}
                    <span
                      aria-hidden
                      className="h-1.5 w-10 bg-rule overflow-hidden shrink-0"
                    >
                      <span
                        className="block h-full"
                        style={{
                          width: `${Math.round(((row.engagement ?? 0) / maxEngagement) * 100)}%`,
                          background: SURFACE.flame,
                        }}
                      />
                    </span>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right font-sans text-[12px] text-ink-muted tabular-nums">
                  {row.rate === null ? '—' : `${row.rate}%`}
                </td>
                <td className="px-2 py-2.5 text-right">
                  <ExternalLink className="h-3.5 w-3.5 text-ink-faint inline" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      {sorted.length > PAGE_SIZE && (
        <div className="flex items-center justify-end gap-2">
          <button className={segmentClass(false)} disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            {t('table.prev')}
          </button>
          <span className="font-sans text-[12px] text-ink-muted tabular-nums">
            {t('table.pageRange', {
              from: page * PAGE_SIZE + 1,
              to: Math.min((page + 1) * PAGE_SIZE, sorted.length),
              total: sorted.length,
            })}
          </span>
          <button
            className={segmentClass(false)}
            disabled={(page + 1) * PAGE_SIZE >= sorted.length}
            onClick={() => setPage((p) => p + 1)}
          >
            {t('table.next')}
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * A column header, sortable unless told otherwise.
 *
 * The arrow appears only on the active column: a chevron on all six would put
 * more furniture in the header row than data in it, and the hover state already
 * says which ones respond.
 */
function Th({
  children,
  sort,
  sortKey,
  onSort,
  align = 'left',
  disabled,
  disabledReason,
}: {
  children?: React.ReactNode
  sort?: Sort
  sortKey?: SortKey
  onSort?: (key: SortKey) => void
  align?: 'left' | 'right'
  /** Sortable in principle, refused for this data. Carries its reason. */
  disabled?: boolean
  disabledReason?: string
}) {
  const sortable = Boolean(sortKey && onSort && !disabled)
  const isActive = Boolean(sortKey && sort?.key === sortKey && !disabled)
  const Arrow = sort?.dir === 'asc' ? ArrowUp : ArrowDown

  return (
    <th
      title={disabled ? disabledReason : undefined}
      aria-sort={isActive ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn(
        'px-3 py-2 font-sans text-[10px] font-semibold uppercase tracking-wider',
        align === 'right' ? 'text-right' : 'text-left',
        // Three states, and the middle one has to be visible. A column that
        // silently swallows clicks reads as broken; faded plus a help cursor
        // reads as "not for this data", and the tooltip says why.
        disabled ? 'text-ink-faint cursor-help' : isActive ? 'text-ink' : 'text-ink-muted',
      )}
    >
      {disabled ? (
        <span className="inline-flex items-center gap-1">
          {children}
          <Ban size={10} strokeWidth={2.5} className="shrink-0" aria-hidden />
        </span>
      ) : sortable ? (
        <button
          type="button"
          onClick={() => onSort?.(sortKey as SortKey)}
          className={cn(
            'inline-flex items-center gap-1 uppercase tracking-wider hover:text-ink transition-colors',
            'focus:outline-none focus-visible:ring-1 focus-visible:ring-ink',
            align === 'right' && 'flex-row-reverse',
          )}
        >
          {children}
          {isActive && <Arrow size={11} strokeWidth={2.5} className="shrink-0 text-flame" />}
        </button>
      ) : (
        children
      )}
    </th>
  )
}

/**
 * The platform, marked and named.
 *
 * The icon slot keeps its width when there is no logo, so `unattributed` does
 * not shunt its label left out of the column the other rows form. No `invert`:
 * `platformLogoNeedsInvert` is for dark backgrounds by its own definition, and
 * this table is on paper.
 */
function PlatformLabel({ platform, unattributed }: { platform: string; unattributed: string }) {
  const isUnattributed = platform === UNATTRIBUTED
  const logo = isUnattributed ? null : getPlatformLogo(platform)

  return (
    <span className="inline-flex items-center gap-2 font-sans text-[12px] text-ink-muted">
      <span className="w-[14px] shrink-0 flex items-center justify-center" aria-hidden>
        {logo && <Image src={logo} alt="" width={14} height={14} className="shrink-0" />}
      </span>
      {isUnattributed ? unattributed : getPlatformDisplayName(platform)}
    </span>
  )
}

/**
 * Never formats a number itself — the dash logic lives in one place.
 *
 * Each of the four states says why on hover. The per-platform cards have
 * carried that explanation since they were built; this table never did, so a
 * dash here was indistinguishable between "the API does not report this" and
 * "the last read failed" — which want different responses from the reader.
 */
function Cell({ cell }: { cell: MetricCell }) {
  const t = useTranslations('analytics')
  const locale = useLocale()

  const title =
    cell.state === 'unsupported' && cell.reason
      ? t(`unavailable.${reasonKey(cell.reason)}`)
      : cell.state === 'unreadable'
        ? t('unavailable.carriedForward', {
            date: cell.asOf
              ? new Date(cell.asOf).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
              : '—',
          })
        : cell.state === 'never_fetched'
          ? t('unavailable.notMeasuredYet')
          : undefined

  return (
    <td
      title={title}
      className={cn(
        'px-3 py-2.5 text-right font-sans text-[12px] tabular-nums',
        cell.value === null ? 'text-ink-faint' : 'text-ink-muted',
        title && 'cursor-help',
        // Carried forward from a failed read. Shown, because a stale number
        // beats a blank — but never without saying so.
        cell.state === 'unreadable' && 'border-b border-dotted border-ink-faint',
      )}
    >
      {cell.value === null ? '—' : cell.value}
    </td>
  )
}

function reasonKey(reason: string): string {
  return (
    {
      not_exposed_by_api: 'notExposed',
      requires_elevated_scope: 'requiresScope',
      not_available_for_type: 'notForType',
    }[reason] ?? 'notExposed'
  )
}
