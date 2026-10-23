'use client'

import React from 'react'
import Image from 'next/image'
import { AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformLogo } from '@/lib/platform-utils'
import type { SocialAccount } from '@/types/database'
import { displayHandle } from '@/lib/platforms/display-handle'

/**
 * One account, as a choosable card.
 *
 * One card per connected account, in one list. There were two pickers — posts
 * and reels/shorts — answering the same question, which account does this go
 * to, in two visual languages; and the split itself turned out to be fiction,
 * since no platform lets you choose the format (see the note on
 * `postAccounts` in compose-actions). What the reels list did carry, and this
 * card carries instead, is the requirement: TikTok and YouTube need a video.
 *
 * Sizes are in explicit px, not Tailwind's rem scale: the app sets
 * html { font-size: 14px }, so every rem utility renders at 7/8 of its nominal
 * value — w-3.5 is 12.25px here, not 14. Matching a canvas that specifies px
 * means saying px.
 */
export function AccountChoiceCard({
  account,
  selected,
  disabled,
  invalid,
  invalidLabel,
  note,
  onSelect,
}: {
  account: SocialAccount
  selected: boolean
  disabled?: boolean
  /**
   * Chosen, but the content does not satisfy this account's rules — a reel
   * with no video, say. Only meaningful alongside `selected`: an account you
   * have not picked cannot be failing anything.
   */
  invalid?: boolean
  invalidLabel?: string
  /**
   * What this platform needs before it can publish — "Video only" for TikTok
   * and YouTube, "Needs media" for Instagram and Pinterest.
   *
   * Shown whether or not the account is selected, because the point is to be
   * readable BEFORE you pick it. The reels/shorts list used to imply this by
   * existing; on one list it has to be said.
   */
  note?: string
  onSelect: () => void
}) {
  const name = account.accountName || account.platform
  // LinkedIn personal profiles store the display name in accountHandle, so
  // rendering it raw printed the same line twice. Only show it when it says
  // something the name does not, and give it the @ it is missing — comparison
  // is on the bare handle so "@x" and "x" are the same thing.
  const bare = (displayHandle(account) || '').replace(/^@/, '')
  const handle = bare && bare.toLowerCase() !== name.toLowerCase() ? `@${bare}` : null
  const logo = getPlatformLogo(account.platform)
  const showsFault = Boolean(selected && invalid)

  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      title={showsFault ? invalidLabel : undefined}
      className={cn(
        'flex items-center gap-[11px] pl-[11px] pr-[15px] py-[10px] rounded-[4px] border-[1.5px] transition-colors text-left',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
        showsFault
          ? // Chosen and unusable. The old badge said this with a red dot on an
            // avatar; on a card the border is the louder, cheaper signal.
            'bg-[#FBEDED] border-danger shadow-[0_2px_0_0_theme(colors.lift)]'
          : selected
            ? 'bg-flame-tint border-ink shadow-[0_2px_0_0_theme(colors.lift)]'
            : 'bg-paper border-[#D8D3C9] hover:border-ink'
      )}
    >
      <span
        className={cn(
          'w-[13px] h-[13px] shrink-0 rounded-full border-[1.5px]',
          showsFault
            ? 'bg-danger border-danger'
            : selected
              ? 'bg-flame border-ink'
              : 'bg-paper border-[#D8D3C9]'
        )}
      />
      <span className="w-[28px] h-[28px] shrink-0 flex items-center justify-center rounded-[4px] bg-band border border-[#D8D3C9] overflow-hidden">
        {logo && (
          <Image src={logo} alt="" width={15} height={15} className="w-[15px] h-[15px] object-contain" />
        )}
      </span>
      <span className="flex flex-col gap-px min-w-0">
        <span className="font-sans text-[13px] font-semibold text-ink truncate max-w-[160px]">
          {name}
        </span>
        {handle && (
          <span className="font-mono text-[10px] text-ink-muted truncate max-w-[160px]">
            {handle}
          </span>
        )}
        {note && (
          <span
            className={cn(
              'font-sans text-[12.5px] font-semibold text-ink-soft truncate max-w-[160px]',
              showsFault ? 'text-danger' : 'text-ink-faint'
            )}
          >
            {note}
          </span>
        )}
      </span>
      {showsFault && (
        <AlertTriangle className="w-[14px] h-[14px] shrink-0 text-danger" aria-hidden />
      )}
    </button>
  )
}
