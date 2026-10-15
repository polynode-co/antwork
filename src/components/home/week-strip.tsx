'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, Sparkles } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { AccountAvatar } from '@/components/workspace/account-avatar'
import { ManagerSetupForm, useManagerClient } from '@/components/home/manager-setup-form'
import { useAuth } from '@/components/auth/auth-context'
import { homeCard, homeCardHead, homeCardTitle } from '@/components/home/card'
import { cn } from '@/lib/utils'
import type { WeekDay, WeekTip } from '@/lib/home/week'
import type { SocialAccount } from '@/types/database'

/**
 * Home's dominant region: is the next week covered?
 *
 * Today and the six days after it. A day shows what goes out, or an empty
 * slot with "+ Draft", carrying a tip from what has worked when there is one
 * (see `buildWeek`). The always-on manager lives in the footer: it exists to
 * fill exactly these empty days, so its setup opens here, on demand.
 */
export function WeekStrip({
  days,
  accounts,
  base,
  locale,
}: {
  days: WeekDay[]
  accounts: SocialAccount[]
  base: string
  locale: string
}) {
  const t = useTranslations('home.week')
  const tm = useTranslations('home.manager')
  const [setupOpen, setSetupOpen] = useState(false)
  const managerClient = useManagerClient()
  const reminderOn = Boolean(useAuth().userProfile?.managerNudge)
  const scheduled = days.reduce((n, d) => n + d.posts.length, 0)
  const empty = days.filter((d) => d.posts.length === 0).length
  const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric' })
  const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })

  return (
    <section aria-labelledby="week-title" className={homeCard}>
      <div className={homeCardHead}>
        <div className="flex items-center gap-3 min-w-0">
          <h2 id="week-title" className={homeCardTitle}>
            {t('title')}
          </h2>
          <span className="hidden sm:inline font-sans text-[12px] text-ink-muted truncate">
            {t('summary', { scheduled, empty })}
          </span>
        </div>
        <Link href={`${base}/calendar` as never} className="font-sans text-[12px] font-semibold text-ink-soft hover:text-ink shrink-0">
          {t('calendar')} →
        </Link>
      </div>

      <ol className="grid grid-cols-1 lg:grid-cols-7">
        {days.map((day) => (
          <li
            key={day.date.toISOString()}
            className={cn(
              'flex flex-col gap-2 p-3 border-b border-rule last:border-b-0 lg:border-b-0 lg:border-r lg:last:border-r-0 lg:min-h-[260px]',
              day.isToday && 'bg-flame-tint'
            )}
          >
            <div className="flex items-center justify-between">
              <span className="font-ibm-plex text-[14px] font-bold text-ink">{dayFmt.format(day.date)}</span>
              {day.isToday && (
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-flame">{t('today')}</span>
              )}
            </div>

            {day.posts.map((post) => {
              const account = accounts.find((a) => a.id === post.accountId)
              const when = new Date(post.status === 'published' && post.publishedAt ? post.publishedAt : post.scheduledFor)
              const firstLine = (post.content?.text || '').split('\n').find((l) => l.trim()) || t('untitled')
              return (
                <Link
                  key={post.id}
                  href={`${base}/compose?postId=${post.id}` as never}
                  className="flex flex-col gap-1 p-2 rounded-[4px] bg-white border border-rule hover:border-ink"
                >
                  <span className="flex items-center justify-between gap-2 min-w-0">
                    {account ? <AccountAvatar account={account} size={16} /> : <span />}
                    <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                      {post.status === 'published' ? t('published') : timeFmt.format(when)}
                    </span>
                  </span>
                  <span className="font-sans text-[12px] leading-[1.35] text-ink-soft line-clamp-3">{firstLine}</span>
                </Link>
              )
            })}

            {day.posts.length === 0 &&
              (day.tip ? (
                <TipSlot tip={day.tip} base={base} locale={locale} />
              ) : (
                <Link
                  href={`${base}/compose` as never}
                  className="flex-1 min-h-[64px] flex flex-col items-center justify-center gap-1 rounded-[4px] border border-dashed border-rule-strong hover:border-ink"
                >
                  <span className="font-sans text-[12px] text-ink-muted">{t('nothingYet')}</span>
                  <span className="font-sans text-[12px] font-semibold text-ink">+ {t('draft')}</span>
                </Link>
              ))}
          </li>
        ))}
      </ol>

      <div className="border-t-[1.5px] border-ink bg-band">
        <button
          type="button"
          onClick={() => setSetupOpen((v) => !v)}
          aria-expanded={setupOpen}
          className="w-full flex items-center gap-3 px-[18px] py-3 text-left"
        >
          <span className="w-7 h-7 shrink-0 rounded-[4px] bg-flame-tint flex items-center justify-center">
            <Sparkles className="w-3.5 h-3.5 text-flame" aria-hidden />
          </span>
          <span className="flex-1 min-w-0 flex flex-col gap-0.5">
            <span className="font-sans text-[13px] font-semibold text-ink">{tm('title')}</span>
            <span className="font-sans text-[12px] leading-[1.4] text-ink-soft">{tm('body', { client: managerClient.name ?? tm('yourAi') })}</span>
          </span>
          <span className="flex items-center gap-1 font-sans text-[12px] font-semibold text-ink shrink-0">
            {reminderOn ? tm('reminderOn') : tm('setUp')}
            <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', setupOpen && 'rotate-180')} aria-hidden />
          </span>
        </button>
        {setupOpen && (
          <div className="px-[18px] pb-4 pt-1">
            <ManagerSetupForm />
          </div>
        )}
      </div>
    </section>
  )
}

function TipSlot({ tip, base, locale }: { tip: WeekTip; base: string; locale: string }) {
  const t = useTranslations('home.week')
  const tw = useTranslations('home.working')
  const { pattern } = tip
  const day = (d: number) => new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(2026, 0, 4 + d))
  const params = { lift: pattern.lift.toFixed(1), n: pattern.n, day: pattern.value !== undefined ? day(pattern.value) : '', from: '', to: '' }
  return (
    <div className="flex-1 min-h-[64px] flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-[4px] border border-flame bg-flame-tint text-center">
      <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-flame">
        {t(tip.type === 'bestDay' ? 'tipBestDay' : 'tipWorks')}
      </span>
      <span className="font-sans text-[12px] leading-[1.35] text-ink">
        {tw(`patterns.${pattern.kind}.title`, params)}: {t('tipLift', params)}
      </span>
      <Link
        href={`${base}/compose` as never}
        className="mt-0.5 px-3 py-1.5 rounded-[4px] bg-ink font-sans text-[12px] font-semibold text-white hover:opacity-90"
      >
        + {t('draft')}
      </Link>
    </div>
  )
}
