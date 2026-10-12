'use client'

import React from 'react'
import Image from 'next/image'
import { Check, File as FileIcon, Link2, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  formatBytes,
  mediaDisplayUrl,
  resolveMediaKind,
  seekToPosterFrame,
  type MediaFileLike,
} from '@/lib/media/media-display'

export type MediaDensity = 'comfortable' | 'compact' | 'list'

interface MediaCardProps {
  file: MediaFileLike
  selected: boolean
  density: MediaDensity
  dimensions?: { width: number; height: number }
  unusedLabel: string
  usedLabel: string
  onOpen: () => void
  onToggleSelect: () => void
  onMeasure?: (size: { width: number; height: number }) => void
  /** Present for images with a library doc: opens the alt-text editor. */
  onEditAltText?: () => void
  altText?: string
  altTextLabels?: { badge: string; add: string; edit: string }
}

/**
 * The thumbnail. Images and video render themselves; anything else gets a mark.
 *
 * `unoptimized` because these are user uploads behind a proxy that already
 * serves them at the stored size — running them through the Next image
 * optimiser bills a transform for no gain.
 */
function Thumbnail({
  file,
  kind,
  onMeasure,
}: {
  file: MediaFileLike
  kind: ReturnType<typeof resolveMediaKind>
  onMeasure?: (size: { width: number; height: number }) => void
}) {
  const src = mediaDisplayUrl(file.url)
  const hide = (event: { currentTarget: HTMLElement }) => {
    event.currentTarget.style.display = 'none'
  }

  if (kind === 'image') {
    return (
      <Image
        src={src}
        alt={file.name}
        fill
        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 220px"
        className="object-cover"
        unoptimized
        onLoad={(event) => {
          const img = event.currentTarget
          if (img.naturalWidth && img.naturalHeight) {
            onMeasure?.({ width: img.naturalWidth, height: img.naturalHeight })
          }
        }}
        onError={hide}
      />
    )
  }

  if (kind === 'video') {
    return (
      <video
        src={src}
        className="w-full h-full object-cover"
        preload="metadata"
        muted
        playsInline
        loop
        onLoadedMetadata={(event) => {
          const video = event.currentTarget
          if (video.videoWidth && video.videoHeight) {
            onMeasure?.({ width: video.videoWidth, height: video.videoHeight })
          }
          // Same reason as the composer: frame zero of anything with a fade-in
          // is a blank rectangle.
          seekToPosterFrame(event)
        }}
        onError={hide}
      />
    )
  }

  return (
    <div className="flex h-full w-full items-center justify-center">
      <FileIcon className="h-7 w-7 text-[#8C857D]" />
    </div>
  )
}

/** Selection tick. A real checkbox so it is reachable and announced. */
function SelectBox({
  selected,
  label,
  onToggle,
  className,
}: {
  selected: boolean
  label: string
  onToggle: () => void
  className?: string
}) {
  return (
    <label
      className={cn('flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border-[1.5px] transition-colors',
        selected ? 'border-flame bg-flame' : 'border-[#D8D3C9] bg-white hover:border-ink',
        className
      )}
      onClick={(event) => event.stopPropagation()}
    >
      <input
        type="checkbox"
        checked={selected}
        onChange={onToggle}
        aria-label={label}
        className="sr-only"
      />
      {selected && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
    </label>
  )
}

/**
 * ALT: flame-filled when the image is described, outlined when it is not, so
 * an undescribed image reads as a gap at a glance.
 */
function AltBadge({
  altText,
  labels,
  onClick,
  className,
}: {
  altText?: string
  labels: { badge: string; add: string; edit: string }
  onClick: () => void
  className?: string
}) {
  const label = altText ? labels.edit : labels.add
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      onKeyDown={(event) => event.stopPropagation()}
      aria-label={label}
      title={altText || label}
      className={cn(
        'rounded-[3px] border px-[6px] py-[2px] font-mono text-[8px] font-semibold tracking-[0.06em] transition-colors',
        altText ? 'border-ink bg-ink text-white' : 'border-[#D8D3C9] bg-white text-ink-muted hover:border-ink hover:text-ink',
        className
      )}
    >
      {labels.badge}
    </button>
  )
}

function KindBadge({ kind }: { kind: ReturnType<typeof resolveMediaKind> }) {
  if (kind !== 'video' && kind !== 'document') return null
  return (
    <span className="absolute bottom-2 left-2 z-[3] flex items-center gap-[5px] rounded-[3px] bg-ink px-[7px] py-[3px] font-mono text-[8px] font-semibold text-white">
      {kind === 'video' ? <Play className="h-2 w-2" /> : <FileIcon className="h-2 w-2" />}
      {kind === 'video' ? 'MP4' : 'PDF'}
    </span>
  )
}

/** Dimensions when we know them, file size when we don't, nothing when neither. */
function metaFor(
  file: MediaFileLike,
  dimensions?: { width: number; height: number }
): string | null {
  if (dimensions) return `${dimensions.width}×${dimensions.height}`
  return formatBytes(file.size)
}

export function MediaCard({
  file,
  selected,
  density,
  dimensions,
  unusedLabel,
  usedLabel,
  onOpen,
  onToggleSelect,
  onMeasure,
  onEditAltText,
  altText,
  altTextLabels,
}: MediaCardProps) {
  const kind = resolveMediaKind(file)
  const meta = metaFor(file, dimensions)
  const used = file.usedInPosts > 0
  const altBadge =
    kind === 'image' && onEditAltText && altTextLabels
      ? { altText, labels: altTextLabels, onClick: onEditAltText }
      : null

  const usage = used ? (
    <span className="flex items-center gap-[5px] font-mono text-[9px] font-semibold text-ink-soft">
      <Link2 aria-hidden className="h-[9px] w-[9px] text-[#8C857D]" />
      <span className="tabular-nums">{file.usedInPosts}</span>
      <span className="sr-only">{usedLabel}</span>
    </span>
  ) : (
    <span className="font-mono text-[8px] font-semibold tracking-[0.075em] text-flame">
      {unusedLabel}
    </span>
  )

  if (density === 'list') {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onOpen()
          }
        }}
        className={cn(
          'flex w-full cursor-pointer items-center gap-3 rounded-[4px] border-[1.5px] bg-paper px-3 py-2.5 transition-colors',
          selected ? 'border-flame' : 'border-[#D8D3C9] hover:border-ink'
        )}
      >
        <SelectBox selected={selected} label={file.name} onToggle={onToggleSelect} />
        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-[3px] border border-rule bg-band">
          <Thumbnail file={file} kind={kind} onMeasure={onMeasure} />
        </div>
        <span className="min-w-0 flex-1 truncate font-sans text-[13px] text-ink">{file.name}</span>
        {meta && (
          <span className="hidden shrink-0 font-mono text-[9px] text-ink-muted sm:inline tabular-nums">
            {meta}
          </span>
        )}
        {altBadge && <AltBadge {...altBadge} className="shrink-0" />}
        <span className="shrink-0">{usage}</span>
      </div>
    )
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
      className={cn(
        'flex cursor-pointer flex-col overflow-hidden rounded-[4px] bg-paper transition-colors',
        selected
          ? 'border-2 border-flame shadow-[0_2px_0_0_theme(colors.lift)]'
          : 'border-[1.5px] border-[#D8D3C9] hover:border-ink'
      )}
    >
      <div
        className={cn(
          'relative w-full shrink-0 overflow-hidden border-b border-rule bg-band',
          density === 'compact' ? 'h-[104px]' : 'h-[138px]'
        )}
      >
        <Thumbnail file={file} kind={kind} onMeasure={onMeasure} />
        <SelectBox
          selected={selected}
          label={file.name}
          onToggle={onToggleSelect}
          className="absolute left-2 top-2 z-[2]"
        />
        <KindBadge kind={kind} />
        {altBadge && <AltBadge {...altBadge} className="absolute bottom-2 right-2 z-[3]" />}
      </div>
      <div className="flex w-full shrink-0 items-center justify-between gap-2 px-2.5 py-2">
        <span className="truncate font-mono text-[9px] text-ink-muted tabular-nums">
          {meta ?? file.name}
        </span>
        {usage}
      </div>
    </div>
  )
}
