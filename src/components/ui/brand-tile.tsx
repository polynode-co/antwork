import React from 'react'
import Image from 'next/image'

/**
 * A real brand mark on a neutral tile, the way an app icon sits on a home
 * screen.
 *
 * The tile is white and the logo keeps its own colours. An earlier version
 * painted the tile in the brand's colour and knocked the mark out white with
 * `brightness-0 invert`, which renders every logo as a silhouette: Gemini
 * loses its gradient, Cursor becomes a white blob, and what is left is not the
 * logo any more, just its outline. If the mark is worth showing, show the mark.
 *
 * `invert` is the existing convention for artwork that is WHITE on
 * transparency (ChatGPT, Windsurf, the X mark). Those vanish on a white tile,
 * so `brightness-0` flattens them to ink — the same trade the footer's
 * `ink-strong` chips already make.
 */
export type BrandTileSize = 'card' | 'headline'

const SIZES: Record<BrandTileSize, { box: string; logo: number; radius: string }> = {
  card: { box: 'w-9 h-9', logo: 24, radius: 'rounded-[9px]' },
  /**
   * In the headline cluster, where tiles overlap and each needs a ground of
   * its own to sit on. The ring is the page cream rather than white, so it
   * separates the tiles instead of haloing them.
   */
  headline: {
    box: 'w-[52px] h-[52px] md:w-[68px] md:h-[68px]',
    logo: 36,
    radius: 'rounded-[15px] md:rounded-[19px]',
  },
}

export function BrandTile({
  logo,
  name,
  invert = false,
  size = 'card',
  ring = false,
  className = '',
}: {
  logo: string
  /** Alt text. Empty when a sibling already names the thing. */
  name: string
  /** The artwork is white on transparency and would vanish on the tile. */
  invert?: boolean
  size?: BrandTileSize
  /** Draw the page-ground ring that separates overlapping tiles. */
  ring?: boolean
  className?: string
}) {
  const spec = SIZES[size]
  return (
    <span
      className={`${spec.box} ${spec.radius} shrink-0 flex items-center justify-center bg-white border border-[#E5E2DC] ${
        ring ? 'ring-4 ring-[#FAF8F4]' : ''
      } ${className}`}
    >
      <Image
        src={logo}
        alt={name}
        width={spec.logo}
        height={spec.logo}
        unoptimized
        style={{ width: spec.logo, height: 'auto' }}
        className={`object-contain ${invert ? 'brightness-0' : ''}`}
      />
    </span>
  )
}
