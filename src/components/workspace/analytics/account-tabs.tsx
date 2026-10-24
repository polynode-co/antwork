'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { LayoutGrid } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { PerformanceAccount } from '@/lib/metrics/performance'
import { PlatformLogo } from './analytics-ui'

/** How an account is named on a tab: its handle, or its name when it has none. */
export function accountTabLabel(account: Pick<PerformanceAccount, 'handle' | 'name' | 'platform'>): string {
  const handle = account.handle?.replace(/^@/, '')
  if (!handle) return account.name
  // X, Instagram, Threads, TikTok, Bluesky and Telegram handles read as @handles; a LinkedIn or
  // YouTube "handle" is usually a display name and gets no @.
  return ['x', 'instagram', 'threads', 'tiktok', 'bluesky', 'mastodon', 'telegram'].includes(account.platform) ? `@${handle}` : account.name || handle
}

/**
 * "All accounts" and one tab per connected account.
 *
 * Replaces the chip filter: an account is now a view of its own, with its own
 * charts, rather than a narrowing of the workspace one. Scrolls sideways on a
 * phone instead of wrapping into a wall of tabs.
 */
export function AccountTabs({
  accounts,
  selected,
  onSelect,
}: {
  accounts: PerformanceAccount[]
  /** Null is "All accounts". */
  selected: string | null
  onSelect: (accountId: string | null) => void
}) {
  const t = useTranslations('analytics.v2.tabs')

  const tab = (id: string | null, active: boolean, children: React.ReactNode, title?: string) => (
    <button
      key={id ?? 'all'}
      type="button"
      role="tab"
      aria-selected={active}
      title={title}
      onClick={() => onSelect(id)}
      className={cn(
        '-mb-px flex shrink-0 items-center gap-[7px] border-b-2 px-[11px] py-3 transition-colors',
        'focus:outline-none focus-visible:bg-band',
        active ? 'border-ink' : 'border-transparent hover:border-rule-strong',
      )}
    >
      {children}
    </button>
  )

  return (
    <div
      role="tablist"
      aria-label={t('label')}
      className="-mx-4 flex overflow-x-auto border-b border-rule px-4 scrollbar-hide sm:mx-0 sm:px-0"
    >
      {tab(
        null,
        selected === null,
        <>
          <LayoutGrid size={14} className="text-ink" aria-hidden />
          <span className={cn('whitespace-nowrap font-sans text-[13px]', selected === null ? 'font-semibold text-ink' : 'text-ink-soft')}>
            {t('all')}
          </span>
          <span className="font-mono text-[10px] text-ink-muted tabular-nums">{accounts.length}</span>
        </>,
      )}
      {accounts.map((account) =>
        tab(
          account.id,
          selected === account.id,
          <>
            <PlatformLogo platform={account.platform} />
            <span
              className={cn(
                'whitespace-nowrap font-sans text-[13px]',
                selected === account.id ? 'font-semibold text-ink' : 'text-ink-soft',
              )}
            >
              {accountTabLabel(account)}
            </span>
          </>,
          account.name,
        ),
      )}
    </div>
  )
}
