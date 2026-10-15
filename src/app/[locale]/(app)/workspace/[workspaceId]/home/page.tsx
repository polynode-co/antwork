'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import {
  Bot,
  CalendarX2,
  FileClock,
  PenSquare,
  Plug,
  PlugZap,
  RotateCcw,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { PageShell } from '@/components/ui/app-page'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { raisedClass } from '@/components/ui/raised-button'
import { buildNeeds, type Need } from '@/lib/home/overview'
import { buildPulse, findPatterns, postPerformance } from '@/lib/home/insights'
import { buildWeek } from '@/lib/home/week'
import { PulseSection, type PulseRange } from '@/components/home/insights-panels'
import { WeekStrip } from '@/components/home/week-strip'
import { SetupCompletePrompt } from '@/components/onboarding/setup-complete-prompt'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { Anty } from '@/components/brand/anty'
import { cn } from '@/lib/utils'
import { homeCard, homeCardHead, homeCardTitle } from '@/components/home/card'

/**
 * The workspace's Home answers one question in five seconds: is my next week
 * covered, and does anything need me? Three regions, nothing else (Iker,
 * 2026-10-15; design: "App - Home v2" in antwork.pen):
 *
 * - Needs you: actions only, each leaving when its cause is resolved. Setup
 *   steps, failures, broken connections and the AI manager's drafts all land
 *   here, so nothing on Home is dismissed with an X.
 * - This week: what goes out over the next seven days, the empty days (with
 *   what has worked as tips), and the always-on manager that fills them.
 * - Pulse: is it working.
 *
 * Accounts and per-account detail live in Connections and Analytics. Built
 * from data the app already loads, so opening it costs no extra reads.
 */
export default function WorkspaceHomePage() {
  const t = useTranslations('home')
  const locale = useLocale()
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user, userProfile } = useAuth()
  const { scheduledPosts, postsLoading } = useWorkspace()
  const { socialAccounts, loading: accountsLoading } = useSocialAccounts()

  // "Today" and "7 days from now" have to follow the clock while the page
  // stays open, so the reference time ticks once a minute.
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  // Whether an AI is connected. Unknown until the shared poll answers, which
  // shows no "connect your AI" item rather than a wrong one. Saying "I won't
  // use an AI" settles it as surely as connecting one.
  const aiOptedOut = Boolean(userProfile?.aiOptOutAt)
  const clients = useConnectedClientsPolling('authenticated', !aiOptedOut)
  const aiSettled = aiOptedOut ? true : clients == null ? undefined : clients.length > 0

  const needs = buildNeeds(socialAccounts, scheduledPosts, now, { aiSettled, emptyWeek: false })
  const [range, setRange] = React.useState<PulseRange>(30)
  const perf = React.useMemo(() => postPerformance(scheduledPosts), [scheduledPosts])
  const pulse = buildPulse(perf, range, now)
  const working = findPatterns(perf, now)
  const week = buildWeek(scheduledPosts, working, now)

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
  const today = week[0].posts.filter(p => p.status === 'scheduled').length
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

          {needs.length > 0 && <NeedsPanel needs={needs} base={base} />}

          <WeekStrip days={week} accounts={socialAccounts} base={base} locale={locale} />

          {socialAccounts.length > 0 && (
            <PulseSection pulse={pulse} range={range} onRange={setRange} base={base} locale={locale} />
          )}
        </div>
      </div>
    </PageShell>
  )
}

const NEED_STYLE: Record<Need['kind'], { icon: LucideIcon; tone: string; href: string }> = {
  connectAccount: { icon: Plug, tone: 'bg-flame-tint text-flame', href: '/connections' },
  connectAi: { icon: Bot, tone: 'bg-flame-tint text-flame', href: '/connections' },
  managerDrafts: { icon: Sparkles, tone: 'bg-flame-tint text-flame', href: '/posts?status=draft' },
  failed: { icon: RotateCcw, tone: 'bg-[#FBEDEA] text-danger', href: '/posts' },
  reconnect: { icon: PlugZap, tone: 'bg-[#FBEDEA] text-danger', href: '/connections' },
  expiring: { icon: PlugZap, tone: 'bg-flame-tint text-flame', href: '/connections' },
  emptyWeek: { icon: CalendarX2, tone: 'bg-flame-tint text-flame', href: '/compose' },
  staleDrafts: { icon: FileClock, tone: 'bg-band text-ink-soft', href: '/posts' },
}

function NeedsPanel({ needs, base }: { needs: Need[]; base: string }) {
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
    </section>
  )
}

/** "A", "A and B", "A, B and 2 more". */
function formatNames(names: string[]): string {
  if (names.length <= 2) return names.join(' & ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}
