'use client'

import React from 'react'
import Image from 'next/image'
import { ChevronDown, Info } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { Switch } from '@/components/ui/switch'
import type { SocialAccount } from '@/types/database'
import { displayHandle } from '@/lib/platforms/display-handle'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import type { SlackChannelChoice } from '@/components/workspace/compose/slack-channel-field'
import type { GoogleBusinessCtaConfig } from '@/hooks/use-post-editor'
import { slackDefaultChannel } from '@/lib/platforms/slack/channels'
import { googleBusinessCallToAction } from '@/lib/platforms/google-business/call-to-action'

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

/**
 * Whether an account's options hold a setting the post cannot publish
 * without: the Options tab's dot and the section's "1 needed".
 */
export function optionNeedsAttention(
  account: SocialAccount,
  settings: {
    tiktokConfigs?: Record<string, TikTokPostConfig>
    pinterestBoardIds?: Record<string, string>
    slackChannels?: Record<string, SlackChannelChoice>
    googleBusinessCtas?: Record<string, GoogleBusinessCtaConfig>
  }
): boolean {
  const platform = account.platform.toLowerCase()
  if (platform === 'tiktok') {
    const config = settings.tiktokConfigs?.[account.id]
    return !config?.privacyLevel && config?.sendToApp !== true
  }
  if (platform === 'pinterest') return !settings.pinterestBoardIds?.[account.id]
  // No channel of its own and no default to fall back on: cannot publish.
  if (platform === 'slack') return !settings.slackChannels?.[account.id] && !slackDefaultChannel(account)
  // A button with no working link is refused at schedule time.
  if (platform === 'google_business') {
    return Boolean(googleBusinessCallToAction(settings.googleBusinessCtas?.[account.id]).problem)
  }
  return false
}

/**
 * One account's options in the rail (M6Xpj): the platform's mark, its name
 * and the handle, then the fields. A section that holds a required setting
 * still unset says so in its head; any section folds away.
 */
export function PlatformOptionSection({
  account,
  needed = false,
  children,
}: {
  account: SocialAccount
  needed?: boolean
  children: React.ReactNode
}) {
  const t = useTranslations('compose.sidebar')
  const [open, setOpen] = React.useState(true)
  const logo = getPlatformLogo(account.platform)
  const handle = displayHandle(account)
  const secondary = handle ? `@${handle.replace(/^@/, '')}` : account.accountName
  return (
    <section data-options-account={account.id} className="flex flex-col gap-3.5 pb-5 border-b border-rule">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-2 min-w-0 text-left"
      >
        {logo && <Image src={logo} alt="" width={14} height={14} className="w-3.5 h-3.5 object-contain shrink-0" />}
        <span className="font-sans text-[13.5px] font-semibold text-ink shrink-0">
          {getPlatformDisplayName(account.platform)}
        </span>
        {secondary && <span className="font-mono text-[11px] text-ink-muted truncate">{secondary}</span>}
        <span className="ml-auto flex items-center gap-2 shrink-0">
          {needed && (
            <span className="inline-flex items-center gap-1.5 font-sans text-[12px] text-flame">
              <span className="w-1.5 h-1.5 rounded-full bg-flame" aria-hidden />
              {t('optionNeeded')}
            </span>
          )}
          <ChevronDown className={cn('w-3.5 h-3.5 text-ink-muted transition-transform', !open && '-rotate-90')} aria-hidden />
        </span>
      </button>
      {open && children}
    </section>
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
      <span className="font-sans text-[13px] text-ink">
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
        <span className="font-sans text-[13px] text-ink">{label}</span>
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
        'flex items-start gap-2.5 px-3 py-2.5 border rounded-[6px] w-full',
        tone === 'warning' ? 'bg-[#FBEDED] border-danger/40' : 'bg-band border-rule'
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
  'w-full px-3 py-2.5 bg-white border border-rule-strong rounded-[6px] ' +
  'font-sans text-[13px] text-ink placeholder:text-ink-muted ' +
  'focus:outline-none focus:border-ink transition-colors'
