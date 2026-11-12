'use client'

import { useCallback } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { agoParts } from '@/lib/webhooks/display'

/** "Nov 12, 2026" in the reader's locale. */
export function formatDay(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: '2-digit' })
}

/** "Just now", "12 min ago", "2 h ago", else the date. */
export function useAgo() {
  const t = useTranslations('developer')
  const locale = useLocale()
  return useCallback(
    (iso: string, now: Date = new Date()) => {
      const parts = agoParts(iso, now)
      if (!parts) return formatDay(iso, locale)
      if (parts.unit === 'now') return t('time.justNow')
      return t(parts.unit === 'minutes' ? 'time.minutes' : 'time.hours', { n: parts.n })
    },
    [t, locale],
  )
}
