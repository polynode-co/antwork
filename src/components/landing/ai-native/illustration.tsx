import React from 'react'
import Image from 'next/image'
import { cn } from '@/lib/utils'

/**
 * A wide line-art scene between a section's heading and its content.
 *
 * The three scenes in `public/illustrations/` share one drawing: thin ink
 * outlines, flame as the only colour, a ground line with grass and bushes,
 * the same sun and clouds. They are hand-authored SVGs of about 6KB each,
 * drawn at 1600x820, so they scale to the column with no raster to ship.
 * `unoptimized` because the optimizer would rasterize a vector.
 *
 * The scene is not decorative — it is the paragraph above it drawn — so it
 * gets real alt text. `sizes` is the column width, which is the widest the
 * scene ever renders.
 */
export function LandingIllustration({
  src,
  alt,
  className,
}: {
  src: string
  alt: string
  className?: string
}) {
  return (
    <Image
      src={src}
      alt={alt}
      width={1600}
      height={820}
      unoptimized
      sizes="(min-width: 1280px) 1100px, 100vw"
      className={cn('w-full h-auto select-none', className)}
      draggable={false}
    />
  )
}
