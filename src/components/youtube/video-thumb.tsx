'use client'

import React from 'react'
import { MediaThumbnail } from '@/components/media/media-card'
import { formatDuration } from '@/lib/media/media-display'
import { cn } from '@/lib/utils'

export function DurationMark({ seconds, className }: { seconds: number | null; className?: string }) {
  const text = formatDuration(seconds ?? undefined)
  if (!text) return null
  return (
    <span className={cn('absolute rounded-[3px] bg-ink/80 px-1 py-px font-mono text-[10.5px] text-white tabular-nums', className)}>{text}</span>
  )
}

const EPOCH = new Date(0)

/** The 92 by 56 still of a row, with the video's length. */
export function VideoThumb({ url, name, seconds }: { url: string; name: string; seconds: number | null }) {
  return (
    <span className="relative block h-14 w-[92px] shrink-0 overflow-hidden rounded-[4px] bg-band">
      <MediaThumbnail file={{ id: url, name, url, type: 'video', size: 0, uploadedAt: EPOCH, usedInPosts: 0 }} kind="video" sizes="92px" />
      <DurationMark seconds={seconds} className="bottom-1 right-1" />
    </span>
  )
}
