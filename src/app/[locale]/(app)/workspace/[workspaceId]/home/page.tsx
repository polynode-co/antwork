'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import {
  ArrowUpRight,
  Bot,
  CalendarX2,
  Check,
  ClipboardCopy,
  MessageSquarePlus,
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
import { mostRecentlyActive, platformName } from '@/components/onboarding/setup-complete-prompt'
import { firstPromptAccount } from '@/lib/first-prompt'
import { resolveMcpClient, type McpClientId } from '@/lib/mcp-install'
import { aiChatUrl } from '@/lib/ai-chat-url'
import { activation } from '@/lib/analytics'
import { managerRunPrompt } from '@/lib/manager/manager-prompt'
import { localNow } from '@/lib/manager/nudge'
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
  const { currentWorkspace, scheduledPosts, loading, postsLoading } = useWorkspace()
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

  // AI and an account connected, nothing drafted: the next step is asking the
  // AI for a first post, so the item opens it with that prompt in the chat.
  const tNeeds = useTranslations('home.needs')
  const promptAccount = clients?.length
    ? firstPromptAccount({
        aiConnected: true,
        accounts: socialAccounts,
        postsKnown: Boolean(currentWorkspace) && !loading && !postsLoading,
        postCount: scheduledPosts.length,
      })
    : null
  let firstPost: FirstPost | null = null
  if (promptAccount && clients?.length) {
    const meta = resolveMcpClient(mostRecentlyActive(clients))
    const clientId: McpClientId | 'other' = meta?.id ?? 'other'
    const platform = platformName(promptAccount.platform)
    const account = promptAccount.accountName || promptAccount.accountHandle || platform
    const prompt = tNeeds('firstPost.prompt', { platform, account })
    firstPost = {
      account,
      prompt,
      clientId,
      clientName: meta?.name ?? tNeeds('firstPost.yourAi'),
      platform: promptAccount.platform,
      url: aiChatUrl(clientId, prompt),
    }
  }

  // The manager's reminder went out today (reminder mode, for AIs that cannot
  // schedule): the row hands over the same prompt the email opens, which is
  // the only way through for clients with no prefill link.
  const nudge = userProfile?.managerNudge
  const remindedToday = Boolean(nudge && nudge.lastSentOn === localNow(now, nudge.timeZone).date)
  const managerRun: PromptRow | null =
    nudge && remindedToday
      ? (() => {
          const clientId = clients?.length ? resolveMcpClient(mostRecentlyActive(clients))?.id ?? nudge.clientId : nudge.clientId
          const prompt = managerRunPrompt(nudge, locale === 'es' ? 'es' : 'en')
          return {
            prompt,
            clientId,
            clientName: (clients?.length ? resolveMcpClient(mostRecentlyActive(clients))?.name : null) ?? tNeeds('firstPost.yourAi'),
            url: aiChatUrl(clientId, prompt),
          }
        })()
      : null
  const [range, setRange] = React.useState<PulseRange>(30)
  const perf = React.useMemo(() => postPerformance(scheduledPosts), [scheduledPosts])
  const pulse = buildPulse(perf, range, now)
  const working = findPatterns(perf, now)
  const week = buildWeek(scheduledPosts, working, now)
  const emptyDays = week.filter(d => d.posts.length === 0).length

  const needs = buildNeeds(socialAccounts, scheduledPosts, now, {
    aiSettled,
    emptyWeek: false,
    firstPost: firstPost?.account,
    managerRun: managerRun && emptyDays > 0 ? { emptyDays, client: managerRun.clientName } : null,
  })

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

          {needs.length > 0 && <NeedsPanel needs={needs} base={base} firstPost={firstPost} managerRun={managerRun} />}

          <WeekStrip days={week} accounts={socialAccounts} base={base} locale={locale} />

          {socialAccounts.length > 0 && (
            <PulseSection pulse={pulse} range={range} onRange={setRange} base={base} locale={locale} />
          )}
        </div>
      </div>
    </PageShell>
  )
}

/** A prompt a Needs-you row hands to the user's AI. */
interface PromptRow {
  prompt: string
  clientId: McpClientId | 'other'
  clientName: string
  url: string | null
}

interface FirstPost extends PromptRow {
  account: string
  platform: string
}

const NEED_STYLE: Record<Need['kind'], { icon: LucideIcon; tone: string; href: string }> = {
  firstPost: { icon: MessageSquarePlus, tone: 'bg-flame-tint text-flame', href: '/compose' },
  managerRun: { icon: Sparkles, tone: 'bg-flame-tint text-flame', href: '/compose' },
  connectAccount: { icon: Plug, tone: 'bg-flame-tint text-flame', href: '/connections' },
  connectAi: { icon: Bot, tone: 'bg-flame-tint text-flame', href: '/connections' },
  managerDrafts: { icon: Sparkles, tone: 'bg-flame-tint text-flame', href: '/posts?status=draft' },
  failed: { icon: RotateCcw, tone: 'bg-[#FBEDEA] text-danger', href: '/posts' },
  reconnect: { icon: PlugZap, tone: 'bg-[#FBEDEA] text-danger', href: '/connections' },
  expiring: { icon: PlugZap, tone: 'bg-flame-tint text-flame', href: '/connections' },
  emptyWeek: { icon: CalendarX2, tone: 'bg-flame-tint text-flame', href: '/compose' },
  staleDrafts: { icon: FileClock, tone: 'bg-band text-ink-soft', href: '/posts' },
}

function NeedsPanel({
  needs,
  base,
  firstPost,
  managerRun,
}: {
  needs: Need[]
  base: string
  firstPost: FirstPost | null
  managerRun: PromptRow | null
}) {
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
              {need.kind === 'firstPost' && firstPost ? (
                <PromptAction
                  row={firstPost}
                  primary={i === 0}
                  onUse={action =>
                    activation.aiFirstPromptCopied(firstPost.clientId, { surface: 'home_needs', platform: firstPost.platform, action })
                  }
                />
              ) : need.kind === 'managerRun' && managerRun ? (
                <PromptAction
                  row={managerRun}
                  primary={i === 0}
                  onUse={action => activation.managerRunOpened({ action, client_id: managerRun.clientId })}
                />
              ) : (
                <Link
                  href={`${base}${href}` as never}
                  className={raisedClass(i === 0 ? 'primary' : 'neutral', 'shrink-0 px-3.5 py-2 text-[12px] font-semibold')}
                >
                  {t(`${need.kind}.cta`)}
                </Link>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * Opens the user's AI with a prompt already in the chat. It also copies the
 * prompt, so a client that drops the prefill still has it one paste away. A
 * client with no such link (VS Code, Codex…) gets the copy alone.
 */
function PromptAction({
  row,
  primary,
  onUse,
}: {
  row: PromptRow
  primary: boolean
  onUse: (action: 'copy' | 'open_app') => void
}) {
  const t = useTranslations('home.needs.firstPost')
  const [copied, setCopied] = React.useState(false)
  const { prompt, url, clientName } = row
  const className = raisedClass(primary ? 'primary' : 'neutral', 'shrink-0 gap-1.5 px-3.5 py-2 text-[12px] font-semibold')

  const copy = async (action: 'copy' | 'open_app') => {
    onUse(action)
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; with a
      // link the prompt is already in the chat.
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

  if (url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => void copy('open_app')} className={className}>
        {t('open', { client: clientName })}
        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden />
      </a>
    )
  }
  return (
    <button type="button" onClick={() => void copy('copy')} className={className}>
      {copied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <ClipboardCopy className="w-3.5 h-3.5" aria-hidden />}
      {copied ? t('copied') : t('copy')}
    </button>
  )
}

/** "A", "A and B", "A, B and 2 more". */
function formatNames(names: string[]): string {
  if (names.length <= 2) return names.join(' & ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}
