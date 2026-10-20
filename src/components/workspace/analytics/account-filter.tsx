'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import type { PerformanceAccount } from '@/lib/metrics/performance'

/**
 * Whose numbers the page is reporting.
 *
 * A workspace can hold more than one account on the same platform — a personal
 * LinkedIn and a company page is the ordinary case — and the per-platform cards
 * add those together. That sum is at least unit-consistent, unlike a
 * cross-platform one, but it still hides the case where one account is carrying
 * the other. This is how a reader separates them.
 *
 * Three levels, narrowing: everything, one platform, one account. Platform sits
 * in the same row rather than in a second control, because "LinkedIn" and "my
 * company page" are the same kind of choice to the person making it, and two
 * controls that can contradict each other is a worse problem than a long row.
 */

export interface AccountFilter {
  platform?: string
  accountId?: string
}

export function AccountFilterChips({
  accounts,
  value,
  onChange,
}: {
  accounts: PerformanceAccount[]
  value: AccountFilter
  onChange: (next: AccountFilter) => void
}) {
  const t = useTranslations('analytics')

  const byPlatform = React.useMemo(() => {
    const map = new Map<string, PerformanceAccount[]>()
    for (const account of accounts) {
      map.set(account.platform, [...(map.get(account.platform) ?? []), account])
    }
    return [...map.entries()]
  }, [accounts])

  // With a single connected account there is nothing to choose between, and a
  // row that can only say one thing is furniture.
  if (accounts.length <= 1) return null

  const all = !value.platform && !value.accountId

  return (
    // One click from any account to any other, or back to everything: the
    // choice the reader makes most often on this page is "whose numbers", so
    // every option is on screen rather than behind a menu. Scrolls sideways
    // on a phone instead of wrapping into a wall of chips.
    <div
      role="group"
      aria-label={t('filter.label')}
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-hide sm:mx-0 sm:flex-wrap sm:px-0"
    >
      <FilterChip
        selected={all}
        onSelect={() => onChange({})}
        icon={<Users size={13} className={all ? 'text-flame' : 'text-[#8C857D]'} />}
        label={t('filter.allAccounts')}
        meta={String(accounts.length)}
      />

      {byPlatform.map(([platform, platformAccounts]) => (
        <React.Fragment key={platform}>
          {/* Offered only where it is a real choice. With one account on a
              platform, "all of LinkedIn" and that account are the same set,
              and offering both invites the reader to look for a difference. */}
          {platformAccounts.length > 1 && (
            <FilterChip
              selected={value.platform === platform && !value.accountId}
              onSelect={() => onChange({ platform })}
              icon={<PlatformMark platform={platform} />}
              label={t('filter.allOn', { platform: getPlatformDisplayName(platform) })}
            />
          )}

          {platformAccounts.map((account) => (
            <FilterChip
              key={account.id}
              selected={value.accountId === account.id}
              onSelect={() => onChange({ accountId: account.id })}
              icon={<AccountAvatar account={account} />}
              // The handle tells two accounts of one brand apart; the name is
              // the same on every network.
              label={account.handle ? `@${account.handle.replace(/^@/, '')}` : account.name}
              title={`${account.name} · ${getPlatformDisplayName(account.platform)}`}
              meta={
                account.isActive
                  ? t('metric.postsCount', { count: account.postCount })
                  : t('filter.disconnected')
              }
              muted={!account.isActive}
            />
          ))}
        </React.Fragment>
      ))}
    </div>
  )
}

function FilterChip({
  selected,
  onSelect,
  icon,
  label,
  title,
  meta,
  muted,
}: {
  selected: boolean
  onSelect: () => void
  icon: React.ReactNode
  label: string
  title?: string
  meta?: string
  muted?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      title={title}
      className={cn(
        'flex shrink-0 items-center gap-2 rounded-[4px] px-3 py-2 transition-colors',
        selected
          ? 'border-[1.5px] border-ink bg-white'
          : 'border border-rule bg-paper hover:border-ink',
        muted && !selected && 'opacity-70'
      )}
    >
      <span className="flex w-4 shrink-0 justify-center">{icon}</span>
      <span
        className={cn(
          'whitespace-nowrap font-sans text-[12.5px]',
          selected ? 'font-semibold text-ink' : 'text-ink-soft'
        )}
      >
        {label}
      </span>
      {meta && (
        <span className="whitespace-nowrap font-mono text-[10px] text-[#8C857D] tabular-nums">{meta}</span>
      )}
    </button>
  )
}

function PlatformMark({ platform }: { platform: string }) {
  const logo = getPlatformLogo(platform)
  if (!logo) return null
  return (
    <Image
      src={logo}
      alt=""
      width={14}
      height={14}
            className="shrink-0"
    />
  )
}

function AccountAvatar({ account }: { account: PerformanceAccount }) {
  if (!account.imageUrl) return <PlatformMark platform={account.platform} />
  return (
    <Image
      src={account.imageUrl}
      alt=""
      width={16}
      height={16}
      className={cn('shrink-0 rounded-full object-cover', !account.isActive && 'grayscale opacity-60')}
    />
  )
}
