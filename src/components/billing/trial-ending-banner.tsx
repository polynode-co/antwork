'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Clock, X } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { PLANS } from '@/lib/billing/entitlements'

interface TrialBannerData {
  endsAt: string
  planId: string
  planName: string
  showBanner: boolean
  postsToDrafts?: number
  postsOverCap?: number
  postsOnPausedAccounts?: number
  postsKept?: number
  accountsToPause?: number
}

/** One read per ten minutes per tab: the counts move only when the user schedules. */
const CACHE_MS = 10 * 60_000
const cacheKey = (uid: string) => `antwork:trial-banner:${uid}`
const dismissKey = (uid: string, endsAt: string) => `antwork:trial-banner-dismissed:${uid}:${endsAt}`

/**
 * The trial's last days, on every workspace page: when it ends, to the
 * minute on this browser's clock, and what the drop to Free will do to this
 * user's own queue ("150 scheduled posts go back to drafts"). Numbers from
 * `/api/billing/trial-status`, the plan the hourly sweep carries out and the
 * "trial ends soon" email prints, so all three agree.
 *
 * The request also sends this browser's timezone, which the server keeps so
 * the emails print the end on the same clock. Dismissed for the session.
 * Hidden on compose, where the user is mid-task.
 */
export function TrialEndingBanner() {
  const t = useTranslations('plans.trialBanner')
  const locale = useLocale()
  const { user } = useAuth()
  const pathname = useSafePathname()
  const [data, setData] = useState<TrialBannerData | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    const load = async () => {
      try {
        const cached = window.sessionStorage.getItem(cacheKey(user.uid))
        if (cached) {
          const { at, trial } = JSON.parse(cached) as { at: number; trial: TrialBannerData | null }
          if (Date.now() - at < CACHE_MS) {
            if (!cancelled) setData(trial)
            return
          }
        }
      } catch {
        // error-reporting: log-only — storage blocked or a stale shape; fetch below.
      }
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
        const res = await fetch(`/api/billing/trial-status?tz=${encodeURIComponent(tz)}`, {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        })
        if (!res.ok) return
        const { trial } = (await res.json()) as { trial: TrialBannerData | null }
        if (cancelled) return
        setData(trial)
        try {
          window.sessionStorage.setItem(cacheKey(user.uid), JSON.stringify({ at: Date.now(), trial }))
        } catch {
          // error-reporting: log-only — storage blocked; the banner refetches next page.
        }
      } catch {
        // error-reporting: log-only — the banner is a reminder; the email carries the same facts.
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [user])

  useEffect(() => {
    if (!user || !data) return
    try {
      setDismissed(window.sessionStorage.getItem(dismissKey(user.uid, data.endsAt)) === '1')
    } catch {
      // error-reporting: log-only — storage blocked; the banner shows.
    }
  }, [user, data])

  if (!user || !data?.showBanner || dismissed) return null
  if (pathname?.includes('/compose')) return null

  const when = new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-US', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(data.endsAt))

  const posts = data.postsToDrafts ?? 0
  const accounts = data.accountsToPause ?? 0
  const consequence =
    posts > 0
      ? t('posts', { count: posts, kept: data.postsKept ?? 0 })
      : accounts > 0
        ? t('accounts', { count: accounts })
        : t('free', { accounts: PLANS.free.accounts, posts: PLANS.free.postsPerMonth ?? 0 })

  const dismiss = () => {
    setDismissed(true)
    try {
      window.sessionStorage.setItem(dismissKey(user.uid, data.endsAt), '1')
    } catch {
      // error-reporting: log-only — storage blocked; dismissed until the next page.
    }
  }

  return (
    <div role="status" className="flex items-center gap-3 border-b border-[#F3D9A6] bg-[#FDF3DF] px-4 py-2.5 sm:px-6">
      <Clock className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden />
      <p className="min-w-0 flex-1 font-sans text-[13px] text-ink">
        <span className="font-semibold">{t('title', { plan: data.planName, when })}</span>{' '}
        <span className="text-ink-soft">{consequence}</span>
      </p>
      <Link
        href={`/pricing?start=${data.planId}` as never}
        className="shrink-0 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline"
      >
        {t('cta', { plan: data.planName })}
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('dismiss')}
        className="shrink-0 rounded-[4px] p-1 text-ink-soft hover:bg-white/60 hover:text-ink"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}
