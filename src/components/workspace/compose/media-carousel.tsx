'use client'

import React, { useState, useEffect } from 'react'
import { Upload, ImageIcon, X as XIcon, Play, Check, Eye, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import Image from 'next/image'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  horizontalListSortingStrategy,
} from '@dnd-kit/sortable'
import { SortableMediaItem } from './sortable-media-item'
import { MediaFile } from '@/components/ui/media-upload'
import { detectMediaTypeFromPath } from '@/lib/platforms/client'

// Component to handle video thumbnails with CORS-safe URL handling
function VideoThumbnailItem({ 
  file, 
  index, 
  isVideo, 
  isImage, 
  onRemove,
  isImageRefinementMode = false,
  isSelectedForRefinement = false,
  onSelectForRefinement,
  onClick
}: { 
  file: MediaFile
  index: number
  isVideo: boolean
  isImage: boolean
  onRemove: () => void
  isImageRefinementMode?: boolean
  isSelectedForRefinement?: boolean
  onSelectForRefinement?: () => void
  onClick?: () => void
}) {
  const [videoUrl, setVideoUrl] = useState<string>(file.preview || '')
  const [isLoadingVideo, setIsLoadingVideo] = useState(false)

  useEffect(() => {
    // For Firebase Storage video URLs, fetch signed URL or use proxy to avoid CORS issues
    if (isVideo && file.preview && file.preview.startsWith('https://firebasestorage.googleapis.com')) {
      setIsLoadingVideo(true)
      fetch(`/api/media/signed-url?url=${encodeURIComponent(file.preview)}`)
        .then(res => res.json())
        .then(data => {
          // Check if we got a real signed URL or if it's just the original URL
          if (data.signedUrl && data.signedUrl !== file.preview && !data.isOriginalUrl) {
            setVideoUrl(data.signedUrl)
          } else {
            // If signed URL API returned original URL (can't sign), use proxy endpoint instead
            // This avoids CORS issues with Firebase Storage URLs
            const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(file.preview)}`
            setVideoUrl(proxyUrl)
          }
        })
        .catch(err => {
          console.warn('Failed to get signed URL for video:', err)
          // Use proxy endpoint as fallback to avoid CORS issues
          const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(file.preview)}`
          setVideoUrl(proxyUrl)
        })
        .finally(() => {
          setIsLoadingVideo(false)
        })
    } else if (file.preview) {
      setVideoUrl(file.preview)
    }
  }, [isVideo, file.preview])

  return (
    <div className="relative group overflow-visible">
      <div 
        className={cn(
          "w-24 h-24 rounded-lg border overflow-hidden transition-all duration-200",
          isImageRefinementMode && isImage && isSelectedForRefinement
            ? "border-2 border-palette-gold shadow-md ring-2 ring-palette-gold/20 bg-palette-gold/5"
            : isImageRefinementMode && isImage
            ? "border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-100"
            : "border border-gray-300",
          !isImage && !isVideo ? "bg-gray-50 flex items-center justify-center" : "",
          isImage && isImageRefinementMode && onSelectForRefinement ? "cursor-pointer" : ""
        )}
        onClick={(e) => {
          // Don't handle click if clicking on remove button or preview button
          if ((e.target as HTMLElement).closest('[data-remove-button]') ||
              (e.target as HTMLElement).closest('[data-preview-button]')) {
            return
          }
          
          // In image refinement mode, clicking an image selects it for refinement
          if (isImageRefinementMode && isImage && onSelectForRefinement) {
            e.preventDefault()
            e.stopPropagation()
            onSelectForRefinement()
          }
        }}
      >
        <div className="absolute inset-0">
          {file.preview ? (
            isVideo ? (
              <div className="absolute inset-0">
                {isLoadingVideo ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-gray-100">
                    <Play className="h-6 w-6 text-gray-400 animate-pulse" />
                  </div>
                ) : (
                  <>
                    <video
                      src={videoUrl}
                      className="absolute inset-0 w-full h-full object-cover rounded-lg"
                      style={{ borderRadius: '0.5rem' }}
                      preload="metadata"
                      muted
                      playsInline
                      onError={(e) => {
                        // Fallback to play icon if video fails to load
                        const target = e.target as HTMLVideoElement
                        target.style.display = 'none'
                        const fallback = target.parentElement?.querySelector('.video-fallback')
                        if (fallback) {
                          (fallback as HTMLElement).style.display = 'flex'
                        }
                      }}
                    />
                    <div className="video-fallback absolute inset-0 flex items-center justify-center bg-gray-100 rounded-lg" style={{ display: 'none' }}>
                      <Play className="h-8 w-8 text-gray-400" />
                    </div>
                    {/* Play icon overlay */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="bg-black/30 rounded-full p-2">
                        <Play className="h-6 w-6 text-white fill-white" />
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : isImage ? (
              <>
                <Image
                  src={file.preview}
                  alt={`New media ${index + 1}`}
                  fill
                  className="object-cover pointer-events-none rounded-lg"
                  sizes="96px"
                  style={{ borderRadius: '0.5rem' }}
                  unoptimized
                />
                {isImageRefinementMode && isSelectedForRefinement && (
                  <div className="absolute inset-0 bg-palette-gold/20 flex items-center justify-center pointer-events-none z-20">
                    <div className="bg-palette-gold rounded-full p-1.5">
                      <Check className="w-4 h-4 text-white" />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center justify-center h-full">
                <ImageIcon className="h-8 w-8 text-gray-400" />
              </div>
            )
          ) : (
            <div className="flex items-center justify-center h-full">
              <ImageIcon className="h-8 w-8 text-gray-400" />
            </div>
          )}
        </div>
      </div>
      {/* Remove button - show in both normal and image refinement mode */}
      <button
        data-remove-button
        onClick={(e) => {
          e.stopPropagation()
          e.preventDefault()
          onRemove()
        }}
        className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg z-10"
        title="Remove image"
      >
        <XIcon className="h-4 w-4" />
      </button>
      
      {/* Preview button - show in image refinement mode for images */}
      {isImageRefinementMode && isImage && onClick && (
        <button
          data-preview-button
          onClick={(e) => {
            e.stopPropagation()
            e.preventDefault()
            onClick()
          }}
          className="absolute -top-2 -left-2 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg z-10"
          title="Preview image"
        >
          <Eye className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}

interface MediaCarouselProps {
  mediaUrls: string[]
  newMediaFiles: MediaFile[]
  onMediaUrlsChange: (urls: string[]) => void
  onNewMediaFilesChange: (files: MediaFile[]) => void
  onMediaClick?: (urls: string[], index: number) => void
  onAddMedia: () => void
  isEditing?: boolean
  alwaysShow?: boolean // If true, always show the carousel even when empty (for compose mode)
  isImageRefinementMode?: boolean
  selectedImageForRefinement?: string
  onSelectImageForRefinement?: (imageUrl: string) => void
  isGeneratingImage?: boolean // Whether an image is currently being refined/generated
}

export function MediaCarousel({
  mediaUrls,
  newMediaFiles,
  onMediaUrlsChange,
  onNewMediaFilesChange,
  onMediaClick,
  onAddMedia,
  isEditing = true,
  alwaysShow = false,
  isImageRefinementMode = false,
  selectedImageForRefinement,
  onSelectImageForRefinement,
  isGeneratingImage = false,
}: MediaCarouselProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  const handleMediaDragEnd = (event: DragEndEvent) => {
    const { active, over } = event

    if (over && active.id !== over.id) {
      const oldIndex = mediaUrls.indexOf(active.id as string)
      const newIndex = mediaUrls.indexOf(over.id as string)

      if (oldIndex !== -1 && newIndex !== -1) {
        const newOrder = arrayMove(mediaUrls, oldIndex, newIndex)
        onMediaUrlsChange(newOrder)
      }
    }
  }

  const handleRemoveNewMedia = (index: number) => {
    const file = newMediaFiles[index]
    if (file.preview) {
      URL.revokeObjectURL(file.preview)
    }
    onNewMediaFilesChange(newMediaFiles.filter((_, i) => i !== index))
  }

  // Only return null if alwaysShow is false and there's no media
  if (!alwaysShow && mediaUrls.length === 0 && newMediaFiles.length === 0) {
    return null
  }

  // Find the index of the selected image being refined
  const selectedImageIndex = selectedImageForRefinement && mediaUrls.length > 0
    ? mediaUrls.findIndex(url => url === selectedImageForRefinement)
    : -1

  return (
    <div 
      className="flex gap-2 items-center overflow-x-auto overflow-y-visible py-2 px-3"
      style={{ scrollPaddingLeft: '0.75rem', scrollPaddingRight: '0.75rem' }}
    >
      {mediaUrls.length > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleMediaDragEnd}
        >
          <SortableContext items={mediaUrls} strategy={horizontalListSortingStrategy}>
            {mediaUrls.map((url, index) => {
              const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
              const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
              // Use detectMediaTypeFromPath for better detection
              const detectedType = detectMediaTypeFromPath(path) || detectMediaTypeFromPath(url)
              const isImage = detectedType === 'image' || detectedType === 'gif' || 
                             url.includes('image') || url.includes('generated-image')
              const isSelectedForRefinement = isImageRefinementMode && url === selectedImageForRefinement
              
              return (
                <React.Fragment key={url}>
                  <SortableMediaItem
                    url={url}
                    index={index}
                    // Pass isEditing and isImageRefinementMode separately - SortableMediaItem will check both
                    isEditing={isEditing}
                    onClick={onMediaClick ? () => {
                      // Call onMediaClick for preview (works in both normal and image refinement mode)
                      // In image refinement mode, this is called via the eye icon button
                      onMediaClick(mediaUrls, index)
                    } : undefined}
                    onRemove={() => {
                      onMediaUrlsChange(mediaUrls.filter((_, i) => i !== index))
                    }}
                    isImageRefinementMode={isImageRefinementMode}
                    isSelectedForRefinement={isSelectedForRefinement}
                    onSelectForRefinement={isImage && onSelectImageForRefinement ? () => onSelectImageForRefinement(url) : undefined}
                  />
                  {/* Show skeleton loading placeholder right after the selected image being refined */}
                  {isGeneratingImage && isSelectedForRefinement && index === selectedImageIndex && (
                    <div className="w-24 h-24 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center animate-pulse">
                      <div className="flex flex-col items-center gap-2">
                        <Loader2 className="h-6 w-6 text-gray-400 animate-spin" />
                        <span className="text-xs text-gray-500">Refining...</span>
                      </div>
                    </div>
                  )}
                </React.Fragment>
              )
            })}
          </SortableContext>
        </DndContext>
      )}
      
      {newMediaFiles.map((file, index) => {
        // Improved type detection - check both file.type and file.file.type
        const fileType = file.type || (file.file?.type?.startsWith('video/') ? 'video' : 
                                      file.file?.type?.startsWith('image/') ? 'image' : 
                                      file.file?.type === 'application/pdf' ? 'pdf' : 'other')
        const isVideo = fileType === 'video' || file.file?.type?.startsWith('video/') || false
        const isImage = fileType === 'image' || file.file?.type?.startsWith('image/') || false
        
        // Check if this image is selected for refinement
        const imageUrl = file.firebaseUrl || file.preview
        const isSelectedForRefinement = isImageRefinementMode && isImage && imageUrl === selectedImageForRefinement
        
        return (
          <React.Fragment key={`new-${index}`}>
            <VideoThumbnailItem
              file={file}
              index={index}
              isVideo={isVideo}
              isImage={isImage}
              onRemove={() => handleRemoveNewMedia(index)}
              isImageRefinementMode={isImageRefinementMode}
              isSelectedForRefinement={isSelectedForRefinement}
              onSelectForRefinement={isImage && imageUrl && onSelectImageForRefinement ? () => onSelectImageForRefinement(imageUrl) : undefined}
              onClick={isImage && imageUrl && onMediaClick ? () => {
                // Find the index of this image in the combined media list for preview
                const allMediaUrls = [...mediaUrls, ...newMediaFiles.map(f => f.firebaseUrl || f.preview).filter(Boolean)]
                const previewIndex = allMediaUrls.indexOf(imageUrl)
                if (previewIndex >= 0) {
                  onMediaClick(allMediaUrls, previewIndex)
                }
              } : undefined}
            />
            {/* Show skeleton loading placeholder right after the selected image being refined (for newMediaFiles) */}
            {isGeneratingImage && isSelectedForRefinement && (
              <div className="w-24 h-24 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center animate-pulse">
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="h-6 w-6 text-gray-400 animate-spin" />
                  <span className="text-xs text-gray-500">Refining...</span>
                </div>
              </div>
            )}
          </React.Fragment>
        )
      })}
      
      <button
        onClick={onAddMedia}
        className="w-24 h-24 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 hover:border-purple-400 hover:bg-purple-50 flex items-center justify-center transition-colors flex-shrink-0"
      >
        <Upload className="w-6 h-6 text-gray-400" />
      </button>
    </div>
  )
}

