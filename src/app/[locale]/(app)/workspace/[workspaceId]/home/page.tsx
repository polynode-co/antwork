'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import {
  CalendarX2,
  FileClock,
  PenSquare,
  PlugZap,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { PageShell } from '@/components/ui/app-page'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { raisedClass } from '@/components/ui/raised-button'
import { AccountAvatar, accountDisplayName } from '@/components/workspace/account-avatar'
import {
  accountRows,
  buildNeeds,
  upcomingPosts,
  type AccountState,
  type Need,
} from '@/lib/home/overview'
import { buildPulse, findPatterns, postPerformance } from '@/lib/home/insights'
import { PulseSection, WorkingPanel, type PulseRange } from '@/components/home/insights-panels'
import { ActivationStrip } from '@/components/home/activation-strip'
import { ManagerSetupCard } from '@/components/home/manager-setup-card'
import { RecentPostsPanel } from '@/components/home/recent-posts-panel'
import { SetupCompletePrompt } from '@/components/onboarding/setup-complete-prompt'
import { Anty } from '@/components/brand/anty'
import { cn } from '@/lib/utils'
import { homeCard, homeCardHead, homeCardTitle } from '@/components/home/card'
import type { SocialAccount } from '@/types/database'

/**
 * The workspace's Home: what needs the user, what goes out next, and how each
 * account is doing. Built from data the app already loads (the workspace's
 * posts and its accounts), so opening it costs no extra reads.
 *
 * Analytics is where you look things up; this is where you find out whether
 * anything needs you. Every item on it is a reason paired with the one action
 * that resolves it, and the actions go to the pages that already own them
 * (Connections reconnects, Posts retries) rather than duplicating that logic.
 */
export default function WorkspaceHomePage() {
  const t = useTranslations('home')
  const locale = useLocale()
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user } = useAuth()
  const { scheduledPosts, postsLoading } = useWorkspace()
  const { socialAccounts, loading: accountsLoading } = useSocialAccounts()

  // "Today" and "7 days from now" have to follow the clock while the page
  // stays open, so the reference time ticks once a minute.
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  const needs = buildNeeds(socialAccounts, scheduledPosts, now)
  const upcoming = upcomingPosts(scheduledPosts, now)
  const rows = accountRows(socialAccounts, scheduledPosts, now)
  const [range, setRange] = React.useState<PulseRange>(30)
  const perf = React.useMemo(() => postPerformance(scheduledPosts), [scheduledPosts])
  const pulse = buildPulse(perf, range, now)
  const working = findPatterns(perf, now)

  if ((postsLoading || accountsLoading) && scheduledPosts.length === 0 && socialAccounts.length === 0) {
    return (
      <div className="flex items-center justify-center h-full w-full bg-paper">
        <BrandedLoading />
      </div>
    )
  }

  const hour = new Date(now).getHours()
  const firstName = user?.displayName?.split(' ')[0]
  const greeting = t(hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening', {
    name: firstName ?? '',
    hasName: firstName ? 'yes' : 'no',
  })
  const today = upcoming.filter(p => sameDay(new Date(p.scheduledFor), new Date(now))).length
  const base = `/workspace/${workspaceId}`

  return (
    <PageShell bleed>
      <header className="shrink-0 flex items-center justify-between gap-4 px-4 sm:px-8 py-[18px] border-b border-[#D8D3C9]">
        <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink">
          {t('title')}
        </h1>
        <Link href={`${base}/compose` as never} className={raisedClass('neutral', 'gap-1.5 px-4 py-2 text-[13px] font-semibold')}>
          <PenSquare className="w-[14px] h-[14px]" aria-hidden />
          {t('newPost')}
        </Link>
      </header>

      <div className="flex-1 min-h-0 overflow-auto">
        <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-8 py-7 flex flex-col gap-7">
          <div className="flex items-center gap-4">
            <Anty pose="hello" height={64} />
            <div className="flex flex-col gap-1.5">
              <h2 className="font-sans text-[24px] font-bold tracking-[-0.01em] text-ink">{greeting}</h2>
              <p className="font-sans text-[14px] text-ink-soft">
                {t('summary', { needs: needs.length, today })}
              </p>
            </div>
          </div>

          <SetupCompletePrompt accounts={socialAccounts} />

          <ActivationStrip accountCount={socialAccounts.length} />

          <ManagerSetupCard accountCount={socialAccounts.filter((a) => a.isActive !== false).length} />

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] items-stretch">
            <NeedsPanel needs={needs} base={base} hasAccounts={socialAccounts.length > 0} />
            <UpNextPanel posts={upcoming} accounts={socialAccounts} base={base} locale={locale} now={now} />
          </div>

          {socialAccounts.length > 0 && (
            <RecentPostsPanel workspaceId={workspaceId} accounts={socialAccounts} base={base} locale={locale} />
          )}

          {socialAccounts.length > 0 && (
            <PulseSection pulse={pulse} range={range} onRange={setRange} base={base} locale={locale} />
          )}

          {rows.length > 0 && (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
              <AccountsPanel rows={rows} base={base} locale={locale} />
              <WorkingPanel working={working} base={base} locale={locale} />
            </div>
          )}
        </div>
      </div>
    </PageShell>
  )
}

const NEED_STYLE: Record<Need['kind'], { icon: LucideIcon; tone: string; href: string }> = {
  failed: { icon: RotateCcw, tone: 'bg-[#FBEDEA] text-danger', href: '/posts' },
  reconnect: { icon: PlugZap, tone: 'bg-[#FBEDEA] text-danger', href: '/connections' },
  expiring: { icon: PlugZap, tone: 'bg-flame-tint text-flame', href: '/connections' },
  emptyWeek: { icon: CalendarX2, tone: 'bg-flame-tint text-flame', href: '/compose' },
  staleDrafts: { icon: FileClock, tone: 'bg-band text-ink-soft', href: '/posts' },
}

function NeedsPanel({ needs, base, hasAccounts }: { needs: Need[]; base: string; hasAccounts: boolean }) {
  const t = useTranslations('home.needs')
  return (
    <section
      aria-labelledby="needs-title"
      className={homeCard}
    >
      <div className={homeCardHead}>
        <div className="flex items-center gap-2.5">
          <h2 id="needs-title" className={homeCardTitle}>
            {t('title')}
          </h2>
          {needs.length > 0 && (
            <span className="px-[7px] py-[2px] rounded-[3px] bg-flame font-mono text-[10px] font-semibold text-white tabular-nums">
              {needs.length}
            </span>
          )}
        </div>
        {needs.length > 1 && (
          <span className="hidden sm:inline font-sans text-[12px] text-ink-faint">{t('ordered')}</span>
        )}
      </div>

      {needs.length === 0 ? (
        // With no accounts no rule can fire, so an empty list is not "all
        // clear": the old line claimed every account could publish and
        // something was queued, both false on a new workspace. Plain text like
        // Up next: Anty already greets at the top of the page.
        <p className="px-[18px] py-6 font-sans text-[13px] text-ink-muted">
          {t(hasAccounts ? 'allClear' : 'noAccounts')}
        </p>
      ) : (
        <ul>
          {needs.map((need, i) => {
            const { icon: Icon, tone, href } = NEED_STYLE[need.kind]
            const names = formatNames(need.names)
            return (
              <li
                key={need.kind}
                className="flex items-center gap-3.5 px-[18px] py-[14px] border-b border-rule last:border-b-0"
              >
                <span className={cn('w-8 h-8 shrink-0 rounded-[4px] flex items-center justify-center', tone)}>
                  <Icon className="w-4 h-4" aria-hidden />
                </span>
                <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
                  <p className="font-sans text-[14px] font-semibold text-ink">
                    {t(`${need.kind}.title`, { count: need.count, days: need.days ?? 0, known: need.days ? 'yes' : 'no' })}
                  </p>
                  <p className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">
                    {t(`${need.kind}.detail`, { count: need.count, days: need.days ?? 0, names })}
                  </p>
                </div>
                <Link
                  href={`${base}${href}` as never}
                  className={raisedClass(i === 0 ? 'primary' : 'neutral', 'shrink-0 px-3.5 py-2 text-[12px] font-semibold')}
                >
                  {t(`${need.kind}.cta`)}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function UpNextPanel({
  posts,
  accounts,
  base,
  locale,
  now,
}: {
  posts: ReturnType<typeof upcomingPosts>
  accounts: SocialAccount[]
  base: string
  locale: string
  now: number
}) {
  const t = useTranslations('home.upNext')
  const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric' })
  const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
  const tomorrow = new Date(now + 86_400_000)

  return (
    <section aria-labelledby="upnext-title" className={cn(homeCard, 'flex flex-col')}>
      <div className={homeCardHead}>
        <h2 id="upnext-title" className={homeCardTitle}>
          {t('title')}
        </h2>
        <Link href={`${base}/calendar` as never} className="font-sans text-[12px] font-semibold text-ink-soft hover:text-ink">
          {t('calendar')} →
        </Link>
      </div>
      {posts.length === 0 ? (
        <p className="px-[18px] py-6 font-sans text-[13px] text-ink-muted">{t('empty')}</p>
      ) : (
        <ul className="flex-1">
          {posts.map(post => {
            const when = new Date(post.scheduledFor)
            const account = accounts.find(a => a.id === post.accountId)
            const isToday = sameDay(when, new Date(now))
            const day = isToday ? t('today') : sameDay(when, tomorrow) ? t('tomorrow') : dayFmt.format(when)
            const firstLine = (post.content?.text || '').split('\n').find(l => l.trim()) || t('untitled')
            return (
              <li key={post.id} className="flex gap-3 px-[18px] py-3 border-b border-rule last:border-b-0">
                <div className="w-[58px] shrink-0 flex flex-col gap-0.5">
                  <span className={cn('font-mono text-[10px] font-semibold uppercase tracking-[0.1em]', isToday ? 'text-flame' : 'text-ink-warm')}>
                    {day}
                  </span>
                  <span className="font-mono text-[12px] text-ink tabular-nums">{timeFmt.format(when)}</span>
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <Link
                    href={`${base}/compose?postId=${post.id}` as never}
                    className="font-sans text-[13px] font-semibold text-ink line-clamp-2 hover:underline"
                  >
                    {firstLine}
                  </Link>
                  {account && (
                    <span className="flex items-center gap-1.5 min-w-0">
                      <AccountAvatar account={account} size={16} />
                      <span className="font-sans text-[11.5px] text-ink-muted truncate">{accountDisplayName(account)}</span>
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const STATE_DOT: Record<AccountState, string> = {
  cannotPublish: 'bg-danger',
  failed: 'bg-danger',
  expiring: 'bg-flame',
  quiet: 'bg-ink-faint',
  never: 'bg-ink-faint',
  healthy: 'bg-ok',
}

function AccountsPanel({ rows, base, locale }: { rows: ReturnType<typeof accountRows>; base: string; locale: string }) {
  const t = useTranslations('home.accounts')
  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' })
  const numFmt = new Intl.NumberFormat(locale)

  return (
    <section aria-labelledby="accounts-title" className={homeCard}>
      <div className={homeCardHead}>
        <h2 id="accounts-title" className={homeCardTitle}>
          {t('title')}
        </h2>
        <Link href={`${base}/connections` as never} className="font-sans text-[12px] font-semibold text-ink-soft hover:text-ink">
          {t('connections')} →
        </Link>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead>
            <tr className="text-left">
              {(['account', 'lastPost', 'reach', 'status'] as const).map(col => (
                <th
                  key={col}
                  className={cn(
                    'px-[18px] py-2 font-mono text-[9px] font-semibold uppercase tracking-[0.13em] text-ink-warm',
                    col === 'reach' && 'text-right'
                  )}
                >
                  {t(`col.${col}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ account, lastPublishedAt, reach30d, state, days }) => (
              <tr key={account.id} className="border-t border-rule">
                <td className="px-[18px] py-2.5">
                  <span className="flex items-center gap-2.5 min-w-0">
                    <AccountAvatar account={account} size={24} />
                    <span className="font-sans text-[13px] font-semibold text-ink truncate">{accountDisplayName(account)}</span>
                  </span>
                </td>
                <td className="px-[18px] py-2.5 font-mono text-[12px] text-ink-soft tabular-nums">
                  {lastPublishedAt ? dateFmt.format(lastPublishedAt) : '—'}
                </td>
                <td className="px-[18px] py-2.5 font-mono text-[12px] text-ink-soft tabular-nums text-right">
                  {reach30d > 0 ? numFmt.format(reach30d) : '—'}
                </td>
                <td className="px-[18px] py-2.5">
                  <span className="flex items-center gap-1.5">
                    <span className={cn('w-[7px] h-[7px] rounded-full shrink-0', STATE_DOT[state])} aria-hidden />
                    <span
                      className={cn(
                        'font-sans text-[12px] font-medium',
                        state === 'cannotPublish' || state === 'failed'
                          ? 'text-danger'
                          : state === 'expiring'
                            ? 'text-flame'
                            : 'text-ink-soft'
                      )}
                    >
                      {t(`state.${state}`, { days: days ?? 0, known: days && days > 0 ? 'yes' : 'no' })}
                    </span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** "A", "A and B", "A, B and 2 more". */
function formatNames(names: string[]): string {
  if (names.length <= 2) return names.join(' & ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}
