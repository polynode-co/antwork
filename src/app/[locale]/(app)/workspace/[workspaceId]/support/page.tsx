'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  Bug,
  Check,
  Lightbulb,
  Loader2,
  Mail,
  Plug,
  Plus,
  RotateCcw,
  Send,
  type LucideIcon,
} from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscriptionContext } from '@/contexts/subscription-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { sendSupportMessage } from '@/components/posts/details/support-note'
import { IssueReportModal } from '@/components/navigation/issue-report-modal'
import { RequestFeatureModal } from '@/components/navigation/request-feature-modal'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import {
  BracketEyebrow,
  ContextChip,
  MonoCaption,
  PlatformMark,
  TitleIcon,
  fieldClass,
  platformName,
} from '@/components/support/help-bits'
import { buildNeeds } from '@/lib/home/overview'
import { reportClientFailure } from '@/lib/client-failure'
import { accountDisplayName, brokenAccounts, postsAtRisk } from '@/lib/support/broken-accounts'
import { SUPPORT_EMAIL } from '@/lib/support/contact'
import { cn } from '@/lib/utils'

/**
 * The workspace's Support page (antwork.pen ps8z4; ox9Wy once a message is
 * sent). Check first, then answer, then contact: an expired token or a failed
 * post is something the app already knows about, so the top table shows
 * those, each with the page that fixes it. The message goes
 * through `/api/contact` with the workspace's state attached, so the first
 * reply does not have to ask for it.
 *
 * Built from data the app already holds (accounts, posts, the AI-client poll
 * Home shares), so opening it costs no extra reads.
 */
export default function SupportPage() {
  const t = useTranslations('workspaceSupport')
  const locale = useLocale()
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user } = useAuth()
  const { subscription } = useSubscriptionContext()
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  // Every account: the publishable list leaves out the ones needing a reconnect.
  const { allAccounts, loading: accountsLoading } = useSocialAccounts()
  const base = `/workspace/${workspaceId}`
  const [reportOpen, setReportOpen] = React.useState(false)
  const [requestOpen, setRequestOpen] = React.useState(false)

  const clients = useConnectedClientsPolling('authenticated', true)
  const [now] = React.useState(() => Date.now())
  const needs = buildNeeds(allAccounts, scheduledPosts, now, { emptyWeek: false })
  const failedNeed = needs.find((n) => n.kind === 'failed')
  const failedPosts = scheduledPosts.filter((p) => p.status === 'failed' && !p.deletedAt)
  const broken = brokenAccounts(allAccounts)
  const atRisk = postsAtRisk(scheduledPosts, broken)
  const brokenPlatforms = [...new Set(broken.map((a) => a.platform))]

  const latestClient = clients?.length
    ? [...clients].sort((a, b) => (b.lastActiveAt ?? b.createdAt ?? '').localeCompare(a.lastActiveAt ?? a.createdAt ?? ''))[0]
    : null
  const aiConnected = Boolean(latestClient)

  const checks: CheckRow[] = [
    {
      icon: Bot,
      label: t('checks.ai'),
      ...(clients === null
        ? { ok: null, status: t('checks.checking'), detail: '' }
        : latestClient
          ? {
              ok: true,
              status: t('checks.aiConnected', { client: latestClient.clientName || t('checks.yourAi') }),
              detail: latestClient.lastActiveAt
                ? t('checks.lastUsed', { when: relative(latestClient.lastActiveAt, now, locale) })
                : t('checks.notUsedYet'),
            }
          : {
              ok: false,
              status: t('checks.aiMissing'),
              detail: t('checks.aiMissingDetail'),
              cta: { label: t('checks.connect'), href: `${base}/connections` },
            }),
    },
    {
      icon: Plug,
      label: t('checks.accounts'),
      ...(accountsLoading
        ? { ok: null, status: t('checks.checking'), detail: '' }
        : allAccounts.length === 0
          ? {
              ok: false,
              status: t('checks.noAccounts'),
              detail: t('checks.noAccountsDetail'),
              cta: { label: t('checks.connect'), href: `${base}/connections` },
            }
          : broken.length > 0
            ? {
                ok: false,
                platform: brokenPlatforms.length === 1 ? brokenPlatforms[0] : undefined,
                status: t('checks.accountsBroken', { count: broken.length }),
                detail: `${broken.map((a) => `${platformName(a.platform)} · ${accountDisplayName(a)}`).join(', ')}. ${t('checks.brokenDetail', { count: atRisk })}`,
                cta: { label: t('checks.reconnect'), href: `${base}/connections` },
              }
            : {
                ok: true,
                status: t('checks.accountsOk', { count: allAccounts.length }),
                detail: t('checks.accountsOkDetail'),
              }),
    },
    {
      icon: RotateCcw,
      label: t('checks.failedPosts'),
      ...(failedNeed
        ? {
            ok: false,
            platform: failedPosts.length === 1 ? failedPosts[0].platform : undefined,
            status: t('checks.failed', { count: failedNeed.count }),
            detail:
              failedPosts.length === 1 && failedPosts[0].platform
                ? t('checks.failedDetailOne', {
                    platform: platformName(failedPosts[0].platform),
                    text: snippet(failedPosts[0].content?.text ?? ''),
                  })
                : t('checks.failedDetail'),
            cta: { label: t('checks.review'), href: `${base}/posts` },
          }
        : { ok: true, status: t('checks.noFailed'), detail: t('checks.noFailedDetail') }),
    },
  ]
  const needYou = checks.filter((c) => c.ok === false).length
  const firstCta = checks.findIndex((c) => c.cta)

  const answers = [
    { key: 'connectAi', href: '/docs/mcp' },
    { key: 'didntPublish', href: '/docs/mcp/troubleshooting' },
    { key: 'platformRules', href: '/docs/platforms' },
    // Not with billing off (`billing-off.ts`): there are no plans to read about.
    ...(subscription?.billingOff ? [] : [{ key: 'billing', href: '/pricing' } as const]),
    { key: 'prompts', href: '/docs/skills' },
  ] as const

  const workspaceName = currentWorkspace?.name ?? ''
  const email = user?.email ?? ''
  const name = user?.displayName || email.split('@')[0]
  const chips = [
    workspaceName,
    t('message.accounts', { count: allAccounts.length }),
    aiConnected ? t('message.aiOn') : t('message.aiOff'),
    ...(failedPosts.length ? [t('message.failed', { count: failedPosts.length })] : []),
  ].filter(Boolean)
  const details = [
    `Workspace: ${workspaceName} (${workspaceId})`,
    `Accounts: ${allAccounts.map((a) => `${a.platform}${broken.includes(a) ? ' (needs reconnecting)' : ''}`).join(', ') || 'none'}`,
    `AI connected: ${aiConnected ? latestClient?.clientName || 'yes' : 'no'}`,
    `Failed posts: ${failedPosts.length}`,
  ].join('\n')
  const hint =
    brokenPlatforms.length === 1
      ? t('message.sentHintOne', { platform: platformName(brokenPlatforms[0]) })
      : brokenPlatforms.length > 1
        ? t('message.sentHintMany')
        : ''

  const pad = 'px-4 sm:px-6 md:px-7'

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <header className={cn(pad, 'pt-6 md:pt-8 flex flex-wrap items-start justify-between gap-4')}>
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">{t('heading')}</h1>
            <p className="font-sans text-[13px] text-ink-soft">{t('lede')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setReportOpen(true)} className={flatButtonClass()}>
              <Bug className="w-3.5 h-3.5" />
              {t('reportIssue')}
            </button>
            <Link href="/docs/mcp" target="_blank" className={flatButtonClass()}>
              <BookOpen className="w-3.5 h-3.5" />
              {t('docs')}
              <ArrowUpRight className="w-3.5 h-3.5 text-ink-muted" />
            </Link>
          </div>
        </header>

        <div className={cn(pad, 'py-6 flex flex-col gap-7')}>
          <section aria-labelledby="support-checks" className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div className="flex items-baseline gap-2.5">
                <h2 id="support-checks" className="font-sans text-[14px] font-semibold text-ink">
                  {t('checks.title')}
                </h2>
                <MonoCaption>{t('checks.summary', { count: checks.length, need: needYou })}</MonoCaption>
              </div>
              <span className="hidden md:inline font-sans text-[12px] text-ink-muted">{t('checks.source')}</span>
            </div>
            <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
              <div className="hidden md:grid grid-cols-[220px_minmax(0,1fr)_minmax(0,1.6fr)_96px] gap-4 px-4 py-2 border-b border-rule bg-band/60">
                <MonoCaption>{t('checks.colCheck')}</MonoCaption>
                <MonoCaption>{t('checks.colStatus')}</MonoCaption>
                <MonoCaption>{t('checks.colDetail')}</MonoCaption>
                <span />
              </div>
              <ul>
                {checks.map((row, i) => (
                  // Home's rule: the first thing to fix is the one orange button.
                  <CheckItem key={row.label} row={row} primary={i === firstCta} okLabel={t('checks.ok')} />
                ))}
              </ul>
            </div>
          </section>

          <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_440px] items-start">
            <div className="flex flex-col gap-7 min-w-0">
              <section aria-labelledby="support-answers" className="flex flex-col gap-2.5">
                <div className="flex items-baseline gap-2.5">
                  <h2 id="support-answers" className="font-sans text-[14px] font-semibold text-ink">
                    {t('answers.title')}
                  </h2>
                  <MonoCaption>{t('answers.eyebrow')}</MonoCaption>
                </div>
                <ul className="bg-white border border-rule rounded-[6px] overflow-hidden">
                  {answers.map(({ key, href }) => (
                    <li key={key} className="border-b border-rule last:border-b-0">
                      <Link
                        href={href as never}
                        target="_blank"
                        className="group flex items-center gap-4 px-4 py-3 hover:bg-band transition-colors"
                      >
                        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                          <span className="font-sans text-[14px] font-medium text-ink">{t(`answers.${key}.title`)}</span>
                          <span className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">{t(`answers.${key}.detail`)}</span>
                        </span>
                        <span className="hidden sm:inline font-mono text-[11px] text-ink-muted">{href}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-ink-muted group-hover:text-ink" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>

              <section aria-labelledby="support-other" className="flex flex-col gap-2.5">
                <h2 id="support-other" className="font-sans text-[14px] font-semibold text-ink">
                  {t('other.title')}
                </h2>
                <ul className="bg-white border border-rule rounded-[6px] overflow-hidden">
                  <OtherWay icon={Mail} label={t('other.email')} note={t('other.emailNote')}>
                    <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-flame">
                      {SUPPORT_EMAIL}
                    </a>
                  </OtherWay>
                  <OtherWay icon={Bot} label={t('other.ai')} note={t('other.aiNote')}>
                    report_issue
                  </OtherWay>
                  <OtherWay icon={Lightbulb} label={t('other.ideas')} note={t('other.ideasNote')}>
                    <button type="button" onClick={() => setRequestOpen(true)} className="hover:text-flame">
                      {t('other.ideasLink')}
                    </button>
                  </OtherWay>
                </ul>
              </section>
            </div>

            <section aria-labelledby="support-message" className="flex flex-col gap-2.5">
              <div className="flex items-baseline gap-2.5">
                <h2 id="support-message" className="font-sans text-[14px] font-semibold text-ink">
                  {t('message.title')}
                </h2>
                <MonoCaption>{t('message.eyebrow')}</MonoCaption>
              </div>
              {email ? (
                <MessageCard
                  name={name}
                  email={email}
                  subject={t('message.subject', { workspace: workspaceName || workspaceId })}
                  details={details}
                  chips={chips}
                  hint={hint}
                />
              ) : null}
            </section>
          </div>
        </div>
      </div>
      <IssueReportModal open={reportOpen} onOpenChange={setReportOpen} workspaceId={workspaceId} />
      <RequestFeatureModal open={requestOpen} onOpenChange={setRequestOpen} workspaceId={workspaceId} />
    </PageShell>
  )
}

interface CheckRow {
  icon: LucideIcon
  label: string
  /** null while the answer is still loading. */
  ok: boolean | null
  status: string
  /** The network the status is about, drawn beside it. */
  platform?: string
  detail: string
  cta?: { label: string; href: string }
}

function CheckItem({ row, primary, okLabel }: { row: CheckRow; primary: boolean; okLabel: string }) {
  const Icon = row.icon
  return (
    <li
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[220px_minmax(0,1fr)_minmax(0,1.6fr)_96px] items-center gap-x-4 gap-y-1 px-4 py-3 border-b border-rule last:border-b-0',
        row.ok === false && 'bg-[#FDF6F2]',
      )}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <Icon className="w-4 h-4 shrink-0 text-ink-soft" aria-hidden />
        <span className="font-sans text-[14px] text-ink truncate">{row.label}</span>
      </span>
      <span className="order-3 md:order-none col-span-2 md:col-span-1 flex items-center gap-2 min-w-0">
        <span
          className={cn(
            'w-1.5 h-1.5 shrink-0 rounded-full',
            row.ok === null ? 'bg-ink-faint' : row.ok ? 'bg-ok' : 'bg-danger',
          )}
          aria-hidden
        />
        {row.platform && <PlatformMark platform={row.platform} />}
        <span
          className={cn(
            'font-sans text-[13.5px] truncate',
            row.ok === null ? 'text-ink-muted' : row.ok ? 'text-ok' : 'text-danger',
          )}
        >
          {row.status}
        </span>
      </span>
      <span className="order-4 md:order-none col-span-2 md:col-span-1 font-sans text-[13px] leading-[1.45] text-ink-soft line-clamp-2">
        {row.detail}
      </span>
      <span className="order-2 md:order-none flex justify-end">
        {row.cta ? (
          <Link href={row.cta.href as never} className={flatButtonClass(primary ? 'primary' : 'neutral')}>
            {row.cta.label}
          </Link>
        ) : row.ok ? (
          <span className="flex items-center gap-1 font-mono text-[11px] uppercase text-ok">
            <Check className="w-3.5 h-3.5" aria-hidden />
            {okLabel}
          </span>
        ) : null}
      </span>
    </li>
  )
}

function OtherWay({
  icon: Icon,
  label,
  note,
  children,
}: {
  icon: LucideIcon
  label: string
  note: string
  children: React.ReactNode
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:grid-cols-[150px_200px_minmax(0,1fr)] items-center gap-x-4 gap-y-0.5 px-4 py-2.5 border-b border-rule last:border-b-0">
      <span className="flex items-center gap-2.5">
        <Icon className="w-4 h-4 shrink-0 text-ink-soft" aria-hidden />
        <span className="font-sans text-[14px] font-medium text-ink">{label}</span>
      </span>
      <span className="font-mono text-[12px] text-ink truncate">{children}</span>
      <span className="col-span-2 sm:col-span-1 font-sans text-[12.5px] leading-[1.45] text-ink-soft">{note}</span>
    </li>
  )
}

/** The "Message me" card: the form, then what was sent once it went. */
function MessageCard({
  name,
  email,
  subject,
  details,
  chips,
  hint,
}: {
  name: string
  email: string
  subject: string
  details: string
  chips: string[]
  hint: string
}) {
  const t = useTranslations('workspaceSupport.message')
  const [note, setNote] = React.useState('')
  const [state, setState] = React.useState<'idle' | 'sending' | 'error'>('idle')
  const [sent, setSent] = React.useState<{ note: string; chips: string[] } | null>(null)
  // `/api/contact` drops a submit inside its bot window; the clock starts when the box appears.
  const openedAt = React.useRef(0)
  React.useEffect(() => {
    if (!sent) openedAt.current = Date.now()
  }, [sent])

  const send = async () => {
    setState('sending')
    try {
      const ok = await sendSupportMessage({ name, email, subject, note, details, openedAt: openedAt.current })
      if (!ok) {
        setState('error')
        return
      }
      setSent({ note: note.trim(), chips })
      setNote('')
      setState('idle')
    } catch (error) {
      reportClientFailure(error, 'workspace_support.message')
      setState('error')
    }
  }

  const footer = 'flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-rule bg-band/50'

  if (sent) {
    return (
      <div aria-live="polite" className="bg-white border border-rule rounded-[6px] overflow-hidden">
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-start gap-3">
            <TitleIcon done>
              <Check className="w-4 h-4" />
            </TitleIcon>
            <div className="flex flex-col gap-1">
              <BracketEyebrow>{t('sentEyebrow')}</BracketEyebrow>
              <p className="font-ibm-plex font-light text-[22px] leading-[1.15] text-ink">{t('sentTitle')}</p>
            </div>
          </div>
          <p className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">
            {[t('sentBody', { email }), hint].filter(Boolean).join(' ')}
          </p>
          <div className="px-3 py-2.5 bg-band/60 border border-rule rounded-[6px] flex flex-col gap-1.5">
            <p className="font-sans text-[13.5px] leading-[1.55] text-ink whitespace-pre-wrap break-words">{sent.note}</p>
            <p className="font-mono text-[11px] text-ink-muted">+ {sent.chips.join(' · ')}</p>
          </div>
        </div>
        <div className={footer}>
          <span className="font-sans text-[12.5px] text-ink-muted">{t('anotherLead')}</span>
          <button type="button" onClick={() => setSent(null)} className={flatButtonClass()}>
            <Plus className="w-3.5 h-3.5" />
            {t('another')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
      <div className="flex flex-col gap-3 p-4">
        <p className="font-sans text-[13.5px] leading-[1.5] text-ink-soft">{t('lead')}</p>
        <textarea
          aria-label={t('title')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={6}
          maxLength={2000}
          disabled={state === 'sending'}
          placeholder={t('placeholder')}
          className={cn(fieldClass, note && 'border-ink')}
        />
        <div className="flex flex-col gap-1.5">
          <MonoCaption>{t('attached')}</MonoCaption>
          <div className="flex flex-wrap gap-1.5">
            {chips.map((chip) => (
              <ContextChip key={chip}>{chip}</ContextChip>
            ))}
          </div>
        </div>
        {state === 'error' && <p className="font-sans text-[12.5px] text-danger">{t('error')}</p>}
      </div>
      <div className={footer}>
        <span className="font-sans text-[12.5px] text-ink-muted truncate">{t('replyTo', { email })}</span>
        <button type="button" onClick={send} disabled={state === 'sending' || !note.trim()} className={flatButtonClass()}>
          {state === 'sending' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          {state === 'sending' ? t('sending') : t('send')}
        </button>
      </div>
    </div>
  )
}

function snippet(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 40 ? `${line.slice(0, 39)}…` : line
}

function relative(iso: string, now: number, locale: string): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60_000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (Math.abs(mins) < 60) return rtf.format(mins, 'minute')
  const hours = Math.round(mins / 60)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  return rtf.format(Math.round(hours / 24), 'day')
}
