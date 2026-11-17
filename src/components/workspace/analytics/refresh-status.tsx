'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { RefreshCw } from 'lucide-react'
import { nextMetricsRefresh } from '@/lib/metrics/refresh-cadence'

/** "3 hours ago", "in 2 hours": the largest unit that is at least one. */
function relative(ms: number, rtf: Intl.RelativeTimeFormat): string {
  const abs = Math.abs(ms)
  const sign = Math.sign(ms) || -1
  if (abs < 60_000) return rtf.format(0, 'minute')
  if (abs < 3_600_000) return rtf.format(sign * Math.round(abs / 60_000), 'minute')
  if (abs < 86_400_000) return rtf.format(sign * Math.round(abs / 3_600_000), 'hour')
  return rtf.format(sign * Math.round(abs / 86_400_000), 'day')
}

/**
 * When the numbers on the page were last read from the networks, and when the
 * metrics job runs next (`nextMetricsRefresh`, every 6 hours). The tooltip
 * says what a tick refreshes: a post's cadence slows with age
 * (`REFRESH_TIERS`), so "next refresh" is when the newest posts move.
 *
 * `now` is set after mount and every minute, so the server render and the
 * first client render agree, and the line keeps itself current.
 */
export function RefreshStatus({ lastReadAt }: { lastReadAt: string | null }) {
  const t = useTranslations('analytics.v3.refresh')
  const locale = useLocale()
  const [now, setNow] = React.useState<Date | null>(null)
  React.useEffect(() => {
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  if (!now) return null

  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const next = nextMetricsRefresh(now)
  const sameDay = next.toDateString() === now.toDateString()
  const time = next.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const when = sameDay ? time : `${next.toLocaleDateString(locale, { weekday: 'short' })} ${time}`
  const read = lastReadAt ? new Date(lastReadAt) : null

  return (
    <p className="flex flex-wrap items-center gap-x-1.5 font-sans text-[12.5px] text-ink-muted" title={t('explain')}>
      <RefreshCw className="h-3 w-3 shrink-0 text-ink-faint" aria-hidden />
      <span>
        {read ? (
          <time dateTime={read.toISOString()} title={read.toLocaleString(locale)}>
            {t('updated', { ago: relative(read.getTime() - now.getTime(), rtf) })}
          </time>
        ) : (
          t('notRead')
        )}
      </span>
      <span aria-hidden>·</span>
      <span>
        <time dateTime={next.toISOString()}>{t('next', { when, in: relative(next.getTime() - now.getTime(), rtf) })}</time>
      </span>
    </p>
  )
}
