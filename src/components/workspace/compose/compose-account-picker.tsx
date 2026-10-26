'use client'

import React from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Check, CheckCheck, Globe, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { AccountAvatar, accountDisplayName } from '@/components/workspace/account-avatar'
import { displayHandle } from '@/lib/platforms/display-handle'
import { getRequiredMediaTypes, isMediaRequired } from '@/lib/platforms/common/media-specs'
import type { SocialAccount } from '@/types/database'

/**
 * Every connected account as a picture, above the editor, on desktop.
 *
 * "App - Compose · Postiz-style concept" in antwork.pen. The "To" chips inside
 * the editor showed the chosen accounts and hid the rest behind a "+"; with a
 * dozen accounts, choosing meant a search box. Here nothing is hidden: the
 * avatars wrap onto as many rows as they need, and a name costs a hover, so a
 * row holds twelve. The phone shows the same picker inside the editor card.
 *
 * Sizes are px, not rem: the app sets html { font-size: 14px }.
 */
export function ComposeAccountPicker({
  workspaceId,
  socialAccounts,
  selectedIds,
  platformValidations,
  disabled,
  onAdd,
  onRemove,
  onSetAll,
}: {
  workspaceId: string
  socialAccounts: SocialAccount[]
  selectedIds: string[]
  platformValidations: Record<string, boolean>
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

  return (
    <section className="flex flex-col gap-3 min-w-0" aria-label={t('label')}>
      <div className="flex items-center gap-[10px] min-w-0">
        <span className="font-sans text-[12.5px] font-semibold text-ink-soft shrink-0">
          {t('label')}
        </span>
        <span className="font-sans text-[12px] text-ink-muted">
          {selectedIds.length === 0
            ? tRow('chooseHint')
            : t('count', { selected: selectedIds.length, total: socialAccounts.length })}
        </span>
        {!disabled && socialAccounts.length > 1 && (
          <button
            type="button"
            onClick={toggleAll}
            className="ml-auto inline-flex items-center gap-[6px] font-sans text-[12px] font-semibold text-ink-soft hover:text-ink"
          >
            <CheckCheck className="w-[13px] h-[13px]" aria-hidden />
            {allSelected ? t('clear') : t('selectAll')}
          </button>
        )}
      </div>

      <ul className="flex flex-wrap gap-[10px]" role="listbox" aria-multiselectable aria-label={t('label')}>
        {socialAccounts.map(account => {
          const isOn = selectedIds.includes(account.id)
          const faulty = isOn && platformValidations[account.id] === false
          const name = accountDisplayName(account)
          // The tooltip names the account by its username alone; the badge
          // already says the platform.
          const username = displayHandle(account) || name
          const platform = getPlatformDisplayName(account.platform)
          const requirement = requirementFor(account)
          return (
            <li key={account.id} className="group relative">
              <button
                type="button"
                role="option"
                aria-selected={isOn}
                aria-label={[name, platform, requirement].filter(Boolean).join(' · ')}
                disabled={disabled}
                onClick={() => (isOn ? onRemove(account.id) : onAdd(account.id))}
                className={cn(
                  'relative flex items-center justify-center w-[48px] h-[48px] rounded-full transition-[opacity,box-shadow]',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper',
                  isOn
                    ? faulty
                      ? 'ring-2 ring-inset ring-danger'
                      : 'ring-2 ring-inset ring-flame'
                    : 'ring-1 ring-inset ring-rule opacity-[0.45] hover:opacity-100',
                  disabled && 'cursor-default'
                )}
              >
                <AccountAvatar account={account} size={40} />
                {isOn && (
                  <span
                    className={cn(
                      'absolute -top-[1px] -right-[1px] w-[17px] h-[17px] rounded-full ring-2 ring-paper flex items-center justify-center',
                      faulty ? 'bg-danger' : 'bg-flame'
                    )}
                  >
                    <Check className="w-[10px] h-[10px] text-white" strokeWidth={3.5} aria-hidden />
                  </span>
                )}
              </button>
              {/* The username, on hover or focus: the picture alone is what
                  lets a row hold twelve accounts. Anchored to the avatar's left
                  edge, not centred, so the first one in a row is not cut off by
                  the scrolling column. Out of layout (`hidden`) until shown,
                  not just transparent: a transparent one still widened the
                  scrolling column, so a click on the composer slid it sideways
                  and cut off "Post to" (prd, 2026-10-24). Capped and truncated
                  for the same reason while it is showing. */}
              <span
                role="tooltip"
                className={cn(
                  'pointer-events-none absolute left-0 top-[calc(100%+6px)] z-20 max-w-[200px] truncate',
                  'rounded-[4px] bg-ink px-[9px] py-[5px] shadow-[0_2px_6px_rgba(0,0,0,0.2)]',
                  'font-sans text-[11px] font-semibold text-white',
                  'hidden group-hover:block group-has-[:focus-visible]:block'
                )}
              >
                {username}
              </span>
            </li>
          )
        })}
        <li>
          <Link
            href={`/workspace/${workspaceId}/connections`}
            aria-label={tRow('connectAnother')}
            title={tRow('connectAnother')}
            className="flex items-center justify-center w-[48px] h-[48px] rounded-full border-[1.5px] border-[#D8D3C9] bg-paper text-ink-soft hover:border-ink hover:text-ink transition-colors"
          >
            <Plus className="w-[18px] h-[18px]" aria-hidden />
          </Link>
        </li>
      </ul>
    </section>
  )
}

/**
 * Which copy the editor is showing: the shared text, or one account's own.
 *
 * Sits outside the editor card, as pictures only ("COPY FOR" in the frame), so
 * the card starts with the text. Opening an account changes nothing; typing on
 * it gives that account its own copy, marked with a dot.
 *
 * There is deliberately no close control on a tab. An X beside an account
 * reads as "remove this account", a different and much worse action than
 * "stop writing separately for it" — that one is spelled out in the notice in
 * the card.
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
  if (accountIds.length <= 1) return null

  const anyForked = accountIds.some(id => forkedTexts[id] !== undefined)
  const tabClass = (active: boolean) =>
    cn(
      'relative flex items-center justify-center w-[40px] h-[40px] shrink-0 rounded-[8px] border transition-colors',
      active
        ? 'border-[1.5px] border-ink bg-flame-tint shadow-[0_2px_0_0_theme(colors.lift)]'
        : 'border-[#D8D3C9] bg-paper hover:border-ink'
    )

  return (
    <div role="tablist" aria-label={t('copyFor')} className="flex items-center gap-2 flex-wrap min-w-0">
      <span className="font-sans text-[12.5px] font-semibold text-ink-soft shrink-0">
        {t('copyFor')}
      </span>
      <button
        type="button"
        role="tab"
        aria-selected={activeAccount === null}
        aria-label={t('sharedCopy')}
        title={t('sharedCopy')}
        onClick={() => onSelect(null)}
        className={tabClass(activeAccount === null)}
      >
        <Globe className="w-[18px] h-[18px] text-ink-soft" aria-hidden />
      </button>
      <span className="w-px h-6 bg-[#D8D3C9] shrink-0" aria-hidden />
      {accountIds.map(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        if (!account) return null
        const label = `${accountDisplayName(account)} · ${getPlatformDisplayName(account.platform)}`
        const forked = forkedTexts[accountId] !== undefined
        return (
          <button
            key={accountId}
            type="button"
            role="tab"
            aria-selected={activeAccount === accountId}
            aria-label={forked ? `${label} · ${t('ownCopy')}` : label}
            title={label}
            onClick={() => onSelect(accountId)}
            className={tabClass(activeAccount === accountId)}
          >
            <AccountAvatar account={account} size={28} />
            {forked && (
              <span className="absolute -top-[3px] -right-[3px] w-[9px] h-[9px] rounded-full bg-flame ring-[1.5px] ring-paper" />
            )}
          </button>
        )
      })}
      {anyForked && (
        <span className="ml-auto inline-flex items-center gap-[5px] font-sans text-[11px] text-ink-muted">
          <span className="w-[7px] h-[7px] rounded-full bg-flame" aria-hidden />
          {t('ownCopy')}
        </span>
      )}
    </div>
  )
}
