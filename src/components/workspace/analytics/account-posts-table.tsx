'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import type { PerformanceRow } from '@/lib/metrics/performance'
import { rowMetricValue, type KeyMetric } from '@/lib/metrics/key-metric'
import type { ReachBasis } from '@/lib/metrics/metric-model'
import { AnalyticsPanel, DASH, useCompact, useMetricLabel, useShortDate } from './analytics-ui'
import { usePostPreview } from './use-post-preview'

type SortKey = 'date' | CumulativeMetricField

const COLLAPSED = 10

/**
 * Every post this account published in the window, with every counter its
 * platform reports as a column. Sortable on any column; the best value in each
 * column is set in bold and the row leading the sorted column is tinted. A
 * dash is "not measured", and it sorts below every number, never as a zero.
 */
export function AccountPostsTable({
  rows,
  fields,
  basis,
  defaultSort,
  workspaceId,
  onExport,
}: {
  rows: PerformanceRow[]
  fields: CumulativeMetricField[]
  /** What the reach-family columns count on this account. */
  basis: Partial<Record<CumulativeMetricField, ReachBasis>>
  defaultSort: KeyMetric | null
  workspaceId: string
  onExport: () => void
}) {
  const t = useTranslations('analytics.v2.posts')
  const tFormat = useTranslations('analytics.v2.format')
  const fmt = useCompact()
  const label = useMetricLabel()
  const shortDate = useShortDate()
  const preview = usePostPreview(workspaceId)

  const initial: SortKey = defaultSort && defaultSort !== 'engagement' && fields.includes(defaultSort) ? defaultSort : 'date'
  const [sort, setSort] = React.useState<{ key: SortKey; desc: boolean }>({ key: initial, desc: true })
  const [expanded, setExpanded] = React.useState(false)

  const value = React.useCallback(
    (row: PerformanceRow, key: SortKey): number | null =>
      key === 'date' ? (row.publishedAt ? Date.parse(row.publishedAt) : null) : rowMetricValue(row, key),
    [],
  )

  const sorted = React.useMemo(() => {
    return [...rows].sort((a, b) => {
      const va = value(a, sort.key)
      const vb = value(b, sort.key)
      if (va === null && vb === null) return 0
      if (va === null) return 1
      if (vb === null) return -1
      return sort.desc ? vb - va : va - vb
    })
  }, [rows, sort, value])

  const bestOf = React.useMemo(() => {
    const out = new Map<CumulativeMetricField, number>()
    for (const field of fields) {
      const values = rows.map((r) => rowMetricValue(r, field)).filter((v): v is number => v !== null)
      if (values.length > 1) out.set(field, Math.max(...values))
    }
    return out
  }, [rows, fields])

  const visible = expanded ? sorted : sorted.slice(0, COLLAPSED)
  const leader = sort.key !== 'date' && sorted[0] && value(sorted[0], sort.key) !== null ? sorted[0].postId : null

  const header = (key: SortKey, text: string, className: string) => {
    const active = sort.key === key
    return (
      <th key={key} scope="col" className={cn('h-8 px-3 text-left font-normal', className)}>
        <button
          type="button"
          onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }))}
          className={cn(
            'inline-flex items-center gap-1 whitespace-nowrap font-mono text-[9.5px] uppercase tracking-[0.1em]',
            active ? 'text-ink' : 'text-ink-muted hover:text-ink',
          )}
        >
          {text}
          {active && (sort.desc ? <ArrowDown size={10} aria-hidden /> : <ArrowUp size={10} aria-hidden />)}
        </button>
      </th>
    )
  }

  return (
    <AnalyticsPanel title={t('title')} note={t('sub', { count: rows.length })}>
      {rows.length === 0 ? (
        <p className="px-5 py-10 text-center font-sans text-[13px] text-ink-muted">{t('empty')}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead className="border-b border-rule">
                <tr>
                  <th scope="col" className="h-8 px-3 text-left font-mono text-[9.5px] font-normal uppercase tracking-[0.1em] text-ink-muted">
                    {t('post')}
                  </th>
                  <th scope="col" className="h-8 w-[90px] px-3 text-left font-mono text-[9.5px] font-normal uppercase tracking-[0.1em] text-ink-muted">
                    {t('format')}
                  </th>
                  {header('date', t('date'), 'w-[80px]')}
                  {fields.map((field) => header(field, label(field, basis[field]), 'w-[84px]'))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={`${row.postId}:${row.platform}`}
                    onClick={() => preview.open(row.postId, row.platform)}
                    className={cn(
                      'h-11 cursor-pointer border-b border-rule transition-colors last:border-b-0 hover:bg-band',
                      leader === row.postId && 'bg-[#FFF8F2]',
                      preview.pendingId === row.postId && 'opacity-60',
                    )}
                  >
                    <td className="max-w-0 px-3">
                      <span className="block truncate font-sans text-[13px] text-ink">{row.text || t('untitled')}</span>
                    </td>
                    <td className="px-3 font-sans text-[13px] text-ink">{row.format ? tFormat(row.format) : DASH}</td>
                    <td className="whitespace-nowrap px-3 font-sans text-[13px] text-ink">
                      {row.publishedAt ? shortDate(row.publishedAt) : DASH}
                    </td>
                    {fields.map((field) => {
                      const v = rowMetricValue(row, field)
                      const best = v !== null && bestOf.get(field) === v
                      return (
                        <td
                          key={field}
                          className={cn(
                            'px-3 font-ibm-plex text-[13px] tabular-nums',
                            v === null ? 'text-ink-muted' : 'text-ink',
                            best && 'font-semibold',
                          )}
                        >
                          {fmt(v, field)}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-2 border-t border-rule px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-soft">
            {rows.length > COLLAPSED && (
              <>
                <button type="button" onClick={() => setExpanded((v) => !v)} className="hover:text-ink">
                  {expanded ? t('showFewer') : t('showAll', { count: rows.length })}
                </button>
                <span aria-hidden>·</span>
              </>
            )}
            <button type="button" onClick={onExport} className="hover:text-ink">
              {t('export')}
            </button>
          </div>
        </>
      )}
      {preview.modal}
    </AnalyticsPanel>
  )
}
