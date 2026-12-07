'use client'

import { isStorageDownloadUrl } from '@/lib/media/storage-origin'
import React, { useState, useCallback, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { ChevronLeft, ChevronRight, ExternalLink, Play, X } from 'lucide-react'
import { isImageUrl, isPdfUrl, isVideoUrl } from '@/components/posts/shared/table-utils'

interface MediaPreviewDialogProps {
  mediaUrls: string[]
  initialIndex?: number
  open: boolean
  onOpenChange: (open: boolean) => void
}

// Handle image URL - check if it needs proxy
const getImageUrl = (url: string): string => {
  const isFirebaseStorage = isStorageDownloadUrl(url)
  const isProxyUrl = url.includes('/api/image/proxy-external') || url.includes('/api/image/proxy')

  if (isProxyUrl) {
    return url.startsWith('http') ? url : `/${url}`
  }

  if (isFirebaseStorage) {
    return `/api/image/proxy?url=${encodeURIComponent(url)}`
  }

  return url
}

export function MediaPreviewDialog({
  mediaUrls,
  initialIndex = 0,
  open,
  onOpenChange
}: MediaPreviewDialogProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex)
  // Track which images have finished loading (by URL for cache persistence)
  const [loadedImages, setLoadedImages] = useState<Set<string>>(() => new Set())
  const [loadedThumbs, setLoadedThumbs] = useState<Set<string>>(() => new Set())
  // Track previous mediaUrls to detect changes
  const prevUrlsRef = useRef<string[]>(mediaUrls)
  // Has the dialog ever been opened (to start loading images on first open)
  const [hasOpened, setHasOpened] = useState(false)

  useEffect(() => {
    if (open) {
      setHasOpened(true)
      setCurrentIndex(Math.min(initialIndex, mediaUrls.length - 1))
    }
  }, [open, initialIndex, mediaUrls.length])

  // Only reset loaded state when the actual URLs change
  useEffect(() => {
    const prevUrls = prevUrlsRef.current
    const urlsChanged = mediaUrls.length !== prevUrls.length ||
      mediaUrls.some((url, i) => url !== prevUrls[i])
    if (urlsChanged) {
      setLoadedImages(new Set())
      setLoadedThumbs(new Set())
      setHasOpened(false)
      prevUrlsRef.current = mediaUrls
    }
  }, [mediaUrls])

  // Close on Escape key
  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onOpenChange(false)
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex(prev => (prev === 0 ? mediaUrls.length - 1 : prev - 1))
      } else if (e.key === 'ArrowRight') {
        setCurrentIndex(prev => (prev === mediaUrls.length - 1 ? 0 : prev + 1))
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, onOpenChange, mediaUrls.length])

  // Prevent body scroll when open
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [open])

  const handleImageLoad = useCallback((url: string) => {
    setLoadedImages(prev => {
      const next = new Set(prev)
      next.add(url)
      return next
    })
  }, [])

  const handleThumbLoad = useCallback((url: string) => {
    setLoadedThumbs(prev => {
      const next = new Set(prev)
      next.add(url)
      return next
    })
  }, [])

  if (mediaUrls.length === 0) {
    return null
  }

  const hasMultiple = mediaUrls.length > 1

  const handlePrevious = (e: React.MouseEvent) => {
    e.stopPropagation()
    setCurrentIndex(prev => (prev === 0 ? mediaUrls.length - 1 : prev - 1))
  }

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation()
    setCurrentIndex(prev => (prev === mediaUrls.length - 1 ? 0 : prev + 1))
  }

  // Don't render anything until the dialog has been opened at least once
  // This avoids loading all images on initial page load
  if (!hasOpened && !open) {
    return null
  }

  // Portal to body so we escape any ancestor stacking context (e.g. the
  // workspace layout's `fixed inset-0` wrapper) and render above the Radix
  // Post Details dialog regardless of which one mounted first.
  if (typeof document === 'undefined') {
    return null
  }

  const currentUrl = mediaUrls[currentIndex] ?? mediaUrls[0]
  const currentType = isPdfUrl(currentUrl) ? 'PDF' : isVideoUrl(currentUrl) ? 'Video' : 'Image'

  // Clicks on the empty space around the media close the viewer, like the
  // backdrop. Every layer that fills the screen forwards only its own clicks.
  const closeOnEmptySpace = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onOpenChange(false)
  }

  const controlClass = 'flex items-center justify-center rounded bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60'

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-[#141311]/95"
      style={{
        visibility: open ? 'visible' : 'hidden',
        opacity: open ? 1 : 0,
        transition: 'opacity 0.2s ease-in-out, visibility 0.2s ease-in-out',
        pointerEvents: open ? 'auto' : 'none',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={hasMultiple ? `Media ${currentIndex + 1} of ${mediaUrls.length}` : 'Media'}
      onClick={closeOnEmptySpace}
    >
      {/* Top bar */}
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 py-4 sm:px-6 sm:py-5" onClick={closeOnEmptySpace}>
        <div className="flex items-center gap-3 font-mono">
          {hasMultiple && (
            <span className="text-[13px] font-semibold text-white tabular-nums">
              {currentIndex + 1} <span className="font-medium text-white/50">/ {mediaUrls.length}</span>
            </span>
          )}
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/50">
            {currentType}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={currentUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${controlClass} h-9 gap-1.5 px-3 text-[12.5px] font-semibold`}
          >
            Open original
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className={`${controlClass} h-9 w-9`}
          >
            <X className="h-[18px] w-[18px]" />
            <span className="sr-only">Close</span>
          </button>
        </div>
      </div>

      {/* Media - all items kept in the DOM so switching never reloads */}
      <div
        className={`absolute inset-x-4 top-[68px] sm:inset-x-20 sm:top-[76px] ${hasMultiple ? 'bottom-[112px] sm:bottom-[132px]' : 'bottom-4 sm:bottom-[76px]'}`}
        onClick={closeOnEmptySpace}
      >
        {mediaUrls.map((url, index) => {
          const isCurrent = index === currentIndex
          const urlIsVideo = isVideoUrl(url)
          const urlIsImage = isImageUrl(url)
          const urlIsPdf = isPdfUrl(url)
          const showAsImage = urlIsImage || (!urlIsVideo && !urlIsImage && !urlIsPdf)
          const isLoaded = loadedImages.has(url)
          const layer = {
            className: 'absolute inset-0 flex items-center justify-center',
            style: { visibility: isCurrent ? 'visible' as const : 'hidden' as const, zIndex: isCurrent ? 1 : 0 },
            onClick: closeOnEmptySpace,
          }

          if (urlIsPdf) {
            return (
              <div key={index} {...layer}>
                <iframe
                  src={getImageUrl(url)}
                  className="h-full w-full max-w-4xl rounded bg-white"
                  title={`PDF ${index + 1}`}
                />
              </div>
            )
          }

          if (urlIsVideo) {
            return (
              <div key={index} {...layer}>
                <video
                  src={url}
                  controls
                  className="max-h-full max-w-full rounded"
                  autoPlay={isCurrent}
                >
                  Your browser does not support the video tag.
                </video>
              </div>
            )
          }

          if (showAsImage) {
            return (
              <div key={index} {...layer}>
                {!isLoaded && (
                  <div className="absolute inset-0 m-auto aspect-[4/5] max-h-full max-w-full rounded bg-white/5 animate-pulse" />
                )}
                <Image
                  src={getImageUrl(url) || url}
                  alt={`Media ${index + 1}`}
                  width={1200}
                  height={800}
                  className="relative z-[1] h-auto max-h-full w-auto max-w-full rounded object-contain"
                  style={{
                    display: 'block',
                    opacity: isLoaded ? 1 : 0,
                    transition: 'opacity 0.2s ease-in',
                  }}
                  unoptimized
                  loading="eager"
                  onLoad={() => handleImageLoad(url)}
                />
              </div>
            )
          }

          return (
            <div key={index} {...layer} className={`${layer.className} flex-col text-white/60`}>
              <Play className="mb-4 h-12 w-12" />
              <p className="text-sm">Preview not available for this file type</p>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 text-xs text-white underline"
              >
                Open in new tab
              </a>
            </div>
          )
        })}
      </div>

      {/* Navigation arrows */}
      {hasMultiple && (
        <>
          <button
            type="button"
            aria-label="Previous"
            className={`${controlClass} absolute left-3 top-1/2 z-10 h-11 w-11 -translate-y-1/2 sm:left-6`}
            onClick={handlePrevious}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Next"
            className={`${controlClass} absolute right-3 top-1/2 z-10 h-11 w-11 -translate-y-1/2 sm:right-6`}
            onClick={handleNext}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {/* Thumbnail strip */}
      {hasMultiple && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-6 pt-4" onClick={closeOnEmptySpace}>
          <div className="flex max-w-full items-center gap-2 overflow-x-auto p-0.5" style={{ scrollbarWidth: 'none' }}>
            {mediaUrls.map((url, index) => {
              const isCurrent = index === currentIndex
              const isVideoThumb = isVideoUrl(url)
              const isImageThumb = isImageUrl(url)
              const isPdfThumb = isPdfUrl(url)
              const isThumbLoaded = loadedThumbs.has(url)

              return (
                <button
                  key={index}
                  type="button"
                  aria-label={`Media ${index + 1}`}
                  aria-current={isCurrent}
                  onClick={() => setCurrentIndex(index)}
                  className={`relative h-[52px] w-[52px] flex-shrink-0 overflow-hidden rounded transition-opacity ${
                    isCurrent ? 'opacity-100 ring-2 ring-white' : 'opacity-45 hover:opacity-80'
                  }`}
                >
                  {isVideoThumb ? (
                    <div className="relative h-full w-full bg-white/10">
                      <video
                        src={url}
                        className="h-full w-full object-cover"
                        preload="metadata"
                        muted
                        playsInline
                      />
                      <div className="absolute bottom-1 right-1 flex items-center rounded-sm bg-black/70 px-1 py-0.5">
                        <Play className="h-2 w-2 text-white" fill="currentColor" />
                      </div>
                    </div>
                  ) : isImageThumb ? (
                    <div className="relative h-full w-full">
                      {!isThumbLoaded && (
                        <div className="absolute inset-0 bg-white/10 animate-pulse" />
                      )}
                      <Image
                        src={getImageUrl(url)}
                        alt={`Thumbnail ${index + 1}`}
                        width={64}
                        height={64}
                        className="h-full w-full object-cover"
                        style={{
                          opacity: isThumbLoaded ? 1 : 0,
                          transition: 'opacity 0.2s ease-in',
                        }}
                        unoptimized
                        onLoad={() => handleThumbLoad(url)}
                      />
                    </div>
                  ) : isPdfThumb ? (
                    <div className="relative h-full w-full overflow-hidden bg-white">
                      <iframe
                        src={`${getImageUrl(url)}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
                        className="pointer-events-none absolute inset-0 h-full w-full"
                        title={`PDF thumbnail ${index + 1}`}
                      />
                    </div>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-white/10 text-white/60">
                      <Play className="h-4 w-4" />
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>,
    document.body
  )
}
