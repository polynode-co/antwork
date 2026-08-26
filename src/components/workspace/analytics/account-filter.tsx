'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { Check, ChevronDown, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getPlatformDisplayName, getPlatformLogo, platformLogoNeedsInvert } from '@/lib/platform-utils'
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
 * in the same list rather than in a second control, because "LinkedIn" and "my
 * company page" are the same kind of choice to the person making it, and two
 * dropdowns that can contradict each other is a worse problem than a long menu.
 */

export interface AccountFilter {
  platform?: string
  accountId?: string
}

export function AccountFilterPicker({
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

  const selected = value.accountId
    ? accounts.find((a) => a.id === value.accountId)
    : undefined

  const label = selected
    ? selected.name
    : value.platform
      ? getPlatformDisplayName(value.platform)
      : t('filter.allAccounts')

  // With a single connected account there is nothing to choose between, and a
  // dropdown that can only say one thing is furniture.
  if (accounts.length <= 1) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[3px]',
            'border border-rule bg-paper hover:bg-band transition-colors',
            'font-sans text-[12px] text-ink max-w-[15rem]',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame',
          )}
        >
          {selected ? (
            <AccountAvatar account={selected} />
          ) : value.platform ? (
            <PlatformMark platform={value.platform} />
          ) : (
            <Users size={14} className="shrink-0 text-ink-muted" />
          )}
          <span className="truncate">{label}</span>
          <ChevronDown size={13} className="shrink-0 text-ink-muted" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="min-w-[15rem] max-h-[24rem] overflow-y-auto">
        <FilterRow
          selected={!value.platform && !value.accountId}
          onSelect={() => onChange({})}
          icon={<Users size={14} className="text-ink-muted" />}
          label={t('filter.allAccounts')}
        />

        {byPlatform.map(([platform, platformAccounts]) => (
          <React.Fragment key={platform}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="font-sans text-[10px] uppercase tracking-wide text-ink-faint">
              {getPlatformDisplayName(platform)}
            </DropdownMenuLabel>

            {/* Offered only where it is a real choice. With one account on a
                platform, "all of LinkedIn" and that account are the same set,
                and listing both invites the reader to look for a difference. */}
            {platformAccounts.length > 1 && (
              <FilterRow
                selected={value.platform === platform && !value.accountId}
                onSelect={() => onChange({ platform })}
                icon={<PlatformMark platform={platform} />}
                label={t('filter.allOn', { platform: getPlatformDisplayName(platform) })}
              />
            )}

            {platformAccounts.map((account) => (
              <FilterRow
                key={account.id}
                selected={value.accountId === account.id}
                onSelect={() => onChange({ accountId: account.id })}
                icon={<AccountAvatar account={account} />}
                label={account.name}
                meta={
                  account.isActive
                    ? t('metric.postsCount', { count: account.postCount })
                    : t('filter.disconnected')
                }
              />
            ))}
          </React.Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function FilterRow({
  selected,
  onSelect,
  icon,
  label,
  meta,
}: {
  selected: boolean
  onSelect: () => void
  icon: React.ReactNode
  label: string
  meta?: string
}) {
  return (
    <DropdownMenuItem onSelect={onSelect} className="gap-2 cursor-pointer">
      <span className="shrink-0 w-4 flex justify-center">{icon}</span>
      <span className="flex-1 min-w-0 truncate font-sans text-[12px]">{label}</span>
      {meta && <span className="shrink-0 font-sans text-[10px] text-ink-faint tabular-nums">{meta}</span>}
      {selected && <Check size={13} className="shrink-0 text-flame" />}
    </DropdownMenuItem>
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
      className={cn('shrink-0', platformLogoNeedsInvert(platform) && 'invert')}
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
