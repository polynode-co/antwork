'use client'

import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PLATFORM_BRAND, hasChipNote, hasRequirement, type SocialPlatform } from '@/components/socials/platform-brand'

/**
 * A platform to connect, as a chip.
 *
 * These were full-size raised cards — logo, name, chevron, hard shadow — the
 * same shape as the AI client cards in step one. Eight of them made the picker
 * the loudest thing on the page, competing with the accounts you have already
 * connected below it. They are now a flat row: the picker is a control, and the
 * connected list is the content.
 *
 * The price is deliberately not on the chip any more. It has two louder homes on
 * the same screen — the step head and the billing bar under the list — so a user
 * cannot reach OAuth without having seen it, which was the point of putting it
 * here in the first place.
 */

interface SocialIconButtonProps {
  platform: SocialPlatform
  onConnect: () => void
  disabled?: boolean
  /**
   * Nothing on this network is connected in the workspace yet: drawn with a
   * flame outline, the networks still open to the brand.
   */
  unconnected?: boolean
  /** Held while the platform is held (`isConnectComingSoon`):
   *  shown, but not clickable. */
  comingSoon?: boolean
}

/**
 * One network in the Connections "connect a network" strip: flat, the mark,
 * the name and a plus. The price of an account past the allowance is not on
 * the chip any more — it is said once, before the platform's sign-in, by the
 * dialog the strip opens (`NextAccountDialog`), so the page does not repeat
 * "$5" on eight buttons.
 */
export function SocialIconButton({
  platform,
  onConnect,
  disabled,
  unconnected = false,
  comingSoon = false,
}: SocialIconButtonProps) {
  const brand = PLATFORM_BRAND[platform]
  const t = useTranslations('socials.platforms')

  // Also rendered as a visible list under the picker, because this tooltip does
  // not open on touch. This copy is the desktop-hover convenience.
  const requirement = hasRequirement(platform) ? t(`${platform}.requirement`) : null
  // The one requirement short enough to sit on the chip itself. See
  // `PLATFORMS_WITH_CHIP_NOTE`.
  const chipNote = comingSoon ? t('comingSoon') : hasChipNote(platform) ? t(`${platform}.chipNote`) : null

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onConnect}
          disabled={disabled || comingSoon}
          aria-label={[brand.name, chipNote].filter(Boolean).join('. ')}
          className={cn(
            'group flex flex-col justify-center gap-0.5 px-2.5 py-[9px] w-full text-left',
            'bg-white border transition-colors',
            unconnected ? 'border-flame' : 'border-rule',
            'hover:border-ink disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:border-rule'
          )}
        >
          <span className="flex items-center gap-[7px] w-full min-w-0">
            <Image
              src={brand.logo}
              alt=""
              width={16}
              height={16}
              className="object-contain w-4 h-4 shrink-0"
              unoptimized
            />
            <span className="flex-1 min-w-0 font-sans text-[12.5px] font-semibold text-ink truncate">
              {brand.short ?? brand.name}
            </span>
            <Plus
              className={cn('w-3.5 h-3.5 shrink-0', unconnected ? 'text-flame' : 'text-[#8C857D] group-hover:text-ink')}
              strokeWidth={2}
              aria-hidden
            />
          </span>
          {chipNote && (
            <span className="font-sans text-[10px] leading-[1.2] text-[#8C857D] max-w-full">
              {chipNote}
            </span>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        className="bg-ink text-paper border-ink font-sans text-[11px] max-w-xs"
      >
        {comingSoon ? (
          t('comingSoonDescription')
        ) : disabled ? (
          t('accountLimitReached')
        ) : (
          <>
            {t(`${platform}.description`)}
            {requirement && (
              <span className="block mt-1 text-[#D8D3C9]">{requirement}</span>
            )}
          </>
        )}
      </TooltipContent>
    </Tooltip>
  )
}
