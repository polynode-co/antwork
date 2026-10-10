'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import { ArrowUpRight, Bot, Check, PlugZap, RotateCcw, type LucideIcon } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { SupportNote } from '@/components/posts/dialogs/post-details/support-note'
import { PageShell } from '@/components/ui/app-page'
import { raisedClass } from '@/components/ui/raised-button'
import { homeCard, homeCardHead, homeCardTitle } from '@/components/home/card'
import { buildNeeds } from '@/lib/home/overview'
import { cn } from '@/lib/utils'

/**
 * The workspace's Support page, from "App - Support (proposal)" in antwork.pen
 * (2026-10-10). Check first, then answer, then contact: support mail is often
 * an expired token or a failed post the app already knows about, so the top
 * card shows those, each with the page that fixes it. The message form is the
 * failed-post SupportNote, opened, with the workspace's state attached so the
 * first reply does not have to ask for it.
 *
 * Built from data the app already holds (accounts, posts, the AI-client poll
 * Home shares), so opening it costs no extra reads.
 */
export default function SupportPage() {
  const t = useTranslations('workspaceSupport')
  const locale = useLocale()
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user, userProfile } = useAuth()
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const { socialAccounts, loading: accountsLoading } = useSocialAccounts()
  const base = `/workspace/${workspaceId}`

  const aiOptedOut = Boolean(userProfile?.aiOptOutAt)
  const clients = useConnectedClientsPolling('authenticated', !aiOptedOut)
  const [now] = React.useState(() => Date.now())
  const needs = buildNeeds(socialAccounts, scheduledPosts, now)
  const failed = needs.find((n) => n.kind === 'failed')
  const broken = needs.filter((n) => n.kind === 'reconnect' || n.kind === 'expiring')
  const brokenCount = broken.reduce((sum, n) => sum + n.count, 0)
  const brokenNames = [...new Set(broken.flatMap((n) => n.names))]

  const latestClient = clients?.length
    ? [...clients].sort((a, b) => (b.lastActiveAt ?? b.createdAt ?? '').localeCompare(a.lastActiveAt ?? a.createdAt ?? ''))[0]
    : null
  const aiConnected = Boolean(latestClient)

  const checks: CheckRow[] = [
    aiOptedOut
      ? { icon: Bot, ok: true, title: t('checks.aiOptedOut'), detail: t('checks.aiOptedOutDetail') }
      : clients === null
        ? { icon: Bot, ok: null, title: t('checks.checking'), detail: '' }
        : latestClient
          ? {
              icon: Bot,
              ok: true,
              title: t('checks.aiConnected', { client: latestClient.clientName || t('checks.yourAi') }),
              detail: latestClient.lastActiveAt
                ? t('checks.lastUsed', { when: relative(latestClient.lastActiveAt, now, locale) })
                : t('checks.notUsedYet'),
            }
          : {
              icon: Bot,
              ok: false,
              title: t('checks.aiMissing'),
              detail: t('checks.aiMissingDetail'),
              cta: { label: t('checks.connect'), href: `${base}/connections` },
            },
    accountsLoading
      ? { icon: PlugZap, ok: null, title: t('checks.checking'), detail: '' }
      : socialAccounts.length === 0
        ? {
            icon: PlugZap,
            ok: false,
            title: t('checks.noAccounts'),
            detail: t('checks.noAccountsDetail'),
            cta: { label: t('checks.connect'), href: `${base}/connections` },
          }
        : brokenCount > 0
          ? {
              icon: PlugZap,
              ok: false,
              title: t('checks.accountsBroken', { count: brokenCount }),
              detail: brokenNames.join(', '),
              cta: { label: t('checks.reconnect'), href: `${base}/connections` },
            }
          : {
              icon: PlugZap,
              ok: true,
              title: t('checks.accountsOk', { count: socialAccounts.length }),
              detail: t('checks.accountsOkDetail'),
            },
    failed
      ? {
          icon: RotateCcw,
          ok: false,
          title: t('checks.failed', { count: failed.count }),
          detail: t('checks.failedDetail'),
          cta: { label: t('checks.review'), href: `${base}/posts` },
        }
      : { icon: RotateCcw, ok: true, title: t('checks.noFailed'), detail: t('checks.noFailedDetail') },
  ]

  const answers = [
    { key: 'connectAi', href: '/docs/mcp' },
    { key: 'didntPublish', href: '/docs/mcp/troubleshooting' },
    { key: 'platformRules', href: '/docs/platforms' },
    { key: 'billing', href: '/pricing' },
  ] as const

  const workspaceName = currentWorkspace?.name ?? ''
  const email = user?.email ?? ''
  const name = user?.displayName || email.split('@')[0]
  const details = [
    `Workspace: ${workspaceName} (${workspaceId})`,
    `Accounts: ${socialAccounts.map((a) => `${a.platform}${a.isActive === false ? ' (inactive)' : ''}`).join(', ') || 'none'}`,
    `AI connected: ${aiOptedOut ? 'opted out' : aiConnected ? latestClient?.clientName || 'yes' : 'no'}`,
    `Failed posts: ${failed?.count ?? 0}`,
  ].join('\n')

  return (
    <PageShell bleed>
      <header className="shrink-0 flex items-center px-4 sm:px-8 py-[18px] border-b border-[#D8D3C9]">
        <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink">{t('title')}</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-auto">
        <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-8 py-7 flex flex-col gap-6">
          <div className="flex flex-col gap-1.5">
            <h2 className="font-sans text-[24px] font-bold tracking-[-0.01em] text-ink">{t('heading')}</h2>
            <p className="max-w-[620px] font-sans text-[14px] leading-[1.5] text-ink-soft">{t('intro')}</p>
          </div>

          <section aria-labelledby="support-checks" className={homeCard}>
            <div className={homeCardHead}>
              <h2 id="support-checks" className={homeCardTitle}>
                {t('checks.title')}
              </h2>
            </div>
            <ul>
              {checks.map((row, i) => (
                // Home's rule: the first thing to fix is the one orange button.
                <CheckItem key={i} row={row} primary={checks.findIndex((c) => c.cta) === i} />
              ))}
            </ul>
          </section>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_460px] items-start">
            <section aria-labelledby="support-answers" className={homeCard}>
              <div className={homeCardHead}>
                <h2 id="support-answers" className={homeCardTitle}>
                  {t('answers.title')}
                </h2>
              </div>
              <ul>
                {answers.map(({ key, href }) => (
                  <li key={key} className="border-b border-rule last:border-b-0">
                    <Link
                      href={href as never}
                      target="_blank"
                      className="group flex items-center gap-3 px-[18px] py-[14px] hover:bg-band transition-colors"
                    >
                      <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
                        <span className="font-sans text-[14px] font-semibold text-ink">{t(`answers.${key}.title`)}</span>
                        <span className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">
                          {t(`answers.${key}.detail`)}
                        </span>
                      </span>
                      <ArrowUpRight className="w-4 h-4 shrink-0 text-ink-muted group-hover:text-ink" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="support-message" className={homeCard}>
              <div className={homeCardHead}>
                <h2 id="support-message" className={homeCardTitle}>
                  {t('message.title')}
                </h2>
              </div>
              <div className="flex flex-col gap-3 px-[18px] py-4">
                <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{t('message.lead')}</p>
                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                    {t('message.attached')}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {workspaceName && <Chip>{workspaceName}</Chip>}
                    <Chip>{t('message.accounts', { count: socialAccounts.length })}</Chip>
                    <Chip>{aiConnected ? t('message.aiOn') : t('message.aiOff')}</Chip>
                  </div>
                </div>
                {email ? (
                  <SupportNote
                    defaultOpen
                    name={name}
                    email={email}
                    subject={t('message.subject', { workspace: workspaceName || workspaceId })}
                    details={details}
                    placeholder={t('message.placeholder')}
                  />
                ) : null}
              </div>
            </section>
          </div>
        </div>
      </div>
    </PageShell>
  )
}

interface CheckRow {
  icon: LucideIcon
  /** null while the answer is still loading. */
  ok: boolean | null
  title: string
  detail: string
  cta?: { label: string; href: string }
}

function CheckItem({ row, primary }: { row: CheckRow; primary: boolean }) {
  const Icon = row.icon
  return (
    <li className="flex items-center gap-3.5 px-[18px] py-[14px] border-b border-rule last:border-b-0">
      <span
        className={cn(
          'w-8 h-8 shrink-0 rounded-[4px] flex items-center justify-center',
          row.ok === false ? 'bg-[#FBEDEA] text-danger' : 'bg-band text-ink-soft'
        )}
      >
        <Icon className="w-4 h-4" aria-hidden />
      </span>
      <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
        <p className={cn('font-sans text-[14px] font-semibold', row.ok === null ? 'text-ink-muted' : 'text-ink')}>
          {row.title}
        </p>
        {row.detail && <p className="font-sans text-[12.5px] leading-[1.45] text-ink-soft line-clamp-2">{row.detail}</p>}
      </div>
      {row.cta ? (
        <Link
          href={row.cta.href as never}
          className={raisedClass(primary ? 'primary' : 'neutral', 'shrink-0 px-3.5 py-2 text-[12px] font-semibold')}
        >
          {row.cta.label}
        </Link>
      ) : row.ok ? (
        <span className="w-6 h-6 shrink-0 rounded-full bg-ok flex items-center justify-center text-white">
          <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden />
        </span>
      ) : null}
    </li>
  )
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="px-2 py-[3px] rounded-[3px] bg-band border border-rule font-sans text-[12px] text-ink-soft">
      {children}
    </span>
  )
}

function relative(iso: string, now: number, locale: string): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60_000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (Math.abs(mins) < 60) return rtf.format(mins, 'minute')
  const hours = Math.round(mins / 60)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  return rtf.format(Math.round(hours / 24), 'day')
}
