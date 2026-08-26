'use client'

import Image from 'next/image'
import { ChevronRight } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { RaisedButton } from '@/components/ui/raised-button'

/**
 * A platform to connect, as a card.
 *
 * These used to be 64px brand-coloured tiles — `rounded-2xl`, `shadow-lg`,
 * `hover:scale-105`, a blue LinkedIn square next to a gradient Instagram one —
 * which made the second half of Connections look like a different product from
 * the first. They sit directly below the AI client cards and do the same job,
 * so they now have the same shape: logo, name, chevron, on the raised surface.
 *
 * This mirrors `landing/ai-native/posts-to-grid.tsx`, which draws the same
 * eight platforms on the marketing site. Same logos, same card.
 */

export type SocialPlatform =
  | 'linkedin'
  | 'x'
  | 'facebook'
  | 'threads'
  | 'youtube'
  | 'instagram'
  | 'tiktok'
  | 'pinterest'

interface SocialIconButtonProps {
  platform: SocialPlatform
  onConnect: () => void
  disabled?: boolean
  /**
   * What connecting one more costs, in dollars. Null when the next account is
   * covered by the included allowance.
   *
   * Shown on the button, before the OAuth flow starts. Learning the price
   * afterwards — on a Stripe card form, having already authorised on the
   * platform's side — reads as a bait and switch, whatever the number is.
   */
  nextAccountPrice?: number | null
}

const platformConfig: Record<SocialPlatform, { name: string; logo: string }> = {
  linkedin: { name: 'LinkedIn', logo: '/linkedin-logo.svg' },
  instagram: { name: 'Instagram', logo: '/instagram-logo.svg' },
  x: { name: 'X', logo: '/x-logo.svg' },
  facebook: { name: 'Facebook', logo: '/facebook-logo.svg' },
  tiktok: { name: 'TikTok', logo: '/tiktok-logo.svg' },
  threads: { name: 'Threads', logo: '/threads-logo.webp' },
  youtube: { name: 'YouTube', logo: '/youtube-logo.svg' },
  pinterest: { name: 'Pinterest', logo: '/pinterest-logo.svg' },
}

export function SocialIconButton({
  platform,
  onConnect,
  disabled,
  nextAccountPrice,
}: SocialIconButtonProps) {
  const config = platformConfig[platform]
  const t = useTranslations('socials.platforms')
  const tPrice = useTranslations('socials.connectPrice')

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <RaisedButton
          onClick={onConnect}
          disabled={disabled}
          aria-label={config.name}
          className="group gap-3 px-5 py-4 text-left w-full"
        >
          <span className="relative w-7 h-7 flex items-center justify-center shrink-0">
            <Image
              src={config.logo}
              alt=""
              width={28}
              height={28}
              className="object-contain w-full h-full"
              unoptimized
            />
          </span>
          <span className="flex-1 min-w-0 flex flex-col">
            <span className="font-sans text-[14px] font-semibold text-ink group-hover:text-flame transition-colors">
              {config.name}
            </span>
            {typeof nextAccountPrice === 'number' && nextAccountPrice > 0 && (
              <span className="font-sans text-[11.5px] text-ink-muted">
                {tPrice('perMonth', { price: nextAccountPrice })}
              </span>
            )}
          </span>
          <ChevronRight className="w-4 h-4 shrink-0 text-ink group-hover:text-flame group-hover:translate-x-0.5 transition-all" />
        </RaisedButton>
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        className="bg-ink text-paper border-ink font-sans text-[11px] max-w-xs"
      >
        {disabled ? t('accountLimitReached') : t(`${platform}.description`)}
      </TooltipContent>
    </Tooltip>
  )
}
