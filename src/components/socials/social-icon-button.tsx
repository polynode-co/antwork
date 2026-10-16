'use client'

import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
  /** What connecting one more costs, in dollars. Null inside the free allowance.
   *  Surfaced in the tooltip; see the note above. */
  nextAccountPrice?: number | null
  /** Held while the platform is held (`isConnectComingSoon`):
   *  the chip stays in the row so the platform reads as supported, but it
   *  cannot start a connect. */
  comingSoon?: boolean
}

export function SocialIconButton({
  platform,
  onConnect,
  disabled,
  nextAccountPrice,
  comingSoon = false,
}: SocialIconButtonProps) {
  const brand = PLATFORM_BRAND[platform]
  const t = useTranslations('socials.platforms')
  const tPrice = useTranslations('socials.connectPrice')

  const priced = typeof nextAccountPrice === 'number' && nextAccountPrice > 0
  // Also rendered as a visible list under the picker, because this tooltip does
  // not open on touch and the picker's worst case is a phone. This copy is the
  // desktop-hover convenience, not the delivery mechanism.
  const requirement = hasRequirement(platform) ? t(`${platform}.requirement`) : null
  // The one requirement short enough to sit on the chip itself. See
  // `PLATFORMS_WITH_CHIP_NOTE`.
  const chipNote = comingSoon ? t('comingSoon') : hasChipNote(platform) ? t(`${platform}.chipNote`) : null
  // The price of this account, on the chip. The tooltip that also states it
  // does not open on touch and is easy to miss on desktop: in prd a user at the
  // allowance went through Facebook's whole login before learning the third
  // account costs money, then cancelled at checkout and removed the Page.
  const priceNote = priced && !comingSoon && !disabled
    ? tPrice('perMonth', { price: nextAccountPrice })
    : null

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onConnect}
          disabled={disabled || comingSoon}
          aria-label={[brand.name, chipNote, priceNote].filter(Boolean).join('. ')}
          className={cn(
            'group flex flex-col items-center justify-center gap-0.5 px-2.5 py-[11px] w-full',
            'bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] transition-colors',
            'hover:border-ink disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:border-[#D8D3C9]'
          )}
        >
          <span className="flex items-center justify-center gap-2 max-w-full">
            <Image
              src={brand.logo}
              alt=""
              width={17}
              height={17}
              className="object-contain w-[17px] h-[17px] shrink-0"
              unoptimized
            />
            <span className="font-sans text-[13px] font-semibold text-ink truncate">
              {brand.name}
            </span>
          </span>
          {chipNote && (
            <span className="font-sans text-[10px] leading-[1.2] text-[#8C857D] text-center max-w-full">
              {chipNote}
            </span>
          )}
          {priceNote && (
            <span className="font-sans text-[10px] leading-[1.2] font-semibold text-ink-soft text-center max-w-full">
              {priceNote}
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
            {priced
              ? `${t(`${platform}.description`)} · ${tPrice('perMonth', { price: nextAccountPrice })}`
              : t(`${platform}.description`)}
            {requirement && (
              <span className="block mt-1 text-[#D8D3C9]">{requirement}</span>
            )}
          </>
        )}
      </TooltipContent>
    </Tooltip>
  )
}
