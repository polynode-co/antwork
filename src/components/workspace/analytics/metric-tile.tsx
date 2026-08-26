'use client'

import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { MetricCell } from '@/lib/metrics/metric-model'

/**
 * The only component that turns a metric into pixels.
 *
 * That is the whole design. `MetricTile` accepts a `MetricCell` and nothing
 * else, and a `MetricCell` carries `value: null` for anything that was not
 * measured — so there is no code path anywhere in the page that can render a
 * fabricated `0`. Before this, Pinterest's hardcoded `likes: 0` and
 * Instagram's broken `impressions: 0` rendered identically to LinkedIn's real
 * counts.
 *
 * Four states, four treatments:
 *   measured       the number
 *   unsupported    a dash, with why the platform cannot report it
 *   unreadable     the carried-forward number, dotted, with its age
 *   never_fetched  a dash, "not measured yet"
 */
export function MetricTile({
  label,
  cell,
  divider,
  emphasis,
}: {
  label: string
  cell: MetricCell
  /** Right-hand rule, so a row of tiles is one panel rather than N cards. */
  divider?: boolean
  emphasis?: boolean
}) {
  const t = useTranslations('analytics')

  const title =
    cell.state === 'unsupported' && cell.reason
      ? t(`unavailable.${reasonKey(cell.reason)}`)
      : cell.state === 'unreadable'
        ? t('unavailable.carriedForward', { date: formatDate(cell.asOf) })
        : cell.state === 'never_fetched'
          ? t('unavailable.notMeasuredYet')
          : undefined

  return (
    <div
      className={cn('flex flex-col gap-1.5 px-4 py-3.5', divider && 'md:border-r md:border-rule')}
      title={title}
    >
      <span className="font-sans text-[11px] font-medium text-ink-muted">{label}</span>
      <span
        className={cn(
          'font-sans leading-none tabular-nums',
          emphasis ? 'text-[24px] font-semibold' : 'text-[19px] font-semibold',
          cell.value === null ? 'text-ink-faint' : 'text-ink',
          // Carried forward from a failed read. Shown, because a stale number
          // beats a blank — but never without saying so.
          cell.state === 'unreadable' && 'border-b border-dotted border-ink-faint',
        )}
      >
        {cell.value === null ? '—' : formatNumber(cell.value)}
      </span>
      {cell.state === 'unsupported' && (
        <span className="font-sans text-[10px] text-ink-faint">{t('unavailable.short')}</span>
      )}
    </div>
  )
}

function reasonKey(reason: string): string {
  return {
    not_exposed_by_api: 'notExposed',
    requires_elevated_scope: 'requiresScope',
    not_available_for_type: 'notForType',
  }[reason] ?? 'notExposed'
}

/** Matches `formatMetricNumber` in table-utils: abbreviate at 1000, never below. */
function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`
  return String(n)
}

function formatDate(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
