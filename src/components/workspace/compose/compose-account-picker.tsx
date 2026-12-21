'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { Check, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { accountDisplayName } from '@/components/workspace/account-avatar'
import { displayHandle } from '@/lib/platforms/display-handle'
import { getRequiredMediaTypes, isMediaRequired } from '@/lib/platforms/common/media-specs'
import type { SocialAccount } from '@/types/database'

function PlatformLogo({ platform, size = 14 }: { platform: string; size?: number }) {
  const logo = getPlatformLogo(platform)
  if (!logo) return null
  return (
    <Image src={logo} alt="" width={size} height={size} className="object-contain shrink-0" style={{ width: size, height: size }} />
  )
}

/**
 * The account's name on a chip or tab: the platform, and the handle too when
 * another connected account is on the same platform.
 */
function chipLabel(account: SocialAccount, all: SocialAccount[]): string {
  const platform = getPlatformDisplayName(account.platform)
  const twin = all.some(a => a.id !== account.id && a.platform === account.platform)
  if (!twin) return platform
  return `${platform} · ${displayHandle(account) || accountDisplayName(account)}`
}

/**
 * The picker's room while the accounts are still loading: the same rows at
 * the same heights (the label row and one row of 32px chips; on the phone the
 * one "TO" row), with quiet bars for chips. What stood here before was the
 * tall "no accounts connected" card, swapped for the short picker a moment
 * later, which moved the editor up by its height.
 */
export function ComposeAccountPickerPlaceholder({ compact }: { compact: boolean }) {
  const t = useTranslations('compose.picker')
  const chips = (
    <div className="flex items-center gap-1.5 overflow-hidden">
      {[76, 92, 84].map((w) => (
        <span key={w} className="h-8 shrink-0 rounded-[6px] bg-band" style={{ width: w }} />
      ))}
    </div>
  )
  if (compact) {
    return (
      <div className="flex items-center gap-2 min-w-0 -mx-4 px-4" aria-hidden>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted shrink-0">{t('to')}</span>
        {chips}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2.5 min-w-0" aria-hidden>
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-sans text-[13px] text-ink shrink-0">{t('label')}</span>
      </div>
      {chips}
    </div>
  )
}

/**
 * "Post to": every connected account as a chip with a checkbox (bWrAL). A
 * chosen account that cannot take the post as it stands says why on the chip
 * ("needs a video"). On the phone the same chips run in one scrolling row,
 * headed "TO" (qOP2H).
 */
export function ComposeAccountPicker({
  workspaceId,
  socialAccounts,
  selectedIds,
  platformValidations,
  mediaCount,
  compact = false,
  disabled,
  onAdd,
  onRemove,
  onSetAll,
}: {
  workspaceId: string
  socialAccounts: SocialAccount[]
  selectedIds: string[]
  platformValidations: Record<string, boolean>
  /** Attached media: a chip says "needs a video" only while there is none. */
  mediaCount: number
  /** Phone: one scrolling row, no header. */
  compact?: boolean
  disabled?: boolean
  onAdd: (accountId: string) => void
  onRemove: (accountId: string) => void
  /** Replaces the whole selection in one update; see handlePlatformsSet. */
  onSetAll: (accountIds: string[]) => void
}) {
  const t = useTranslations('compose.picker')
  const tRow = useTranslations('compose.toRow')

  const requirementFor = (account: SocialAccount): string | undefined => {
    const platform = account.platform.toLowerCase()
    if (!isMediaRequired(platform)) return undefined
    const required = getRequiredMediaTypes(platform)
    return required.length === 1 && required[0] === 'video' ? tRow('needsVideo') : tRow('needsMedia')
  }

  const allSelected = socialAccounts.length > 0 && socialAccounts.every(a => selectedIds.includes(a.id))
  const toggleAll = () => onSetAll(allSelected ? [] : socialAccounts.map(a => a.id))

  const chips = socialAccounts.map(account => {
    const isOn = selectedIds.includes(account.id)
    const faulty = isOn && platformValidations[account.id] === false
    const requirement = requirementFor(account)
    const missing = isOn && mediaCount === 0 ? requirement : undefined
    const label = chipLabel(account, socialAccounts)
    return (
      <li key={account.id} className="shrink-0">
        <button
          type="button"
          role="option"
          aria-selected={isOn}
          aria-label={[accountDisplayName(account), getPlatformDisplayName(account.platform), requirement].filter(Boolean).join(' · ')}
          title={displayHandle(account) || accountDisplayName(account)}
          disabled={disabled}
          onClick={() => (isOn ? onRemove(account.id) : onAdd(account.id))}
          className={cn(
            'inline-flex items-center gap-2 h-8 px-2.5 rounded-[6px] border font-sans text-[13px] whitespace-nowrap transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-flame/40',
            isOn
              ? faulty && missing
                ? 'border-flame/50 bg-flame-tint text-ink'
                : 'border-rule-strong bg-white text-ink'
              : 'border-transparent bg-transparent text-ink-muted hover:text-ink hover:bg-band',
            disabled && 'cursor-default'
          )}
        >
          {!compact && (
            <span
              aria-hidden
              className={cn(
                'flex w-3.5 h-3.5 items-center justify-center rounded-[3px] border',
                isOn ? 'bg-ink border-ink' : 'bg-white border-rule-strong'
              )}
            >
              {isOn && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />}
            </span>
          )}
          <span className={cn('flex', !isOn && 'opacity-60 grayscale')}>
            <PlatformLogo platform={account.platform} />
          </span>
          {label}
          {missing && <span className="text-flame">· {missing}</span>}
        </button>
      </li>
    )
  })

  const connect = (
    <li className="shrink-0">
      <Link
        href={`/workspace/${workspaceId}/connections`}
        aria-label={tRow('connectAnother')}
        title={tRow('connectAnother')}
        className="inline-flex items-center justify-center w-8 h-8 rounded-[6px] text-ink-muted hover:bg-band hover:text-ink transition-colors"
      >
        <Plus className="w-4 h-4" aria-hidden />
      </Link>
    </li>
  )

  if (compact) {
    return (
      <section className="flex items-center gap-2 min-w-0 -mx-4 px-4" aria-label={t('label')}>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted shrink-0">{t('to')}</span>
        <ul
          className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="listbox"
          aria-multiselectable
          aria-label={t('label')}
        >
          {chips}
          {connect}
        </ul>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-2.5 min-w-0" aria-label={t('label')}>
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-sans text-[13px] text-ink shrink-0">{t('label')}</span>
        <span className="ml-auto font-mono text-[11px] text-ink-muted tabular-nums">
          {selectedIds.length === 0
            ? tRow('chooseHint')
            : t('count', { selected: selectedIds.length, total: socialAccounts.length })}
        </span>
        {!disabled && socialAccounts.length > 1 && (
          <button
            type="button"
            onClick={toggleAll}
            className="font-sans text-[13px] text-ink hover:underline"
          >
            {allSelected ? t('clear') : t('selectAll')}
          </button>
        )}
      </div>
      <ul className="flex flex-wrap items-center gap-1.5" role="listbox" aria-multiselectable aria-label={t('label')}>
        {chips}
        {connect}
      </ul>
    </section>
  )
}

/**
 * Which copy the editor is showing: the text every account shares, or one
 * account's own version. Tabs along the head of the editor card (bWrAL):
 * "All 4 accounts", then each account; once one has its own copy the first
 * tab reads "Shared · 3" and that account's tab says "own copy". Opening an
 * account changes nothing; typing on it gives that account its own copy.
 *
 * There is deliberately no close control on a tab. An X beside an account
 * reads as "remove this account", a different and much worse action than
 * "stop writing separately for it": that one is spelled out in the notice
 * under the tabs.
 */
export function ComposeCopyTabs({
  accountIds,
  forkedTexts,
  activeAccount,
  socialAccounts,
  onSelect,
}: {
  accountIds: string[]
  forkedTexts: Record<string, string>
  activeAccount: string | null
  socialAccounts: SocialAccount[]
  onSelect: (accountId: string | null) => void
}) {
  const t = useTranslations('compose.picker')
  const tEditor = useTranslations('compose.editor')
  if (accountIds.length <= 1) return null

  const sharedCount = accountIds.filter(id => forkedTexts[id] === undefined).length
  const anyForked = sharedCount < accountIds.length
  const tabClass = (active: boolean) =>
    cn(
      'relative shrink-0 inline-flex items-center gap-1.5 h-10 -mb-px border-b-2 font-sans text-[13px] whitespace-nowrap transition-colors',
      active ? 'border-ink text-ink font-semibold' : 'border-transparent text-ink-soft hover:text-ink'
    )

  return (
    <div
      role="tablist"
      aria-label={t('copyFor')}
      className="flex items-center gap-5 px-4 border-b border-rule overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeAccount === null}
        title={t('sharedCopy')}
        onClick={() => onSelect(null)}
        className={tabClass(activeAccount === null)}
      >
        {anyForked
          ? tEditor('sharedTab', { count: sharedCount })
          : tEditor('allAccountsTab', { count: accountIds.length })}
      </button>
      {accountIds.map(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        if (!account) return null
        const label = chipLabel(account, socialAccounts)
        const forked = forkedTexts[accountId] !== undefined
        return (
          <button
            key={accountId}
            type="button"
            role="tab"
            aria-selected={activeAccount === accountId}
            aria-label={forked ? `${label} · ${t('ownCopy')}` : label}
            onClick={() => onSelect(accountId)}
            className={tabClass(activeAccount === accountId)}
          >
            <PlatformLogo platform={account.platform} size={13} />
            {label}
            {forked && (
              <span className="ml-0.5 px-1.5 py-px rounded-[3px] bg-flame-tint font-mono text-[10px] font-normal text-flame">
                {t('ownCopyBadge')}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
