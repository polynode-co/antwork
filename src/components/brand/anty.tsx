import Image from 'next/image'
import { cn } from '@/lib/utils'

/**
 * Anty, Antwork's mascot. Three poses, drawn in `antwork.pen` ("Antwork
 * Mascot — Anty", components `Mascot/Anty *`) in the same faceted orange as
 * the logo's shard ant. The SVGs in `public/brand/anty/` are exported from
 * there; redraw in Pencil and re-export rather than editing the paths.
 *
 * Moments, not chrome: empty states, a success worth marking, a greeting.
 * Never in buttons, the sidebar or routine toasts, and never below 32px tall,
 * where the facets turn to noise.
 */
const POSES = {
  /** Default: greetings, onboarding, an empty Home. */
  hello: { w: 128.54, h: 246.94 },
  /** Working: empty lists, loading, publishing. */
  carrying: { w: 183.68, h: 220.45 },
  /** Success: setup done, nothing needs you, a first post out. */
  cheer: { w: 161.52, h: 249.4 },
} as const

export type AntyPose = keyof typeof POSES

export function Anty({
  pose,
  height,
  className,
  decorative = true,
}: {
  pose: AntyPose
  /** Rendered height in px; width follows the pose's own proportions. */
  height: number
  className?: string
  /** Most placements sit beside copy that already says it all. */
  decorative?: boolean
}) {
  const { w, h } = POSES[pose]
  return (
    <Image
      src={`/brand/anty/${pose}.svg`}
      alt={decorative ? '' : 'Anty, the Antwork mascot'}
      aria-hidden={decorative || undefined}
      width={Math.round((height * w) / h)}
      height={height}
      className={cn('shrink-0 select-none', className)}
      draggable={false}
    />
  )
}
