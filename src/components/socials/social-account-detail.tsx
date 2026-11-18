'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft, Settings } from 'lucide-react'
import type { SocialAccount } from '@/types/database'
import { cn } from '@/lib/utils'
import { getImageUrl } from '@/lib/image-utils'
import { accountInitials } from '@/lib/socials/account-initials'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import { AccountHealthPill } from '@/components/socials/account-health-pill'
import { isBillableAccount, isPausedAccount } from '@/lib/socials/billable-account'
import { AccountPosts } from '@/components/workspace/analytics/account-posts'
import { Panel, PanelHeader } from '@/components/ui/app-surface'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { FIELD_LABEL } from '@/components/ui/text-styles'
import { accountSubtitle } from '@/lib/platforms/display-handle'

interface AccountStats {
  total: number
  published: number
  scheduled: number
  draft: number
  failed: number
}

interface SocialAccountDetailProps {
  account: SocialAccount
  stats: AccountStats
  workspaceId: string
  locale: string
}

/** The dot that ties a counter to the chips in the list under it. */
const STAT_DOT: Record<string, string> = {
  total: 'bg-ink',
  published: 'bg-ok',
  scheduled: 'bg-info',
  draft: 'bg-[#8C857D]',
  failed: 'bg-danger',
}

/**
 * One connected account: who it is, whether it can still publish, what it has
 * posted.
 *
 * Rebuilt on the workspace kit. It was the last page in the app still drawing
 * shadcn `Badge`/`Button`/`Avatar` on the Tailwind default palette — grey
 * cards, a green `bg-green-100` health badge, and post status pills in
 * `bg-green-900/30 text-green-300`, which are dark-theme tints left over from
 * a redesign the rest of the app finished. Next to /posts or /analytics it read
 * as a different product.
 *
 * Nothing here is a second source of truth: the counters come from the same
 * `getPostOverallStatus` the posts tabs use, and a row opens the same
 * post details page that /posts, /calendar and the analytics panel open.
 */
export function SocialAccountDetail({
  account,
  stats,
  workspaceId,
  locale,
}: SocialAccountDetailProps) {
  const t = useTranslations('socials.accountDetail')
  const tPosts = useTranslations('socials.accountDetail.recentPosts')
  const tStats = useTranslations('socials.accountDetail.stats')
  const tConn = useTranslations('socials.accountDetail.connection')

  const brand = PLATFORM_BRAND[account.platform as SocialPlatform]
  const profileImageUrl = account.profileImageUrl ? getImageUrl(account.profileImageUrl) : null
  // Platforms whose CDNs reject the Next.js image optimizer's fetch.
  const unoptimized = ['tiktok', 'instagram', 'facebook'].includes(account.platform)
  const handle = accountSubtitle(account)
  // A type with no label (a new platform's) shows nothing rather than its key.
  const accountTypeLabel =
    account.accountType && t.has(`accountType.${account.accountType}`) ? t(`accountType.${account.accountType}`) : null

  const formatDate = (value: unknown) => {
    if (!value) return '—'
    const d = new Date(value as string | Date)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleString(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  }
  // Whether it may publish, asked the way billing asks it (`billable-account.ts`).
  const state = isPausedAccount(account) ? 'paused' : isBillableAccount(account) ? 'active' : 'inactive'
  const connectionRows = [
    { key: 'health', label: tConn('health'), value: <AccountHealthPill status={account.tokenHealthStatus} /> },
    { key: 'state', label: tConn('state'), value: tConn(`states.${state}`) },
    { key: 'lastSync', label: tConn('lastSync'), value: formatDate(account.lastSyncAt) },
    { key: 'lastCheck', label: tConn('lastCheck'), value: formatDate(account.lastHealthCheckAt) },
    { key: 'connected', label: tConn('connected'), value: formatDate(account.connectedAt) },
    { key: 'firstConnected', label: tConn('firstConnected'), value: formatDate(account.firstConnectedAt ?? account.connectedAt) },
    ...(account.expiresAt ? [{ key: 'expires', label: tConn('expires'), value: formatDate(account.expiresAt) }] : []),
    ...(account.refreshTokenExpiresAt
      ? [{ key: 'reconnectBy', label: tConn('reconnectBy'), value: formatDate(account.refreshTokenExpiresAt) }]
      : []),
  ]

  const tiles = [
    { key: 'total', label: tStats('totalPosts'), value: stats.total },
    { key: 'published', label: tStats('published'), value: stats.published },
    { key: 'scheduled', label: tStats('scheduled'), value: stats.scheduled },
    { key: 'draft', label: tStats('drafts'), value: stats.draft },
    { key: 'failed', label: tStats('failed'), value: stats.failed },
  ]

  return (
    <>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 font-sans text-[12px] min-w-0">
        <Link
          href={`/${locale}/workspace/${workspaceId}/connections`}
          className="flex items-center gap-1.5 text-ink-muted hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t('backToSocials')}
        </Link>
        <span className="text-ink-faint">/</span>
        <span className="text-ink font-medium truncate">{account.accountName}</span>
      </div>

      {/* Identity */}
      <header className="flex items-center gap-4 flex-wrap pb-6 border-b border-rule">
        <span className="relative shrink-0">
          <span className="flex items-center justify-center w-14 h-14 overflow-hidden bg-band border-[1.5px] border-ink rounded-[4px]">
            {profileImageUrl ? (
              <Image
                src={profileImageUrl}
                alt=""
                width={56}
                height={56}
                unoptimized={unoptimized}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-sans text-[18px] font-bold text-ink-muted">
                {accountInitials(account.accountName)}
              </span>
            )}
          </span>
          {brand && (
            <span className="absolute -bottom-1.5 -right-1.5 flex items-center justify-center w-6 h-6 bg-paper border-[1.5px] border-ink rounded-[4px]">
              <Image
                src={brand.logo}
                alt={brand.name}
                width={13}
                height={13}
                className="w-[13px] h-[13px] object-contain"
                unoptimized
              />
            </span>
          )}
        </span>

        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink truncate">
              {account.accountName}
            </h1>
            <AccountHealthPill status={account.tokenHealthStatus} />
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-ink-muted min-w-0">
            {handle && <span className="truncate">{handle}</span>}
            {handle && accountTypeLabel && <span aria-hidden>·</span>}
            {accountTypeLabel && <span>{accountTypeLabel}</span>}
          </div>
        </div>

        <div className="flex items-center gap-2 ml-auto shrink-0">
          <Link
            href={`/${locale}/workspace/${workspaceId}/connections`}
            className={raisedButtonClass('neutral', 'sm')}
          >
            <Settings className="w-3.5 h-3.5" />
            {t('manage')}
          </Link>
        </div>
      </header>

      {/* Connection status, read only: whether it can publish and when it was last seen working. */}
      <Panel className="rounded-[4px] overflow-hidden">
        <PanelHeader title={tConn('title')} />
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 p-4">
          {connectionRows.map((row) => (
            <div key={row.key} className="flex flex-col gap-1 min-w-0">
              <dt className={FIELD_LABEL}>{row.label}</dt>
              <dd className="font-sans text-[13px] text-ink truncate">{row.value}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      {/* Counters. Every one of these read 0 until the query behind them was
          fixed — they were filtering on `platforms`, a field the single-account
          migration deleted. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {tiles.map((tile) => (
          <div
            key={tile.key}
            className="flex flex-col gap-2 rounded-[4px] border-[1.5px] border-ink bg-paper p-[17px] shadow-[0_3px_0_0_theme(colors.lift)]"
          >
            <span className="flex items-center gap-2">
              <span
                className={cn('w-1.5 h-1.5 rounded-full shrink-0', STAT_DOT[tile.key])}
                aria-hidden
              />
              <span className={FIELD_LABEL}>
                {tile.label}
              </span>
            </span>
            <span
              className={cn(
                'font-sans text-[30px] font-bold leading-[30px] tracking-[-0.02em] tabular-nums',
                tile.key === 'failed' && tile.value > 0 ? 'text-danger' : 'text-ink'
              )}
            >
              {tile.value.toLocaleString(locale)}
            </span>
          </div>
        ))}
      </div>

      {/* The account's posts: the Posts page's table, narrowed to this account, read only. */}
      <Panel className="rounded-[4px] overflow-hidden">
        <PanelHeader title={tPosts('title')} count={stats.total > 0 ? stats.total : undefined} />
        <div className="p-3 sm:p-4">
          <AccountPosts workspaceId={workspaceId} accountId={account.id} readOnly />
        </div>
      </Panel>
    </>
  )
}
