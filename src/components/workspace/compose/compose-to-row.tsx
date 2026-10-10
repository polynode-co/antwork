'use client'

import React from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Check, Plus, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { AccountAvatar } from '@/components/workspace/account-avatar'
import { getRequiredMediaTypes, isMediaRequired } from '@/lib/platforms/common/media-specs'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { raisedClass } from '@/components/ui/raised-button'
import { useIsMobile } from '@/hooks/use-mobile'
import type { SocialAccount } from '@/types/database'

/**
 * Where the post goes, as the first line of the editor card.
 *
 * This replaces a grid of account cards that sat above the editor and took
 * two rows of ~100px on a workspace with eight accounts, before a word was
 * written. The accounts are a property of what you are writing, so they are
 * now the "To" line of it: the chosen ones as chips, everything else one
 * click away in a searchable list.
 *
 * The cards also used radio dots for what is a multi-select (one post per
 * account), so the list here says it with checkboxes.
 *
 * Sizes are px, not rem: the app sets html { font-size: 14px }.
 */
export function ComposeToRow({
  workspaceId,
  socialAccounts,
  selectedIds,
  platformValidations,
  disabled,
  onAdd,
  onRemove,
}: {
  workspaceId: string
  socialAccounts: SocialAccount[]
  selectedIds: string[]
  platformValidations: Record<string, boolean>
  disabled?: boolean
  onAdd: (accountId: string) => void
  onRemove: (accountId: string) => void
}) {
  const t = useTranslations('compose.toRow')
  const [open, setOpen] = React.useState(false)
  const isMobile = useIsMobile()
  const [query, setQuery] = React.useState('')

  const selected = selectedIds
    .map(id => socialAccounts.find(a => a.id === id))
    .filter((a): a is SocialAccount => Boolean(a))
  const remaining = socialAccounts.length - selected.length

  const requirementFor = (account: SocialAccount): string | undefined => {
    const platform = account.platform.toLowerCase()
    if (!isMediaRequired(platform)) return undefined
    const required = getRequiredMediaTypes(platform)
    return required.length === 1 && required[0] === 'video' ? t('needsVideo') : t('needsMedia')
  }

  const q = query.trim().toLowerCase()
  const listed = q
    ? socialAccounts.filter(a =>
        [a.accountName, a.accountHandle, getPlatformDisplayName(a.platform)]
          .filter(Boolean)
          .some(s => String(s).toLowerCase().includes(q))
      )
    : socialAccounts

  const toggle = (id: string) => (selectedIds.includes(id) ? onRemove(id) : onAdd(id))

  // One list, two containers: a popover under the "+" on desktop, a bottom
  // drawer on a phone ("Compose — mobile flow" in antwork.pen).
  const pickerBody = (
    <>
    <label className="flex items-center gap-2 px-3 py-[10px] border-b border-rule">
      <Search className="w-[14px] h-[14px] text-ink-muted shrink-0" aria-hidden />
      <input
        autoFocus
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder={t('search')}
        className="flex-1 min-w-0 bg-transparent outline-none font-sans text-[13px] text-ink placeholder:text-ink-faint"
      />
    </label>
    <ul className="max-h-[320px] overflow-y-auto p-[6px]" role="listbox" aria-multiselectable>
      {listed.length === 0 && (
        <li className="px-2 py-3 font-sans text-[12px] text-ink-muted">{t('noMatch')}</li>
      )}
      {listed.map(account => {
        const isOn = selectedIds.includes(account.id)
        const requirement = requirementFor(account)
        return (
          <li key={account.id}>
            <button
              type="button"
              role="option"
              aria-selected={isOn}
              onClick={() => toggle(account.id)}
              className="w-full flex items-center gap-[10px] px-2 py-[7px] rounded-[3px] text-left hover:bg-band transition-colors"
            >
              <span
                className={cn(
                  'w-4 h-4 shrink-0 flex items-center justify-center rounded-[3px] border-[1.5px]',
                  isOn ? 'bg-ink border-ink' : 'bg-paper border-[#D8D3C9]'
                )}
              >
                {isOn && <Check className="w-[11px] h-[11px] text-white" strokeWidth={3} aria-hidden />}
              </span>
              <AccountAvatar account={account} size={26} />
              <span className="flex flex-col min-w-0">
                <span className="font-sans text-[13px] font-semibold text-ink truncate">
                  {nameOf(account)}
                </span>
                <span className="font-sans text-[11px] text-ink-muted truncate">
                  {getPlatformDisplayName(account.platform)}
                  {requirement ? ` · ${requirement}` : ''}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
    <Link
      href={`/workspace/${workspaceId}/connections`}
      className="flex items-center gap-[6px] px-3 py-[10px] border-t border-rule bg-band font-sans text-[12px] font-semibold text-ink-soft hover:text-ink"
    >
      <Plus className="w-[12px] h-[12px]" aria-hidden />
      {t('connectAnother')}
    </Link>
    </>
  )


  return (
    <div className="flex items-center gap-2 flex-wrap px-4 py-[10px] border-b border-rule min-w-0">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-ink-warm shrink-0">
        {t('to')}
      </span>

      {selected.map(account => {
        const faulty = platformValidations[account.id] === false
        const name = nameOf(account)
        return (
          <span
            key={account.id}
            title={faulty ? requirementFor(account) : undefined}
            className={cn(
              'inline-flex items-center gap-[7px] h-[30px] pl-1 pr-[6px] rounded-full border min-w-0',
              faulty ? 'bg-[#FBEDED] border-danger/40' : 'bg-band border-[#D8D3C9]'
            )}
          >
            <AccountAvatar account={account} size={22} />
            <span
              className={cn(
                'font-sans text-[13px] font-semibold truncate max-w-[150px]',
                faulty ? 'text-danger' : 'text-ink'
              )}
            >
              {name}
            </span>
            {!disabled && (
              <button
                type="button"
                onClick={() => onRemove(account.id)}
                aria-label={t('remove', { name })}
                className={cn(
                  'w-[18px] h-[18px] flex items-center justify-center rounded-full transition-colors',
                  faulty ? 'text-danger hover:bg-danger/10' : 'text-ink-muted hover:text-ink hover:bg-rule'
                )}
              >
                <X className="w-[12px] h-[12px]" aria-hidden />
              </button>
            )}
          </span>
        )
      })}

      {!disabled && isMobile && (
        <>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={cn(
              'inline-flex items-center gap-[5px] h-[30px] pl-2 pr-[10px] rounded-full border transition-colors',
              'font-sans text-[12px] font-semibold',
              selected.length === 0 ? 'border-ink text-ink bg-flame-tint' : 'border-[#D8D3C9] text-ink-soft'
            )}
          >
            <Plus className="w-[12px] h-[12px]" aria-hidden />
            {selected.length === 0 ? t('choose') : t('add')}
          </button>
          <Drawer
            open={open}
            onOpenChange={(next) => {
              setOpen(next)
              if (!next) setQuery('')
            }}
          >
            <DrawerContent className="max-h-[88dvh] bg-paper border-t-[1.5px] border-ink rounded-t-[20px]">
              <div className="flex flex-col gap-1 px-4 pt-3 pb-2">
                <DrawerTitle className="font-ibm-plex text-[19px] font-bold text-ink">{t('sheetTitle')}</DrawerTitle>
                <DrawerDescription className="font-sans text-[12.5px] text-ink-soft">{t('sheetSub')}</DrawerDescription>
              </div>
              <div className="flex flex-col min-h-0 overflow-y-auto [&_ul]:max-h-none">{pickerBody}</div>
              <div className="px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-rule">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className={raisedClass('primary', 'w-full justify-center py-3.5 font-sans text-[15px] font-semibold')}
                >
                  {t('done', { count: selected.length })}
                </button>
              </div>
            </DrawerContent>
          </Drawer>
        </>
      )}

      {!disabled && !isMobile && (
        <Popover
          open={open}
          onOpenChange={next => {
            setOpen(next)
            if (!next) setQuery('')
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                'inline-flex items-center gap-[5px] h-[30px] pl-2 pr-[10px] rounded-full border transition-colors',
                'font-sans text-[12px] font-semibold',
                selected.length === 0
                  ? 'border-ink text-ink bg-flame-tint hover:bg-paper'
                  : 'border-[#D8D3C9] text-ink-soft hover:border-ink hover:text-ink'
              )}
            >
              <Plus className="w-[12px] h-[12px]" aria-hidden />
              {selected.length === 0 ? t('choose') : t('add')}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={6}
            className="w-[300px] p-0 bg-paper text-ink rounded-[4px] border-[1.5px] border-ink shadow-[0_4px_0_0_theme(colors.lift)] overflow-hidden"
          >
            {pickerBody}
          </PopoverContent>
        </Popover>
      )}

      {selected.length === 0 ? (
        <span className="font-sans text-[12px] text-ink-muted">{t('chooseHint')}</span>
      ) : (
        remaining > 0 && (
          <span className="ml-auto font-sans text-[12px] text-ink-faint whitespace-nowrap">
            {t('moreAccounts', { count: remaining })}
          </span>
        )
      )}
    </div>
  )
}

function nameOf(account: SocialAccount): string {
  return account.accountName || account.accountHandle || account.platform
}
