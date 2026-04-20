'use client'

import React, { useState, useCallback, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface MediaPreviewDialogProps {
  mediaUrls: string[]
  initialIndex?: number
  open: boolean
  onOpenChange: (open: boolean) => void
}

// Extract file path from Firebase Storage URL or use URL as-is
const extractFilePath = (url: string): string => {
  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
  if (pathMatch && pathMatch[1]) {
    return decodeURIComponent(pathMatch[1])
  }
  const proxyMatch = url.match(/proxy\?url=(.+?)(&|$)/)
  if (proxyMatch && proxyMatch[1]) {
    const decoded = decodeURIComponent(proxyMatch[1])
    const nestedPathMatch = decoded.match(/\/o\/(.+?)(\?|$)/)
    if (nestedPathMatch && nestedPathMatch[1]) {
      return decodeURIComponent(nestedPathMatch[1])
    }
    return decoded
  }
  return url
}

const isVideoUrl = (url: string): boolean => {
  const path = extractFilePath(url)
  const pathLower = path.toLowerCase()
  return /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(pathLower)
}

const isImageUrl = (url: string): boolean => {
  const path = extractFilePath(url)
  const pathLower = path.toLowerCase()
  return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(pathLower)
}

const isPdfUrl = (url: string): boolean => {
  const path = extractFilePath(url)
  return /\.pdf$/i.test(path.toLowerCase())
}

// Handle image URL - check if it needs proxy
const getImageUrl = (url: string): string => {
  const isFirebaseStorage = url.includes('firebasestorage.googleapis.com')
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

  return createPortal(
    <>
      {/* Custom overlay - never unmounts, just hides with CSS */}
      <div
        className="fixed inset-0 z-[60]"
        style={{
          visibility: open ? 'visible' : 'hidden',
          opacity: open ? 1 : 0,
          transition: 'opacity 0.2s ease-in-out, visibility 0.2s ease-in-out',
          pointerEvents: open ? 'auto' : 'none',
        }}
      >
        {/* Backdrop */}
        <div
          className="absolute inset-0 bg-black/50"
          onClick={() => onOpenChange(false)}
        />

        {/* Content */}
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 !w-auto !max-w-[95vw] !max-h-[95vh] bg-white dark:bg-card border-2 border-gray-300 dark:border-border rounded-lg shadow-lg"
          style={{ display: 'flex', flexDirection: 'column' }}
        >
          <div className="relative flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-border flex-shrink-0">
              <span className="text-sm font-medium text-gray-700 dark:text-palette-cream">
                Media {currentIndex + 1} of {mediaUrls.length}
              </span>
              <button
                onClick={() => onOpenChange(false)}
                className="rounded-sm opacity-70 transition-opacity hover:opacity-100 text-gray-600 dark:text-palette-cream/70 hover:text-gray-900 dark:hover:text-palette-cream"
              >
                <X className="h-4 w-4" />
                <span className="sr-only">Close</span>
              </button>
            </div>

            {/* Media Content - fixed size container, all images kept in DOM */}
            <div
              className="relative flex items-center justify-center bg-black/5 dark:bg-transparent p-4 min-w-0"
              style={{ width: '85vw', height: 'calc(95vh - 180px)' }}
            >
              {mediaUrls.map((url, index) => {
                const isCurrent = index === currentIndex
                const urlIsVideo = isVideoUrl(url)
                const urlIsImage = isImageUrl(url)
                const urlIsPdf = isPdfUrl(url)
                const showAsImage = urlIsImage || (!urlIsVideo && !urlIsImage && !urlIsPdf)
                const isLoaded = loadedImages.has(url)

                if (urlIsPdf) {
                  return (
                    <div
                      key={index}
                      className="absolute inset-4 flex items-center justify-center"
                      style={{ visibility: isCurrent ? 'visible' : 'hidden', zIndex: isCurrent ? 1 : 0 }}
                    >
                      <iframe
                        src={getImageUrl(url)}
                        className="w-full h-full rounded-lg bg-white"
                        title={`PDF ${index + 1}`}
                      />
                    </div>
                  )
                }

                if (urlIsVideo) {
                  return (
                    <div
                      key={index}
                      className="absolute inset-4 flex items-center justify-center"
                      style={{ visibility: isCurrent ? 'visible' : 'hidden', zIndex: isCurrent ? 1 : 0 }}
                    >
                      <video
                        src={url}
                        controls
                        className="max-w-full max-h-full rounded-lg"
                        autoPlay={isCurrent}
                      >
                        Your browser does not support the video tag.
                      </video>
                    </div>
                  )
                }

                if (showAsImage) {
                  return (
                    <div
                      key={index}
                      className="absolute inset-4 flex items-center justify-center"
                      style={{ visibility: isCurrent ? 'visible' : 'hidden', zIndex: isCurrent ? 1 : 0 }}
                    >
                      {/* Skeleton loader */}
                      {!isLoaded && (
                        <div className="absolute inset-0 flex items-center justify-center">
                          <div className="w-full h-full rounded-lg bg-gray-200 dark:bg-gray-700 animate-pulse" />
                        </div>
                      )}
                      <Image
                        src={getImageUrl(url) || url}
                        alt={`Media ${index + 1}`}
                        width={1200}
                        height={800}
                        className="max-w-full max-h-full w-auto h-auto rounded-lg object-contain relative z-[1]"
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
                  <div
                    key={index}
                    className="absolute inset-4 flex flex-col items-center justify-center text-gray-400 dark:text-muted-foreground p-8"
                    style={{ visibility: isCurrent ? 'visible' : 'hidden', zIndex: isCurrent ? 1 : 0 }}
                  >
                    <Play className="h-12 w-12 mb-4" />
                    <p className="text-sm">Preview not available for this file type</p>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline mt-2"
                    >
                      Open in new tab
                    </a>
                  </div>
                )
              })}

              {/* Navigation Arrows */}
              {hasMultiple && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="absolute left-4 top-1/2 -translate-y-1/2 h-10 w-10 p-0 bg-white/90 dark:bg-card/90 hover:bg-white dark:hover:bg-card border border-gray-200 dark:border-border shadow-md rounded-full z-10"
                    onClick={handlePrevious}
                  >
                    <ChevronLeft className="h-5 w-5 text-gray-700 dark:text-palette-cream" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="absolute right-4 top-1/2 -translate-y-1/2 h-10 w-10 p-0 bg-white/90 dark:bg-card/90 hover:bg-white dark:hover:bg-card border border-gray-200 dark:border-border shadow-md rounded-full z-10"
                    onClick={handleNext}
                  >
                    <ChevronRight className="h-5 w-5 text-gray-700 dark:text-palette-cream" />
                  </Button>
                </>
              )}
            </div>

            {/* Thumbnail Strip */}
            {hasMultiple && (
              <div className="p-4 border-t border-gray-200 dark:border-border flex-shrink-0 bg-white dark:bg-card rounded-b-lg">
                <div
                  className="flex items-center gap-2 overflow-x-auto scrollbar-thin"
                  style={{
                    scrollbarWidth: 'thin',
                    scrollbarColor: 'rgba(24, 59, 78, 0.2) white'
                  }}
                >
                  {mediaUrls.map((url, index) => {
                    const isCurrent = index === currentIndex
                    const isVideoThumb = isVideoUrl(url)
                    const isImageThumb = isImageUrl(url)
                    const isPdfThumb = isPdfUrl(url)
                    const isThumbLoaded = loadedThumbs.has(url)

                    return (
                      <button
                        key={index}
                        onClick={() => setCurrentIndex(index)}
                        className={`flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition-all ${
                          isCurrent
                            ? 'border-blue-500 dark:border-blue-400 ring-2 ring-blue-200 dark:ring-blue-800'
                            : 'border-gray-200 dark:border-border hover:border-gray-300 dark:hover:border-border/80'
                        }`}
                      >
                        {isVideoThumb ? (
                          <div className="relative w-full h-full bg-gray-100 dark:bg-muted">
                            <video
                              src={url}
                              className="w-full h-full object-cover"
                              preload="metadata"
                              muted
                              playsInline
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                              <Play className="h-4 w-4 text-white" fill="currentColor" />
                            </div>
                          </div>
                        ) : isImageThumb ? (
                          <div className="relative w-full h-full">
                            {!isThumbLoaded && (
                              <div className="absolute inset-0 bg-gray-200 dark:bg-gray-700 animate-pulse rounded-md" />
                            )}
                            <Image
                              src={getImageUrl(url)}
                              alt={`Thumbnail ${index + 1}`}
                              width={64}
                              height={64}
                              className="w-full h-full object-cover"
                              style={{
                                opacity: isThumbLoaded ? 1 : 0,
                                transition: 'opacity 0.2s ease-in',
                              }}
                              unoptimized
                              onLoad={() => handleThumbLoad(url)}
                            />
                          </div>
                        ) : isPdfThumb ? (
                          <div className="relative w-full h-full bg-white overflow-hidden">
                            <iframe
                              src={`${getImageUrl(url)}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
                              className="absolute inset-0 w-full h-full pointer-events-none"
                              title={`PDF thumbnail ${index + 1}`}
                            />
                          </div>
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-muted text-gray-400 dark:text-muted-foreground">
                            <Play className="h-4 w-4" />
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body
  )
}
