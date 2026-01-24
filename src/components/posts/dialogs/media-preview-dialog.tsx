'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { ChevronLeft, ChevronRight, Play } from 'lucide-react'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

interface MediaPreviewDialogProps {
  mediaUrls: string[]
  initialIndex?: number
  open: boolean
  onOpenChange: (open: boolean) => void
}

// Extract file path from Firebase Storage URL or use URL as-is
const extractFilePath = (url: string): string => {
  // Check if it's a Firebase Storage URL
  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
  if (pathMatch && pathMatch[1]) {
    return decodeURIComponent(pathMatch[1])
  }
  // Check if it's a proxy URL with encoded Firebase URL
  const proxyMatch = url.match(/proxy\?url=(.+?)(&|$)/)
  if (proxyMatch && proxyMatch[1]) {
    const decoded = decodeURIComponent(proxyMatch[1])
    const nestedPathMatch = decoded.match(/\/o\/(.+?)(\?|$)/)
    if (nestedPathMatch && nestedPathMatch[1]) {
      return decodeURIComponent(nestedPathMatch[1])
    }
    return decoded
  }
  // Otherwise, use the URL as-is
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

export function MediaPreviewDialog({
  mediaUrls,
  initialIndex = 0,
  open,
  onOpenChange
}: MediaPreviewDialogProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex)

  // Reset to initial index when dialog opens
  React.useEffect(() => {
    if (open) {
      setCurrentIndex(Math.min(initialIndex, mediaUrls.length - 1))
    }
  }, [open, initialIndex, mediaUrls.length])

  if (mediaUrls.length === 0) {
    return null
  }

  const currentMedia = mediaUrls[currentIndex]
  const isVideo = isVideoUrl(currentMedia)
  const isImage = isImageUrl(currentMedia)
  // Default to image if we can't detect the type (most media are images)
  const displayAsImage = isImage || (!isVideo && !isImage)
  const hasMultiple = mediaUrls.length > 1

  const handlePrevious = (e: React.MouseEvent) => {
    e.stopPropagation()
    setCurrentIndex((prev) => (prev === 0 ? mediaUrls.length - 1 : prev - 1))
  }

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation()
    setCurrentIndex((prev) => (prev === mediaUrls.length - 1 ? 0 : prev + 1))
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!w-auto !max-w-[95vw] !max-h-[95vh] bg-white dark:bg-card border-gray-300 dark:border-border p-0 gap-0" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="relative flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-border flex-shrink-0">
            <span className="text-sm font-medium text-gray-700 dark:text-palette-cream">
              Media {currentIndex + 1} of {mediaUrls.length}
            </span>
          </div>

          {/* Media Content */}
          <div className="relative flex items-center justify-center bg-black/5 dark:bg-black/20 p-4 min-w-0">
            {isVideo ? (
              <div className="relative max-w-[90vw] max-h-[calc(95vh-180px)] flex items-center justify-center">
                <video
                  src={currentMedia}
                  controls
                  className="max-w-full max-h-[calc(95vh-180px)] rounded-lg"
                  autoPlay
                >
                  Your browser does not support the video tag.
                </video>
              </div>
            ) : displayAsImage ? (
              <div className="relative flex items-center justify-center">
                <Image
                  src={getImageUrl(currentMedia) || currentMedia}
                  alt={`Media ${currentIndex + 1}`}
                  width={1200}
                  height={800}
                  className="max-w-[90vw] max-h-[calc(95vh-180px)] w-auto h-auto rounded-lg object-contain"
                  style={{ 
                    display: 'block'
                  }}
                  unoptimized
                />
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center text-gray-400 dark:text-muted-foreground p-8">
                <Play className="h-12 w-12 mb-4" />
                <p className="text-sm">Preview not available for this file type</p>
                <a
                  href={currentMedia}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline mt-2"
                >
                  Open in new tab
                </a>
              </div>
            )}

            {/* Navigation Arrows */}
            {hasMultiple && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="absolute left-4 top-1/2 -translate-y-1/2 h-10 w-10 p-0 bg-white/90 dark:bg-card/90 hover:bg-white dark:hover:bg-card border border-gray-200 dark:border-border shadow-md rounded-full"
                  onClick={handlePrevious}
                >
                  <ChevronLeft className="h-5 w-5 text-gray-700 dark:text-palette-cream" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="absolute right-4 top-1/2 -translate-y-1/2 h-10 w-10 p-0 bg-white/90 dark:bg-card/90 hover:bg-white dark:hover:bg-card border border-gray-200 dark:border-border shadow-md rounded-full"
                  onClick={handleNext}
                >
                  <ChevronRight className="h-5 w-5 text-gray-700 dark:text-palette-cream" />
                </Button>
              </>
            )}
          </div>

          {/* Thumbnail Strip */}
          {hasMultiple && (
            <div className="p-4 border-t border-gray-200 dark:border-border flex-shrink-0 bg-white dark:bg-card">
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
                        <Image
                          src={getImageUrl(url)}
                          alt={`Thumbnail ${index + 1}`}
                          width={64}
                          height={64}
                          className="w-full h-full object-cover"
                          unoptimized
                        />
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
      </DialogContent>
    </Dialog>
  )
}

