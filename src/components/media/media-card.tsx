'use client'

import React from 'react'
import Image from 'next/image'
import { Check, FileText, Pencil, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  formatBytes,
  formatDuration,
  mediaDisplayUrl,
  mediaFormatLabel,
  resolveMediaKind,
  seekToPosterFrame,
  type MediaFileLike,
  type MediaKind,
} from '@/lib/media/media-display'
import { isUnscaledThumbnail, THUMBNAIL_WIDTHS, thumbnailUrl, thumbnailWidthOf } from '@/lib/media/thumbnail'

/** What a thumbnail learns about its file once it loads. Never stored. */
export interface MediaMeasure {
  width: number
  height: number
  /** Seconds, videos only. */
  duration?: number
}

/**
 * The thumbnail. Images and video render themselves; a PDF or anything else
 * gets a tile with its mark.
 *
 * An image in our storage is drawn from a small WebP the media proxy makes
 * (`?w=`, `src/lib/media/thumbnail.ts`), never the original: a grid of 40 phone
 * screenshots used to download 111 MB (#3403). The loader picks the proxy's
 * width for each srcset entry, so the Next image optimiser is never involved.
 * Anything else (an external URL) is drawn as it is.
 */
export function MediaThumbnail({
  file,
  kind,
  sizes,
  showLabel = true,
  onMeasure,
}: {
  file: MediaFileLike
  kind: MediaKind
  sizes: string
  /** The "PDF" caption under the tile's mark. Off where the tile is 22px. */
  showLabel?: boolean
  onMeasure?: (size: MediaMeasure) => void
}) {
  const src = mediaDisplayUrl(file.url)
  const hide = (event: { currentTarget: HTMLElement }) => {
    event.currentTarget.style.display = 'none'
  }

  if (kind === 'image') {
    return <ImageThumbnail src={src} alt={file.name} sizes={sizes} onMeasure={onMeasure} onError={hide} />
  }

  if (kind === 'video') {
    return <VideoThumbnail src={src} onMeasure={onMeasure} onError={hide} />
  }

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-band">
      <FileText aria-hidden className={cn('text-ink-warm', showLabel ? 'h-6 w-6' : 'h-3 w-3')} strokeWidth={1.5} />
      {showLabel && (
        <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-warm">
          {mediaFormatLabel(file, kind)}
        </span>
      )}
    </div>
  )
}

/**
 * An image tile that asks for nothing until it is about to be seen (#3419).
 *
 * `loading="lazy"` alone let a phone ask for all 40 cards of a page at once
 * (Chrome starts lazy images up to 2500 px early), and a first open queued 40
 * resizes in the proxy, the last one 9 s late. The `<img>` mounts when the card
 * is a row or so from the viewport, so the cards on screen are made first.
 */
function ImageThumbnail({
  src,
  alt,
  sizes,
  onMeasure,
  onError,
}: {
  src: string
  alt: string
  sizes: string
  onMeasure?: (size: MediaMeasure) => void
  onError: (event: { currentTarget: HTMLElement }) => void
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const near = useNearViewport(ref, '200px 0px')
  return (
    <div ref={ref} className="absolute inset-0">
      {near && <StoredImage src={src} alt={alt} sizes={sizes} onMeasure={onMeasure} onError={onError} />}
    </div>
  )
}

/** The `<img>` of an image tile; exported for tests. */
export function StoredImage({
  src,
  alt,
  sizes,
  onMeasure,
  onError,
}: {
  src: string
  alt: string
  sizes: string
  onMeasure?: (size: MediaMeasure) => void
  onError: (event: { currentTarget: HTMLElement }) => void
}) {
  const thumbnailed = thumbnailUrl(src, THUMBNAIL_WIDTHS[0]) !== null
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      className="object-cover"
      {...(thumbnailed
        ? { loader: ({ width }: { width: number }) => thumbnailUrl(src, width) ?? src }
        : { unoptimized: true })}
      onLoad={(event) => {
        const img = event.currentTarget
        if (!img.naturalWidth || !img.naturalHeight) return
        // A downscaled thumbnail's size is not the file's, so only an image
        // served at its own size is measured.
        const w = thumbnailWidthOf(img.currentSrc || img.src)
        if (w === null || isUnscaledThumbnail(img.naturalWidth, img.naturalHeight, w)) {
          onMeasure?.({ width: img.naturalWidth, height: img.naturalHeight })
        }
      }}
      onError={onError}
    />
  )
}

/**
 * True once `ref`'s element has come within `margin` of the viewport, and from
 * then on.
 */
function useNearViewport(ref: React.RefObject<Element | null>, margin: string): boolean {
  const [near, setNear] = React.useState(false)
  React.useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin: margin },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, margin, near])
  return near
}

/**
 * A video tile that fetches nothing until it is about to be seen.
 *
 * Every card used to mount `<video src preload="metadata">` at once, and the
 * library renders a page of 48: on a phone that pulled about 1 GB through the
 * media proxy in three minutes just to draw thumbnails (#3383). The element is
 * mounted without a `src` (which loads nothing) and gets one when the card is
 * a row or so from the viewport. Once loaded it stays, so scrolling back does
 * not fetch it again.
 */
function VideoThumbnail({
  src,
  onMeasure,
  onError,
}: {
  src: string
  onMeasure?: (size: MediaMeasure) => void
  onError: (event: { currentTarget: HTMLElement }) => void
}) {
  const ref = React.useRef<HTMLVideoElement>(null)
  const near = useNearViewport(ref, '200px 0px')
  return (
    <video
      ref={ref}
      src={near ? src : undefined}
      className="absolute inset-0 h-full w-full object-cover"
      preload="metadata"
      muted
      playsInline
      onLoadedMetadata={(event) => {
        const video = event.currentTarget
        if (video.videoWidth && video.videoHeight) {
          onMeasure?.({
            width: video.videoWidth,
            height: video.videoHeight,
            duration: Number.isFinite(video.duration) ? video.duration : undefined,
          })
        }
        // Same reason as the composer: frame zero of anything with a fade-in
        // is a blank rectangle.
        seekToPosterFrame(event)
      }}
      onError={onError}
    />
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
      className={cn(
        'flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border transition-colors',
        selected ? 'border-flame bg-flame' : 'border-rule-strong bg-white hover:border-ink',
        className
      )}
      onClick={(event) => event.stopPropagation()}
    >
      <input type="checkbox" checked={selected} onChange={onToggle} aria-label={label} className="sr-only" />
      {selected && <Check className="h-2.5 w-2.5 text-ink" strokeWidth={3} />}
    </label>
  )
}

/** "1080×1350 · 2.4 MB", whichever halves we know. Dimensions only from sm up. */
function MetaLine({ file, measured }: { file: MediaFileLike; measured?: MediaMeasure }) {
  const size = formatBytes(file.size)
  const dims = measured ? `${measured.width}×${measured.height}` : null
  return (
    <span className="min-w-0 truncate font-mono text-[10.5px] text-ink-muted tabular-nums">
      {dims && (
        <span className="hidden sm:inline">
          {dims}
          {size && ' · '}
        </span>
      )}
      {size}
    </span>
  )
}

/**
 * One file in the grid (Media v3, rtEnU): a flat card with the file's name, its
 * mono dimensions and size, and how many posts use it. A video carries a play
 * mark and its format and length; a PDF a quiet tile. On a phone (dSo8y) the
 * card drops its frame and name: thumbnail, size and usage only.
 */
export function MediaCard({
  file,
  selected,
  selecting = false,
  measured,
  usageLabel,
  onOpen,
  onToggleSelect,
  onMeasure,
  onPlay,
  playLabel,
  title,
  onEditDetails,
  editDetailsLabel,
}: {
  file: MediaFileLike
  selected: boolean
  /** Something is selected, so every tick shows rather than only on hover. */
  selecting?: boolean
  measured?: MediaMeasure
  /** "3 posts" or "Unused". */
  usageLabel: string
  onOpen: () => void
  onToggleSelect: () => void
  onMeasure?: (size: MediaMeasure) => void
  /**
   * Makes a video's play mark a button of its own. Where pressing the card
   * selects it (the composer's picker), a mark that looks like play has to
   * play, not select.
   */
  onPlay?: () => void
  /** The play button's accessible name; needed with `onPlay`. */
  playLabel?: string
  /** A video's own title, shown in place of its file name. */
  title?: string
  /** Opens the video's title, description and time. */
  onEditDetails?: () => void
  editDetailsLabel?: string
}) {
  const kind = resolveMediaKind(file)
  const used = file.usedInPosts > 0
  const duration = kind === 'video' ? formatDuration(file.durationSeconds ?? measured?.duration) : null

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
      className="group flex min-w-0 cursor-pointer flex-col gap-1.5 sm:gap-0 focus:outline-none"
    >
      <div
        className={cn(
          'flex flex-col overflow-hidden rounded-[6px] transition-colors sm:border sm:bg-white',
          selected
            ? 'ring-2 ring-flame sm:ring-0 sm:border-flame sm:shadow-[0_0_0_1px_theme(colors.flame.DEFAULT)]'
            : 'sm:border-rule group-hover:sm:border-rule-strong group-focus-visible:ring-2 group-focus-visible:ring-flame/40'
        )}
      >
        <div className="relative aspect-square w-full overflow-hidden rounded-[6px] bg-band sm:aspect-[6/5] sm:rounded-none">
          <MediaThumbnail
            file={file}
            kind={kind}
            sizes="(max-width: 640px) 33vw, (max-width: 1280px) 25vw, 200px"
            onMeasure={onMeasure}
          />
          {kind === 'video' && (
            <>
              {onPlay ? (
                <button
                  type="button"
                  aria-label={playLabel}
                  title={playLabel}
                  onClick={(event) => {
                    event.stopPropagation()
                    onPlay()
                  }}
                  // The card selects on Enter/Space and cancels the key, which
                  // would stop this button's own click.
                  onKeyDown={(event) => event.stopPropagation()}
                  className={cn(
                    'absolute left-1/2 top-1/2 z-[1] flex h-[32px] w-[32px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-ink/70 transition-colors hover:bg-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-flame',
                    // A thumb-sized target around the visible mark.
                    "before:absolute before:-inset-2 before:content-['']"
                  )}
                >
                  <Play aria-hidden className="ml-[1px] h-3 w-3 fill-white text-white" />
                </button>
              ) : (
                <span
                  aria-hidden
                  className="absolute left-1/2 top-1/2 flex h-[26px] w-[26px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-ink/70"
                >
                  <Play className="ml-[1px] h-2.5 w-2.5 fill-white text-white" />
                </span>
              )}
              <span className="absolute bottom-1.5 right-1.5 rounded-[3px] bg-ink/85 px-1.5 py-[2px] font-mono text-[9.5px] text-white tabular-nums">
                <span className="hidden sm:inline">
                  {mediaFormatLabel(file, kind)}
                  {duration && ` ${duration}`}
                </span>
                <span className="sm:hidden">{duration ?? mediaFormatLabel(file, kind)}</span>
              </span>
            </>
          )}
          {onEditDetails && (
            <button
              type="button"
              aria-label={editDetailsLabel}
              title={editDetailsLabel}
              onClick={(event) => {
                event.stopPropagation()
                onEditDetails()
              }}
              onKeyDown={(event) => event.stopPropagation()}
              className="absolute right-1.5 top-1.5 z-[2] flex h-6 w-6 items-center justify-center rounded-[4px] bg-ink/70 text-white transition-colors hover:bg-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-flame"
            >
              <Pencil aria-hidden className="h-3 w-3" />
            </button>
          )}
          <SelectBox
            selected={selected}
            label={file.name}
            onToggle={onToggleSelect}
            className={cn(
              'absolute left-2 top-2 z-[2]',
              !selected && !selecting && 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            )}
          />
        </div>

        <div className="hidden min-w-0 flex-col gap-1 border-t border-rule px-2.5 pb-2 pt-2 sm:flex">
          <span className="truncate font-sans text-[13px] text-ink" title={file.name}>
            {title || file.name}
          </span>
          <span className="flex items-center justify-between gap-2">
            <MetaLine file={file} measured={measured} />
            <span className={cn('shrink-0 font-mono text-[10.5px] tabular-nums', used ? 'text-ok' : 'text-ink-muted')}>
              {usageLabel}
            </span>
          </span>
        </div>
      </div>

      {/* Phone: size and usage under a frameless thumbnail. */}
      <span className="flex items-center justify-between gap-1 sm:hidden">
        <MetaLine file={file} measured={measured} />
        <span className={cn('shrink-0 font-mono text-[10px] tabular-nums', used ? 'text-ok' : 'text-ink-muted')}>
          {usageLabel}
        </span>
      </span>
    </div>
  )
}
