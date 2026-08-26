'use client'

import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import { Panel, SURFACE } from '@/components/ui/app-surface'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { formatMetricNumber } from '@/components/posts/shared/table-utils'
import type { PlatformSummary } from '@/lib/metrics/performance'
import { cohortDelta } from '@/lib/metrics/trend'
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform'

/**
 * Every platform's totals, one row each.
 *
 * This was a card per platform: four large tiles, a footer, and a header, times
 * however many accounts the workspace has connected. Fine at three, a wall at
 * eight — and it sat above a trend section that had the same problem.
 *
 * A table is the compression, but it moves one hazard closer to the reader. The
 * cards labelled their reach tile per card, so "Impressions" and "Views" were
 * never under one heading; a shared column puts a LinkedIn impression beside an
 * Instagram view and invites "6K beats 3K". So the unit travels with the VALUE
 * here, printed under each reach figure, and the column header stays neutral.
 * There is still no total row, and there never will be.
 *
 * This is now the only place a workspace-level metric becomes pixels, which is
 * what `MetricTile` used to guarantee for the cards: `null` is the sole path to
 * a dash, so no code path can render a fabricated zero for a platform that
 * simply does not report the field.
 */
export function PlatformSummaryTable({
  platforms,
  previous,
}: {
  platforms: PlatformSummary[]
  /** Same platforms over the preceding window. Absent = no deltas shown. */
  previous?: PlatformSummary[]
}) {
  const t = useTranslations('analytics')
  const locale = useLocale()

  return (
    <Panel className="overflow-x-auto">
      <table className="w-full min-w-[760px]">
        <thead>
          <tr className="bg-band border-b border-rule">
            <Th>{t('table.platform')}</Th>
            <Th align="right">{t('byPlatform.posts')}</Th>
            {/* Neutral on purpose: the rows below do not all count the same
                thing, and each says which. */}
            <Th align="right">{t('byPlatform.reach')}</Th>
            <Th align="right">{t('metric.engagement')}</Th>
            <Th align="right">{t('metric.likes')}</Th>
            <Th align="right">{t('metric.comments')}</Th>
            <Th align="right">{t('metric.engagementRate')}</Th>
            <Th align="right">{t('byPlatform.updated')}</Th>
          </tr>
        </thead>
        <tbody>
          {platforms.map((summary) => {
            const prev = previous?.find((p) => p.platform === summary.platform)
            const counts = { current: summary.postCount, previous: prev?.postCount ?? 0 }
            const delta = (a: number | null | undefined, b: number | null | undefined) =>
              prev ? cohortDelta(a, b, counts) : null

            const ratePoints =
              prev && summary.rate !== null && prev.rate !== null && counts.current >= 3 && counts.previous >= 3
                ? Math.round((summary.rate - prev.rate) * 10) / 10
                : null

            const isUnattributed = summary.platform === UNATTRIBUTED
            const logo = isUnattributed ? null : getPlatformLogo(summary.platform)
            const basisLabel = summary.reachBasis
              ? t(`metric.${summary.reachBasis === 'reach_30d' ? 'reach30d' : summary.reachBasis}`)
              : null

            return (
              <tr
                key={summary.platform}
                className="border-b border-rule last:border-b-0 hover:bg-band transition-colors"
              >
                <td className="px-3 py-3">
                  <span className="inline-flex items-center gap-2 font-sans text-[12.5px] font-medium text-ink">
                    <span className="w-[14px] shrink-0 flex items-center justify-center" aria-hidden>
                      {logo && <Image src={logo} alt="" width={14} height={14} />}
                    </span>
                    {isUnattributed ? t('table.unattributed') : getPlatformDisplayName(summary.platform)}
                  </span>
                </td>

                <Value value={summary.postCount} delta={cohortDelta(summary.postCount, prev?.postCount, counts)} judged={false} />
                <Value
                  value={summary.totals.impressions ?? null}
                  delta={delta(summary.totals.impressions, prev?.totals.impressions)}
                  note={basisLabel}
                  /* A dash on its own says nothing. "This platform's API does
                     not report it" and "we could not read it" want different
                     responses from the reader. */
                  emptyReason={
                    summary.reachReason ? t(`unavailable.${reasonKey(summary.reachReason)}`) : undefined
                  }
                />
                <Value value={summary.engagement} delta={delta(summary.engagement, prev?.engagement)} />
                <Value value={summary.totals.likes ?? null} />
                <Value value={summary.totals.comments ?? null} />

                <td className="px-3 py-3 text-right align-top">
                  <span className="font-sans text-[13px] font-semibold text-ink tabular-nums">
                    {/* Pinterest gets none: its denominator shrinks as a pin
                        ages while engagement only grows, so the rate would
                        climb with no change in performance. */}
                    {summary.rate === null ? '—' : `${summary.rate}%`}
                  </span>
                  {ratePoints !== null && ratePoints !== 0 && (
                    <span
                      className="block font-sans text-[10px] tabular-nums"
                      style={{ color: ratePoints > 0 ? SURFACE.ok : SURFACE.danger }}
                    >
                      {t('trend.points', { value: `${ratePoints > 0 ? '+' : ''}${ratePoints}` })}
                    </span>
                  )}
                </td>

                <td className="px-3 py-3 text-right align-top">
                  <span className="font-sans text-[11px] text-ink-muted tabular-nums">
                    {summary.asOf
                      ? new Date(summary.asOf).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
                      : '—'}
                  </span>
                  {/* Counters we expected and do not have — a failed read or a
                      post never measured. Structurally unsupported fields are
                      not counted here; they are not gaps that can close. */}
                  {summary.skipped > 0 && (
                    <span className="block font-sans text-[10px] text-ink-faint tabular-nums">
                      {t('unavailable.skipped', { count: summary.skipped })}
                    </span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Panel>
  )
}

/**
 * A number, its change, and what it counts.
 *
 * `null` renders a dash and nothing else. That is the guarantee carried over
 * from `MetricTile`: a platform that does not report a field must never appear
 * to have measured zero of it.
 */
function Value({
  value,
  delta,
  note,
  emptyReason,
  judged = true,
}: {
  value: number | null
  delta?: number | null
  /** What this figure counts, where the rows do not agree. */
  note?: string | null
  /** Why there is no number, shown on the dash. */
  emptyReason?: string
  /** Post volume is a fact needed to read the rest, not a score. */
  judged?: boolean
}) {
  return (
    <td className="px-3 py-3 text-right align-top">
      <span
        title={value === null ? emptyReason : undefined}
        className={cn(
          'font-sans text-[13px] font-semibold tabular-nums',
          value === null ? 'text-ink-faint' : 'text-ink',
          value === null && emptyReason && 'cursor-help',
        )}
      >
        {value === null ? '—' : formatMetricNumber(value)}
      </span>
      {note && value !== null && (
        <span className="block font-sans text-[10px] text-ink-faint">{note}</span>
      )}
      {delta != null && (
        <span
          className="block font-sans text-[10px] tabular-nums"
          style={{ color: !judged ? SURFACE.inkMuted : delta >= 0 ? SURFACE.ok : SURFACE.danger }}
        >
          {delta > 0 ? '+' : ''}
          {delta}%
        </span>
      )}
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

function Th({ children, align = 'left' }: { children: React.ReactNode; align?: 'left' | 'right' }) {
  return (
    <th
      className={cn(
        'px-3 py-2 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted',
        align === 'right' ? 'text-right' : 'text-left',
      )}
    >
      {children}
    </th>
  )
}
