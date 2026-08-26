'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ExternalLink, BarChart3 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Panel, AppEmptyState, SURFACE } from '@/components/ui/app-surface'
import { segmentClass } from '@/components/ui/app-page'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { basesAreComparable, type MetricCell } from '@/lib/metrics/metric-model'
import type { PerformanceRow } from '@/lib/metrics/performance'
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform'

type SortKey = 'engagement' | 'impressions' | 'likes' | 'comments' | 'publishedAt'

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
  const [sort, setSort] = React.useState<SortKey>('engagement')
  const [page, setPage] = React.useState(0)

  // Changing the filter or the ordering always restarts at page one. Done in
  // the handlers rather than an effect: the reset is a consequence of the
  // click, not of the render.
  const selectPlatform = (next: string) => {
    setPlatform(next)
    setPage(0)
  }
  const selectSort = (next: SortKey) => {
    setSort(next)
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
    const bases = new Set(visible.map((r) => r.metrics.impressions.basis))
    if (bases.size > 1) return false
    const [only] = [...bases]
    return basesAreComparable(only, only)
  }, [visible])

  const sorted = React.useMemo(() => {
    const key = sort === 'impressions' && !reachComparable ? 'engagement' : sort
    return [...visible].sort((a, b) => {
      if (key === 'publishedAt') {
        return (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')
      }
      if (key === 'engagement') return (b.engagement ?? -1) - (a.engagement ?? -1)
      return (cellValue(b.metrics[key]) ?? -1) - (cellValue(a.metrics[key]) ?? -1)
    })
  }, [visible, sort, reachComparable])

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
              <Th>{t('table.post')}</Th>
              <Th>{t('table.platform')}</Th>
              <Th sortable onClick={() => selectSort('publishedAt')} active={sort === 'publishedAt'} align="right">
                {t('table.date')}
              </Th>
              <Th
                sortable={reachComparable}
                onClick={() => reachComparable && selectSort('impressions')}
                active={sort === 'impressions' && reachComparable}
                align="right"
                title={reachComparable ? undefined : t('table.sortDisabled')}
              >
                {t('metric.impressions')}
              </Th>
              <Th sortable onClick={() => selectSort('likes')} active={sort === 'likes'} align="right">
                {t('metric.likes')}
              </Th>
              <Th sortable onClick={() => selectSort('engagement')} active={sort === 'engagement'} align="right">
                {t('metric.engagement')}
              </Th>
              <Th align="right">{t('table.rate')}</Th>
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
                <td className="px-3 py-2.5 font-sans text-[12px] text-ink-muted">
                  {row.platform === UNATTRIBUTED
                    ? t('table.unattributed')
                    : getPlatformDisplayName(row.platform)}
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

function Th({
  children,
  sortable,
  active,
  onClick,
  align = 'left',
  title,
}: {
  children?: React.ReactNode
  sortable?: boolean
  active?: boolean
  onClick?: () => void
  align?: 'left' | 'right'
  title?: string
}) {
  return (
    <th
      title={title}
      onClick={sortable ? onClick : undefined}
      className={cn(
        'px-3 py-2 font-sans text-[10px] font-semibold uppercase tracking-wider',
        align === 'right' ? 'text-right' : 'text-left',
        active ? 'text-ink' : 'text-ink-muted',
        sortable ? 'cursor-pointer hover:text-ink' : title ? 'cursor-help' : '',
      )}
    >
      {children}
    </th>
  )
}

/** Never formats a number itself — the dash logic lives in one place. */
function Cell({ cell }: { cell: MetricCell }) {
  return (
    <td
      className={cn(
        'px-3 py-2.5 text-right font-sans text-[12px] tabular-nums',
        cell.value === null ? 'text-ink-faint' : 'text-ink-muted',
        cell.state === 'unreadable' && 'border-b border-dotted border-ink-faint',
      )}
    >
      {cell.value === null ? '—' : cell.value}
    </td>
  )
}

function cellValue(cell: MetricCell): number | null {
  return cell.state === 'measured' ? cell.value : null
}
