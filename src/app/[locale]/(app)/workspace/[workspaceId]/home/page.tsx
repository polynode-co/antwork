'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import {
  ArrowUpRight,
  BellOff,
  Bot,
  CalendarX2,
  Check,
  ClipboardCopy,
  MessageSquareOff,
  MessageSquarePlus,
  FileClock,
  ImagePlus,
  PenSquare,
  Plug,
  PlugZap,
  RotateCcw,
  Scissors,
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
import { reconnectBlockedPosts } from '@/lib/support/broken-accounts'
import { useRoutineWarnings } from '@/components/routines/use-routine-warnings'
import { useFirstCommentLocked } from '@/hooks/use-first-comment-locked'
import { buildPulse, postPerformance } from '@/lib/home/insights'
import { buildWeek } from '@/lib/home/week'
import { Glance, HomeSection, Tile, UpNext } from '@/components/home/home-v3'
import { mostRecentlyActive, platformName } from '@/components/onboarding/setup-complete-prompt'
import { firstPromptAccount } from '@/lib/first-prompt'
import { firstAccountIntent, firstAccountPromptKey } from '@/lib/connections/first-account-prompt'
import { resolveMcpClient, type McpClientId } from '@/lib/mcp-install'
import { aiChatUrl } from '@/lib/ai-chat-url'
import { activation } from '@/lib/analytics'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { cn } from '@/lib/utils'

/**
 * The workspace's Home answers one question in five seconds: is my next week
 * covered, and does anything need me? Home v3 (Iker, 2026-11-11; design:
 * "WS · Home v3" and "Mobile — Home v3" in antwork.pen, modelled on PostHog's
 * Home): one calm centred column, no cards.
 *
 * - At a glance: the last 30 days, each number with its change and a sparkline.
 * - Up next: the next scheduled posts.
 * - For you today: actions only, each leaving when its cause is resolved.
 *   Setup steps, failures and broken connections all land here, so nothing on
 *   Home is dismissed with an X.
 * - The AI's last activity, in one line.
 *
 * Built from data the app already loads, so opening it costs no extra reads.
 */
export default function WorkspaceHomePage() {
  const t = useTranslations('home')
  const locale = useLocale()
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user } = useAuth()
  const { currentWorkspace, scheduledPosts, loading, postsLoading } = useWorkspace()
  // `allAccounts` keeps the ones that need reconnecting, which `socialAccounts`
  // (publish targets only) leaves out: Home has to warn about exactly those.
  const { socialAccounts, allAccounts, loading: accountsLoading } = useSocialAccounts()

  // "Today" and "7 days from now" have to follow the clock while the page
  // stays open, so the reference time ticks once a minute.
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  // Whether an AI is connected. Unknown until the shared poll answers, which
  // shows no "connect your AI" item rather than a wrong one.
  const clients = useConnectedClientsPolling('authenticated', true)
  const routineWarnings = useRoutineWarnings(currentWorkspace?.id)
  const firstCommentLocked = useFirstCommentLocked()
  const aiSettled = clients == null ? undefined : clients.length > 0

  // AI and an account connected, nothing drafted: the next step is asking the
  // AI for a first post, so the item opens it with that prompt in the chat.
  const tNeeds = useTranslations('home.needs')
  const tHandoff = useTranslations('firstAccount.handoff')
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
    // Handle first, and the same per-platform prompt as the first-account step
    // and the Connections card: one first post, the video or image asked for
    // up front where the platform will not publish without it.
    const account = promptAccount.accountHandle || promptAccount.accountName || platform
    const intent = firstAccountIntent(promptAccount.platform)
    const prompt = tHandoff(firstAccountPromptKey(intent), { platform, handle: account })
    firstPost = {
      account,
      prompt,
      clientId,
      clientName: meta?.name ?? tNeeds('firstPost.yourAi'),
      platform: promptAccount.platform,
      url: aiChatUrl(clientId, prompt),
    }
  }

  const perf = React.useMemo(() => postPerformance(scheduledPosts), [scheduledPosts])
  const pulse = buildPulse(perf, 30, now)
  const week = buildWeek(scheduledPosts, [], now)
  const reconnectIds = React.useMemo(
    () => new Set(reconnectBlockedPosts(scheduledPosts, allAccounts).map((p) => p.id)),
    [scheduledPosts, allAccounts]
  )
  const needs = buildNeeds(allAccounts, scheduledPosts, now, {
    aiSettled,
    emptyWeek: false,
    firstPost: firstPost?.account,
    routineWarnings,
    firstCommentLocked,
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
  const scheduledThisWeek = week.reduce((n, d) => n + d.posts.filter((p) => p.status === 'scheduled').length, 0)
  const base = `/workspace/${workspaceId}`
  const date = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(now)
  const agent = clients?.length ? mostRecentlyActive(clients) : null

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="w-full max-w-[720px] mx-auto px-5 md:px-0 pt-8 md:pt-14 pb-12 flex flex-col gap-10 md:gap-12">
          <header className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-2 min-w-0">
              <h1 className="font-ibm-plex text-[26px] md:text-[30px] font-light tracking-[-0.6px] leading-tight text-ink">{greeting}</h1>
              <p className="font-sans text-[13.5px] md:text-[14px] text-ink-soft">
                {currentWorkspace?.name ? t('v3.dateLine', { date, workspace: currentWorkspace.name }) : date}
              </p>
            </div>
            <Link href={`${base}/compose` as never} className={raisedClass('primary', 'hidden md:inline-flex shrink-0 gap-1.5 px-3 py-2 text-[12.5px] font-semibold')}>
              <PenSquare className="w-[13px] h-[13px]" aria-hidden />
              {t('newPost')}
            </Link>
          </header>

          {allAccounts.length > 0 && (
            <HomeSection title={t('v3.glance.title')} action={{ label: t('v3.glance.analytics'), href: `${base}/analytics` }}>
              <Glance pulse={pulse} locale={locale} />
            </HomeSection>
          )}

          {allAccounts.length > 0 && (
            <HomeSection
              title={t('v3.upNext.title', { count: scheduledThisWeek })}
              action={{ label: t('v3.upNext.calendar'), href: `${base}/calendar` }}
            >
              <UpNext week={week} base={base} locale={locale} limit={4} reconnect={reconnectIds} />
            </HomeSection>
          )}

          <HomeSection title={t('v3.forYou.title')}>
            <NeedsList needs={needs} base={base} firstPost={firstPost} />
            {agent && <AgentLine name={resolveMcpClient(agent)?.name ?? agent.clientName} lastActiveAt={agent.lastActiveAt} locale={locale} />}
          </HomeSection>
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
  connectAccount: { icon: Plug, tone: 'bg-flame-tint text-flame', href: '/connections' },
  connectAi: { icon: Bot, tone: 'bg-flame-tint text-flame', href: '/connections' },
  failed: { icon: RotateCcw, tone: 'bg-[#FBEDEA] text-danger', href: '/posts' },
  routineNotListening: { icon: BellOff, tone: 'bg-flame-tint text-flame', href: '/routines' },
  willFail: { icon: PlugZap, tone: 'bg-[#FBEDEA] text-danger', href: '/connections' },
  xTooLong: { icon: Scissors, tone: 'bg-[#FBEDEA] text-danger', href: '/posts?status=needs_you' },
  reconnect: { icon: PlugZap, tone: 'bg-[#FBEDEA] text-danger', href: '/connections' },
  firstCommentSkipped: { icon: MessageSquareOff, tone: 'bg-flame-tint text-flame', href: '/connections' },
  expiring: { icon: PlugZap, tone: 'bg-flame-tint text-flame', href: '/connections' },
  emptyWeek: { icon: CalendarX2, tone: 'bg-flame-tint text-flame', href: '/compose' },
  needsMedia: { icon: ImagePlus, tone: 'bg-flame-tint text-flame', href: '/posts' },
  staleDrafts: { icon: FileClock, tone: 'bg-band text-ink-soft', href: '/posts' },
}

function NeedsList({ needs, base, firstPost }: { needs: Need[]; base: string; firstPost: FirstPost | null }) {
  const t = useTranslations('home.needs')
  const tv = useTranslations('home.v3.forYou')
  if (needs.length === 0) return <p className="font-sans text-[13.5px] text-ink-soft">{tv('empty')}</p>
  return (
    <ul className="flex flex-col gap-5">
      {needs.map((need, i) => {
        const { icon: Icon, tone, href } = NEED_STYLE[need.kind]
        const names = formatNames(need.names)
        const action =
          need.kind === 'firstPost' && firstPost ? (
            <PromptAction
              row={firstPost}
              primary={i === 0}
              onUse={(action) =>
                activation.aiFirstPromptCopied(firstPost.clientId, { surface: 'home_needs', platform: firstPost.platform, action })
              }
            />
          ) : (
            <Link
              href={`${base}${need.path ?? href}` as never}
              className={raisedClass(i === 0 ? 'primary' : 'neutral', 'shrink-0 px-3.5 py-2 text-[12.5px] font-semibold')}
            >
              {t(`${need.kind}.cta`)}
            </Link>
          )
        return (
          <li key={need.kind} className="flex items-start gap-3">
            <Tile className={cn('border-transparent', tone)}>
              <Icon className="w-[15px] h-[15px]" aria-hidden />
            </Tile>
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <p className="font-sans text-[14.5px] md:text-[14px] font-medium text-ink">
                {t(`${need.kind}.title`, { count: need.count, days: need.days ?? 0, known: need.days ? 'yes' : 'no' })}
              </p>
              <p className="font-sans text-[13.5px] md:text-[13px] leading-[1.45] text-ink-soft">
                {t(`${need.kind}.detail`, { count: need.count, days: need.days ?? 0, names })}
              </p>
              {/* Phones: the action under the text, a full tap target. */}
              <div className="md:hidden pt-1.5">{action}</div>
            </div>
            <div className="hidden md:block">{action}</div>
          </li>
        )
      })}
    </ul>
  )
}

/** The AI's last activity, in one line under the list. */
function AgentLine({ name, lastActiveAt, locale }: { name: string; lastActiveAt: string | null; locale: string }) {
  const t = useTranslations('home.v3.agent')
  let when: string | null = null
  if (lastActiveAt) {
    const mins = Math.round((Date.parse(lastActiveAt) - Date.now()) / 60_000)
    if (Number.isFinite(mins)) {
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
      when =
        Math.abs(mins) < 60
          ? rtf.format(mins, 'minute')
          : Math.abs(mins) < 1440
            ? rtf.format(Math.round(mins / 60), 'hour')
            : rtf.format(Math.round(mins / 1440), 'day')
    }
  }
  return (
    <div className="flex items-center gap-3 pt-4 mt-1 border-t border-rule">
      <Tile>
        <Sparkles className="w-[14px] h-[14px] text-flame" aria-hidden />
      </Tile>
      <p className="font-sans text-[13px] text-ink-soft">
        {when ? t('lastActive', { name, when }) : t('connected', { name })}
      </p>
    </div>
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
