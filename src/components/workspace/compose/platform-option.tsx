'use client'

import React from 'react'
import Image from 'next/image'
import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { Switch } from '@/components/ui/switch'
import type { SocialAccount } from '@/types/database'
import { displayHandle } from '@/lib/platforms/display-handle'

/**
 * The parts a platform's option panel is made of.
 *
 * Every one of these settings used to be a label with an `Info` icon beside
 * it, and the sentence explaining the setting lived inside the tooltip. So the
 * one thing a person needs in order to answer "should this be on?" — for
 * TikTok, three compliance declarations with legal weight — was reachable only
 * by hovering, and not reachable at all on a touch screen. The copy was
 * already written; it just was not on screen. These rows put it there.
 */

/** "TIKTOK ONLY" — whose rules the panel below is showing. */
export function PlatformOptionChip({ platform }: { platform: string }) {
  const logo = getPlatformLogo(platform)
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-1 bg-paper border border-[#D8D3C9] rounded-[3px]">
      {logo && (
        <Image src={logo} alt="" width={11} height={11} className="w-[11px] h-[11px] object-contain" />
      )}
      <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.09em] text-ink-muted whitespace-nowrap">
        {getPlatformDisplayName(platform)}
      </span>
    </span>
  )
}

/**
 * Which account these settings apply to.
 *
 * It was a 20px logo and a name in `text-sm`. With two TikTok accounts
 * connected, the panels below were told apart by a display name that is often
 * the same on both, so the immutable id is here too.
 */
export function PlatformOptionAccount({ account }: { account: SocialAccount }) {
  const logo = getPlatformLogo(account.platform)
  const shownHandle = displayHandle(account)
  const name = shownHandle
    ? `@${shownHandle.replace(/^@/, '')}`
    : account.accountName || getPlatformDisplayName(account.platform)
  const secondary = account.accountName && account.accountName !== name ? account.accountName : null

  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5 bg-paper border border-[#D8D3C9] rounded-[4px]">
      <span className="w-7 h-7 shrink-0 flex items-center justify-center bg-band border border-[#D8D3C9] rounded-[4px]">
        {logo && (
          <Image src={logo} alt="" width={14} height={14} className="w-3.5 h-3.5 object-contain" />
        )}
      </span>
      <span className="flex-1 min-w-0 flex flex-col gap-px">
        <span className="font-sans text-[13px] font-semibold text-ink truncate">{name}</span>
        {secondary && (
          <span className="font-mono text-[9px] text-ink-muted truncate">{secondary}</span>
        )}
      </span>
    </div>
  )
}

/**
 * What every platform panel opens with: whose rules, which account, then a rule.
 *
 * Each block used to hand-roll a 20px logo beside a `text-sm` name, so the
 * five panels differed in the one place they should have been identical, and
 * none of them said which platform's rules you were reading — you inferred it
 * from a logo the size of the text next to it.
 */
export function PlatformOptionHeader({
  account,
  sectionLabel,
}: {
  account: SocialAccount
  sectionLabel: React.ReactNode
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <PlatformOptionLabel>{sectionLabel}</PlatformOptionLabel>
        <PlatformOptionChip platform={account.platform} />
      </div>
      <PlatformOptionAccount account={account} />
      <div className="h-px w-full bg-rule" />
    </>
  )
}

/** A mono section label, with optional sub copy under it. */
export function PlatformOptionLabel({
  children,
  description,
}: {
  children: React.ReactNode
  description?: React.ReactNode
}) {
  return (
    <span className="flex flex-col gap-1">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
        {children}
      </span>
      {description && (
        <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">{description}</span>
      )}
    </span>
  )
}

/** A labelled control with its explanation underneath. */
export function PlatformOptionField({
  label,
  hint,
  action,
  children,
}: {
  label: React.ReactNode
  hint?: React.ReactNode
  /** Sits opposite the label — a refresh button, a character count. */
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-[7px] w-full">
      <span className="flex items-center justify-between gap-3">
        <PlatformOptionLabel>{label}</PlatformOptionLabel>
        {action}
      </span>
      {children}
      {hint && (
        <p className="font-sans text-[11.5px] leading-[17px] text-ink-muted">{hint}</p>
      )}
    </div>
  )
}

/** One setting: what it is, what it means, and the switch. */
export function PlatformOptionToggle({
  label,
  hint,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: React.ReactNode
  hint?: React.ReactNode
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-3.5 w-full">
      <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
        <span className="font-sans text-[13px] font-semibold text-ink">{label}</span>
        {hint && (
          <span className="font-sans text-[11.5px] leading-[17px] text-ink-muted">{hint}</span>
        )}
      </span>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        className={cn('mt-px', disabled && 'opacity-50 cursor-not-allowed')}
      />
    </div>
  )
}

/**
 * A note that is part of the terms, not decoration.
 *
 * TikTok requires the Branded Content and Music Usage copy to be *shown* when
 * a disclosure is on, so it gets a surface of its own rather than a grey line
 * that reads as a caption.
 */
export function PlatformOptionNote({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warning'
  children: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 px-3 py-3 border rounded-[4px] w-full',
        tone === 'warning' ? 'bg-[#FBEDED] border-danger' : 'bg-flame-tint border-[#D8D3C9]'
      )}
    >
      <Info
        className={cn('w-3.5 h-3.5 shrink-0 mt-px', tone === 'warning' ? 'text-danger' : 'text-flame')}
      />
      <p
        className={cn(
          'flex-1 font-sans text-[11.5px] leading-[17px]',
          tone === 'warning' ? 'text-danger' : 'text-ink-soft'
        )}
      >
        {children}
      </p>
    </div>
  )
}

/**
 * The field shape, for the one control in this panel whose primitive is still
 * shadcn's default.
 *
 * This used to dress all five: four `SelectTrigger`s and the Pinterest pin
 * title. `ui/select.tsx` now ships this treatment itself, so the selects drop
 * it — but `ui/input.tsx` has not been done yet (`h-9`, `rounded-md`,
 * `bg-gray-100`, a navy focus ring), and without this the title field is the
 * one box in the panel that looks like a different product. Named for what it
 * is now, so it reads as debt against `input.tsx` rather than as a decision.
 */
export const platformOptionInputClass =
  'w-full px-3 py-2.5 bg-paper border-[1.5px] border-rule-strong rounded-[4px] ' +
  'font-sans text-[13px] text-ink placeholder:text-ink-muted ' +
  'focus:outline-none focus:border-ink transition-colors'
