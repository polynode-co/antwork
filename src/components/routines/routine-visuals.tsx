'use client'

import Image from 'next/image'
import { MessageSquare } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformLogo, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { platformName } from './routine-sentence'

/**
 * The logo pieces Autopilot draws a routine with (Pencil x5Gk7S, EdZL5): a
 * network's logo in a dot, the week with its run days lit, and an AI's logo.
 * Shared by the suggestion cards and the "Set it up in your AI" modal.
 */

export function PlatformDot({ platform }: { platform: string }) {
  const logo = getPlatformLogo(platform)
  return (
    <span className="flex items-center justify-center w-7 h-7 rounded-full bg-white border border-rule" title={platformName(platform)}>
      {logo ? (
        <Image
          src={logo}
          alt=""
          width={16}
          height={16}
          unoptimized
          className={cn('w-4 h-4 object-contain', platformLogoNeedsInvert(platform) && 'dark:invert')}
        />
      ) : (
        <MessageSquare className="w-3.5 h-3.5 text-[#8C857D]" />
      )}
    </span>
  )
}

/** The seven days, Monday first, with the run days lit. */
export function WeekStrip({ days }: { days: number[] }) {
  return (
    <span className="hidden sm:flex items-center gap-[3px] shrink-0" aria-hidden>
      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => {
        const on = days.includes(i + 1)
        return (
          <span
            key={i}
            className={cn(
              'flex items-center justify-center w-5 h-[22px] rounded-[4px] font-sans text-[10.5px] font-semibold',
              on ? 'bg-flame text-white' : 'bg-white/60 text-[#A8A29B]',
            )}
          >
            {d}
          </span>
        )
      })}
    </span>
  )
}

export function AiLogo({ ai, size = 14 }: { ai: { logo: string; invert?: boolean }; size?: number }) {
  return (
    <Image
      src={ai.logo}
      alt=""
      width={size}
      height={size}
      unoptimized
      style={{ width: size, height: size }}
      className={cn('object-contain shrink-0', ai.invert && 'brightness-0')}
    />
  )
}
