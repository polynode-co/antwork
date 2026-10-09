import Image from 'next/image'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName, getPlatformLogo } from '../shared/table-utils'

/**
 * A platform's own logo in a round white chip.
 *
 * The square monochrome mark it replaces was legible only once you had read
 * the handle beside it. In colour, a column of these is scanned by network.
 */
export function PlatformAvatar({
  platform,
  size = 22,
  title,
  className,
}: {
  platform: string
  size?: number
  title?: string
  className?: string
}) {
  const logo = getPlatformLogo(platform)
  const name = getPlatformDisplayName(platform)
  const glyph = Math.round(size * 0.52)

  return (
    <span
      title={title ?? name}
      style={{ width: size, height: size }}
      className={cn(
        'shrink-0 inline-flex items-center justify-center rounded-full bg-white border border-[#D8D3C9] overflow-hidden',
        className
      )}
    >
      {logo ? (
        <Image src={logo} alt={name} width={glyph} height={glyph} className="object-contain" />
      ) : (
        <span className="font-mono text-[9px] text-ink-muted">{name.slice(0, 1)}</span>
      )}
    </span>
  )
}
