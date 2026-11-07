'use client'

import * as React from 'react'
import { mediaDisplayUrl, seekToPosterFrame } from '@/lib/media/media-display'
import type { PerformanceRow } from '@/lib/metrics/performance'
import { cn } from '@/lib/utils'

/** A post's first image or video frame, or a plain tile when it has none. */
export function PostThumb({ row, size = 40, className }: { row: PerformanceRow; size?: number; className?: string }) {
  const [failed, setFailed] = React.useState(false)
  const fail = () => setFailed(true)
  return (
    <span
      className={cn('relative block shrink-0 overflow-hidden rounded-md bg-[#F3EEE6]', className)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {!failed && row.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mediaDisplayUrl(row.imageUrl)} alt="" loading="lazy" onError={fail} className="absolute inset-0 h-full w-full object-cover" />
      )}
      {!failed && !row.imageUrl && row.videoUrl && (
        <video
          src={mediaDisplayUrl(row.videoUrl)}
          preload="metadata"
          muted
          playsInline
          onLoadedMetadata={seekToPosterFrame}
          onError={fail}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
    </span>
  )
}

/** The post's first line, for a list. */
export function postTitle(row: PerformanceRow, untitled: string): string {
  const line = row.text.split('\n').find((l) => l.trim())?.trim()
  return line || untitled
}
