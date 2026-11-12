'use client'

import Image from 'next/image'
import { MessageSquare } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformLogo, platformLogoNeedsInvert } from '@/lib/platform-utils'
import type { PublicRoutineRun } from '@/lib/routines/routines'
import { platformName, runDots, type RunDot } from './routine-sentence'

/**
 * The small pieces the Autopilot pages draw a routine with (Pencil bDy07,
 * mWGhu, wP8rO): an AI's logo, a network's logo at icon size, the last runs
 * as dots and the routine's on/off switch.
 */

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

/** A network's logo at icon size, as the v3 rows show accounts: no circle around it. */
export function PlatformIcon({ platform, size = 16 }: { platform: string; size?: number }) {
  const logo = getPlatformLogo(platform)
  return logo ? (
    <Image
      src={logo}
      alt={platformName(platform)}
      title={platformName(platform)}
      width={size}
      height={size}
      unoptimized
      style={{ width: size, height: size }}
      className={cn('object-contain shrink-0', platformLogoNeedsInvert(platform) && 'dark:invert')}
    />
  ) : (
    <MessageSquare className="shrink-0 text-ink-muted" style={{ width: size, height: size }} aria-label={platformName(platform)} />
  )
}

export const DOT_CLASS: Record<RunDot, string> = {
  ran: 'bg-[#22A06B]',
  missed: 'bg-[#E5533D]',
  pending: 'bg-[#E8A23A]',
  none: 'bg-[#E5E2DC]',
}

/** The last runs as dots, oldest left (`runDots`). */
export function RunDotStrip({ runs, label, size = 8 }: { runs: Pick<PublicRoutineRun, 'outcome'>[]; label: string; size?: number }) {
  return (
    <span className="flex items-center gap-[5px]" role="img" aria-label={label}>
      {runDots(runs).map((d, i) => (
        <span key={i} className={cn('rounded-full shrink-0', DOT_CLASS[d])} style={{ width: size, height: size }} />
      ))}
    </span>
  )
}

/** The on/off switch of a routine: ink when on. */
export function RoutineSwitch(props: { on: boolean; disabled?: boolean; onToggle: () => void; label: string; className?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={(e) => {
        e.stopPropagation()
        props.onToggle()
      }}
      className={cn(
        'relative w-[30px] h-[18px] shrink-0 rounded-full border transition-colors disabled:opacity-60',
        props.on ? 'bg-ink border-ink' : 'bg-[#EDEAE4] border-rule',
        props.className,
      )}
    >
      <span
        className={cn(
          'absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white transition-all shadow-sm',
          props.on ? 'left-[14px]' : 'left-[2px]',
        )}
      />
    </button>
  )
}
