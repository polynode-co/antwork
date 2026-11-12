'use client'

import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { AccountAvatar } from '@/components/workspace/account-avatar'
import { homeCard, homeCardHead, homeCardTitle } from '@/components/home/card'
import { cn } from '@/lib/utils'
import type { WeekDay, WeekTip } from '@/lib/home/week'
import { formatRate, TIME_BANDS } from '@/lib/metrics/analytics-summary'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { keyMetricBasis, useMetricLabel } from '@/components/workspace/analytics/analytics-ui'
import type { SocialAccount } from '@/types/database'

/**
 * Home's dominant region: is the next week covered?
 *
 * Today and the six days after it. A day shows what goes out, or an empty
 * slot with "+ Draft", carrying a tip from what has worked when there is one
 * (see `buildWeek`).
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
                <span className="font-sans text-[11.5px] font-semibold text-flame">{t('today')}</span>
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

    </section>
  )
}

function TipSlot({ tip, base, locale }: { tip: WeekTip; base: string; locale: string }) {
  const t = useTranslations('home.week')
  const tFormat = useTranslations('analytics.v2.formatPlural')
  const label = useMetricLabel()
  const day = (d: number) => new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(2026, 0, 4 + d))
  // The same claim the "Do more of this" panel makes, in a line that fits a day.
  let line: string
  let href = `${base}/compose`
  if (tip.type === 'bestDay') {
    const band = TIME_BANDS.find((b) => b.key === tip.bandKey)
    line = t('tipSlot', {
      day: day(tip.weekday),
      from: band ? String(band.startHour).padStart(2, '0') : '',
      to: band ? String(band.endHour).padStart(2, '0') : '',
      rate: formatRate(tip.rate),
    })
  } else {
    const f = tip.finding
    line = t('tipFormat', {
      format: tFormat(f.format),
      network: getPlatformDisplayName(f.platform),
      multiple: f.multiple.toFixed(1),
      // What the account is judged by (shares per reach, conversation...), not always engagement.
      metric: label(f.metric, keyMetricBasis(f.platform, f.metric), true),
    })
    href = `${base}/compose?postId=${encodeURIComponent(f.bestPostId)}&reuse=true`
  }
  return (
    <div className="flex-1 min-h-[64px] flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-[4px] border border-flame bg-flame-tint text-center">
      <span className="font-sans text-[11.5px] font-semibold text-flame">
        {t(tip.type === 'bestDay' ? 'tipBestDay' : 'tipWorks')}
      </span>
      <span className="font-sans text-[12px] leading-[1.35] text-ink">{line}</span>
      <Link
        href={href as never}
        className="mt-0.5 px-3 py-1.5 rounded-[4px] bg-ink font-sans text-[12px] font-semibold text-white hover:opacity-90"
      >
        + {t('draft')}
      </Link>
    </div>
  )
}
