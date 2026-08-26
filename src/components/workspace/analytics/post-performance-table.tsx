'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, BarChart3, ExternalLink, Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Panel, AppEmptyState, SURFACE, readoutClass } from '@/components/ui/app-surface'
import { segmentClass } from '@/components/ui/app-page'
import Image from 'next/image'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { basesAreComparable, type MetricCell, type ReachBasis } from '@/lib/metrics/metric-model'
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
   * The distinct things the visible reach cells count.
   *
   * Only cells that actually HOLD a number can be mis-ranked; a row whose reach
   * is a dash sinks either way, so an absent basis is not a second unit.
   * Checking the data rather than the filter means two view-based platforms
   * still count as one measurement.
   */
  const reachBases = React.useMemo(() => {
    const seen = new Set<ReachBasis>()
    for (const r of visible) {
      const cell = r.metrics.impressions
      if (cell.state === 'measured' && cell.basis) seen.add(cell.basis)
    }
    return [...seen]
  }, [visible])

  const mixedReach = !reachBases.every((b) => basesAreComparable(b, reachBases[0]))

  // Reach sorts like every other column. It used to refuse whenever the visible
  // rows mixed impressions with views, which is a real hazard but the wrong
  // remedy: the cards above already show 3K impressions beside 6K views, every
  // row here names its platform, and a column that silently ignores clicks
  // teaches the reader that the table is broken. The mixture is stated instead,
  // once, where the ordering actually asserts something — see `mixedReach`.
  const sorted = React.useMemo(
    () => sortRows(visible, { key: sort.key, dir: sort.dir }),
    [visible, sort.key, sort.dir],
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

      {/* Said once, above the table, and only while the ordering actually
          asserts it. Printing the unit under all 25 rows would carry the same
          information at ten times the cost, and a permanent banner on the
          default view would be noise — the mixture only misleads when the rows
          are ranked by it. */}
      {mixedReach && sort.key === 'impressions' && (
        <p className={cn(readoutClass(), 'flex items-start gap-2 text-[11px] text-ink-muted')}>
          <Info size={13} strokeWidth={2.25} className="shrink-0 mt-[1px] text-flame" />
          {t('table.mixedUnits', { units: listUnits(reachBases, t) })}
        </p>
      )}

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead>
            <tr className="bg-band border-b border-rule">
              {/* The only column that does not sort. Ranking posts by the
                  alphabet answers no question anyone has of this table. */}
              <Th>{t('table.post')}</Th>
              <Th sort={sort} sortKey="platform" onSort={selectSort}>
                {t('table.platform')}
              </Th>
              <Th sort={sort} sortKey="publishedAt" onSort={selectSort} align="right">
                {t('table.date')}
              </Th>
              <Th sort={sort} sortKey="impressions" onSort={selectSort} align="right">
                {t('metric.impressions')}
              </Th>
              <Th sort={sort} sortKey="likes" onSort={selectSort} align="right">
                {t('metric.likes')}
              </Th>
              <Th sort={sort} sortKey="engagement" onSort={selectSort} align="right">
                {t('metric.engagement')}
              </Th>
              <Th sort={sort} sortKey="rate" onSort={selectSort} align="right">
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
 * A column header, sortable unless it has no key.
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
}: {
  children?: React.ReactNode
  sort?: Sort
  sortKey?: SortKey
  onSort?: (key: SortKey) => void
  align?: 'left' | 'right'
}) {
  const sortable = Boolean(sortKey && onSort)
  const isActive = Boolean(sortKey && sort?.key === sortKey)
  const Arrow = sort?.dir === 'asc' ? ArrowUp : ArrowDown

  return (
    <th
      aria-sort={isActive ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn(
        'px-3 py-2 font-sans text-[10px] font-semibold uppercase tracking-wider',
        align === 'right' ? 'text-right' : 'text-left',
        isActive ? 'text-ink' : 'text-ink-muted',
      )}
    >
      {sortable ? (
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

/**
 * "impressions and views", in the reader's language.
 *
 * Hand-joined rather than `Intl.ListFormat`, which this project's TS lib target
 * does not declare — and widening the target for one label in one table is a
 * worse trade than a translated conjunction. There are at most four reach bases
 * in the whole capability table, so the simple form covers every real case.
 */
function listUnits(bases: ReachBasis[], t: ReturnType<typeof useTranslations>): string {
  const names = bases.map((b) => t(`metric.${b === 'reach_30d' ? 'reach30d' : b}`).toLowerCase())
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} ${t('table.and')} ${names[names.length - 1]}`
}
