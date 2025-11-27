'use client'

import React, { useState, useEffect } from 'react'
import { Upload, ImageIcon, X as XIcon, Play, Check, Eye, Loader2, GripVertical } from 'lucide-react'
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
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { SortableMediaItem } from './sortable-media-item'
import { MediaFile } from '@/components/ui/media-upload'
import { detectMediaTypeFromPath } from '@/lib/platforms/client'

// Sortable wrapper for VideoThumbnailItem
function SortableVideoThumbnailItem({
  file,
  index,
  isVideo,
  isImage,
  onRemove,
  isImageRefinementMode = false,
  isSelectedForRefinement = false,
  onSelectForRefinement,
  onClick,
  draggable,
  dragData,
  isEditing = true,
  sortableId,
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
  draggable?: boolean
  dragData?: string
  isEditing?: boolean
  sortableId?: string
}) {
  // Use provided sortableId or generate one
  const fileId = file.firebaseUrl || file.preview || `blob-${index}`
  const itemId = sortableId || `file-${fileId}`
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: itemId })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  return (
    <div ref={setNodeRef} style={style} className="relative group overflow-visible">
      <VideoThumbnailItem
        file={file}
        index={index}
        isVideo={isVideo}
        isImage={isImage}
        onRemove={onRemove}
        isImageRefinementMode={isImageRefinementMode}
        isSelectedForRefinement={isSelectedForRefinement}
        onSelectForRefinement={onSelectForRefinement}
        onClick={onClick}
        draggable={draggable}
        dragData={dragData}
        dragHandleAttributes={isEditing && !isImageRefinementMode ? attributes : undefined}
        dragHandleListeners={isEditing && !isImageRefinementMode ? listeners : undefined}
      />
    </div>
  )
}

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
  onClick,
  draggable,
  dragData,
  dragHandleAttributes,
  dragHandleListeners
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
  draggable?: boolean
  dragData?: string
  dragHandleAttributes?: any
  dragHandleListeners?: any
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

  const handleDragStart = (e: React.DragEvent) => {
    if (draggable && dragData) {
      e.dataTransfer.setData('text/plain', dragData)
      e.dataTransfer.effectAllowed = 'copy'
      // Add a visual indicator
      if (e.currentTarget instanceof HTMLElement) {
        e.currentTarget.style.opacity = '0.5'
      }
    }
  }

  const handleDragEnd = (e: React.DragEvent) => {
    // Reset opacity
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = '1'
    }
  }

  return (
    <div className="relative group overflow-visible">
      <div 
        draggable={draggable}
        onDragStart={draggable ? handleDragStart : undefined}
        onDragEnd={draggable ? handleDragEnd : undefined}
        className={cn(
          "w-24 h-24 rounded-lg border overflow-hidden transition-all duration-200",
          isImageRefinementMode && isImage && isSelectedForRefinement
            ? "border-2 border-palette-gold shadow-md ring-2 ring-palette-gold/20 bg-palette-gold/5"
            : isImageRefinementMode && isImage
            ? "border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-100"
            : "border border-gray-300",
          !isImage && !isVideo ? "bg-gray-50 flex items-center justify-center" : "",
          isImage && isImageRefinementMode && onSelectForRefinement ? "cursor-pointer" : "",
          draggable ? "cursor-grab active:cursor-grabbing" : ""
        )}
        onClick={(e) => {
          // Don't handle click if clicking on remove button, preview button, or drag handle
          if ((e.target as HTMLElement).closest('[data-remove-button]') ||
              (e.target as HTMLElement).closest('[data-preview-button]') ||
              (e.target as HTMLElement).closest('[data-drag-handle]')) {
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
      
      {/* Drag handle - show when draggable and not in image refinement mode - positioned relative to outer wrapper */}
      {draggable && !isImageRefinementMode && (
        <div
          {...(dragHandleAttributes || {})}
          {...(dragHandleListeners || {})}
          data-drag-handle
          className="absolute top-0 left-0 z-20 w-6 h-6 bg-gray-800/70 hover:bg-gray-800 flex items-center justify-center cursor-grab active:cursor-grabbing rounded-br-lg pointer-events-auto"
          title={dragHandleListeners ? "Drag to reorder" : "Drag to insert into text"}
          style={{ touchAction: 'none' }}
          onClick={(e) => {
            e.stopPropagation()
          }}
          onDragStart={(e) => {
            // Prevent HTML5 drag when using drag handle for reordering
            if (dragHandleListeners) {
              e.preventDefault()
            }
          }}
        >
          <GripVertical className="h-3 w-3 text-white" />
        </div>
      )}
      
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

// Unified media item type
type UnifiedMediaItem = 
  | { type: 'url'; url: string }
  | { type: 'file'; file: MediaFile; url: string }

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
      // Only activate @dnd-kit when dragging the drag handle, not when doing HTML5 drag on the media item
      // This prevents conflicts when dragging locally uploaded media to drop into text editor
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  // Create unified media list - convert files to URLs for unified rendering
  const unifiedMedia = React.useMemo<UnifiedMediaItem[]>(() => {
    const urlItems: UnifiedMediaItem[] = mediaUrls
      .filter(url => url && url.trim() !== '') // Filter out empty URLs
      .map(url => ({ type: 'url' as const, url }))
    // Convert files to URL format for unified handling - preserve file reference for state updates
    const fileItems: UnifiedMediaItem[] = newMediaFiles
      .filter(file => {
        // Ensure file has a valid preview or firebaseUrl
        const hasUrl = file && (file.firebaseUrl || file.preview)
        if (!hasUrl) {
          console.warn('Media file missing URL:', file)
        }
        return hasUrl
      })
      .map(file => {
        const url = file.firebaseUrl || file.preview
        return {
          type: 'file' as const, 
          file,
          url: url || ''
        }
      })
    return [...urlItems, ...fileItems]
  }, [mediaUrls, newMediaFiles])

  // Generate stable IDs for all media items
  const getAllMediaIds = React.useMemo(() => {
    return unifiedMedia.map((item, idx) => {
      if (item.type === 'url') {
        return `media-${idx}-${item.url}`
      } else {
        const fileId = item.file.firebaseUrl || item.file.preview || `blob-${idx}`
        return `media-${idx}-${fileId}`
      }
    })
  }, [unifiedMedia])

  const handleDragEnd = React.useCallback((event: DragEndEvent) => {
    const { active, over } = event

    // If dropping outside the carousel (no over target), don't do anything
    // This allows HTML5 drag to work for dropping into text editor without interference
    // This is critical for locally uploaded media (blob URLs) - they should remain in the carousel
    // when dragged to drop elsewhere (like the text editor)
    if (!over || active.id === over.id) {
      return
    }

    // Ensure the over target is within our sortable context (not outside the carousel)
    // Check if over.id is in our getAllMediaIds array
    const overId = over.id as string
    if (!getAllMediaIds.includes(overId)) {
      // Dropping outside the carousel - don't process, allow HTML5 drag to handle it
      return
    }

    const activeId = active.id as string

    // Find indices in unified media array
    const activeIndex = getAllMediaIds.indexOf(activeId)
    const overIndex = getAllMediaIds.indexOf(overId)

    if (activeIndex === -1 || overIndex === -1) {
      return
    }

    // Create a fresh copy of unified media using current props to avoid stale closure issues
    const currentUnifiedMedia: UnifiedMediaItem[] = mediaUrls.map(url => ({ type: 'url' as const, url }))
    const fileItems: UnifiedMediaItem[] = newMediaFiles.map(file => ({ 
      type: 'file' as const, 
      file,
      url: file.firebaseUrl || file.preview || ''
    }))
    const allUnifiedMedia = [...currentUnifiedMedia, ...fileItems]

    // Reorder unified media
    const reorderedMedia = arrayMove(allUnifiedMedia, activeIndex, overIndex)

    // Split back into workspace URLs and local files - preserve all items exactly as they are
    const reorderedMediaUrls: string[] = []
    const reorderedMediaFiles: MediaFile[] = []

    reorderedMedia.forEach(item => {
      if (item.type === 'url') {
        reorderedMediaUrls.push(item.url)
      } else {
        // Preserve the exact file object to maintain all properties
        // This is critical for blob URLs - they must be preserved exactly as they are
        reorderedMediaFiles.push(item.file)
      }
    })

    // Update both states atomically
    onMediaUrlsChange(reorderedMediaUrls)
    onNewMediaFilesChange(reorderedMediaFiles)
  }, [mediaUrls, newMediaFiles, getAllMediaIds, onMediaUrlsChange, onNewMediaFilesChange])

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

  // Find the index of the selected image being refined in unified media
  const selectedImageIndex = React.useMemo(() => {
    if (!selectedImageForRefinement) return -1
    return unifiedMedia.findIndex(item => {
      if (item.type === 'url') {
        return item.url === selectedImageForRefinement
      } else {
        const fileUrl = item.file.firebaseUrl || item.file.preview
        return fileUrl === selectedImageForRefinement
      }
    })
  }, [selectedImageForRefinement, unifiedMedia])

  // Build combined media URLs array for preview - use unified URL from each item
  const allMediaUrls = React.useMemo(() => {
    return unifiedMedia.map(item => item.url).filter(Boolean) as string[]
  }, [unifiedMedia])

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={getAllMediaIds} strategy={horizontalListSortingStrategy}>
        <div 
          className="flex gap-2 items-center overflow-x-auto overflow-y-visible py-2 px-3"
          style={{ scrollPaddingLeft: '0.75rem', scrollPaddingRight: '0.75rem' }}
        >
          {unifiedMedia.map((item, unifiedIndex) => {
            // Get URL and determine media type
            const url = item.url
            let isImage = false
            let isVideo = false
            
            if (item.type === 'file') {
              // For local files, use the file's type property for accurate detection
              const fileType = item.file.type || (item.file.file?.type?.startsWith('video/') ? 'video' : 
                                                  item.file.file?.type?.startsWith('image/') ? 'image' : 
                                                  item.file.file?.type === 'application/pdf' ? 'pdf' : 'other')
              isVideo = fileType === 'video' || item.file.file?.type?.startsWith('video/') || false
              isImage = fileType === 'image' || item.file.file?.type?.startsWith('image/') || false
            } else {
              // For workspace URLs, detect from URL path
              const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
              const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
              const detectedType = detectMediaTypeFromPath(path) || detectMediaTypeFromPath(url)
              isImage = detectedType === 'image' || detectedType === 'gif' || 
                       url.includes('image') || url.includes('generated-image')
              isVideo = detectedType === 'video' || url.toLowerCase().includes('video')
            }
            
            const isSelectedForRefinement = isImageRefinementMode && url === selectedImageForRefinement
            
            return (
              <React.Fragment key={getAllMediaIds[unifiedIndex]}>
                <SortableMediaItem
                  url={url}
                  index={unifiedIndex}
                  isEditing={isEditing}
                  onClick={onMediaClick ? () => {
                    onMediaClick(allMediaUrls, unifiedIndex)
                  } : undefined}
                  onRemove={() => {
                    if (item.type === 'url') {
                      // Remove from workspace URLs
                      onMediaUrlsChange(mediaUrls.filter(u => u !== url))
                    } else {
                      // Remove from local files - preserve file reference
                      const fileId = item.file.firebaseUrl || item.file.preview
                      if (item.file.preview && item.file.preview.startsWith('blob:')) {
                        URL.revokeObjectURL(item.file.preview)
                      }
                      onNewMediaFilesChange(newMediaFiles.filter(f => {
                        const fId = f.firebaseUrl || f.preview
                        return fId !== fileId
                      }))
                    }
                  }}
                  isImageRefinementMode={isImageRefinementMode}
                  isSelectedForRefinement={isSelectedForRefinement}
                  onSelectForRefinement={isImage && onSelectImageForRefinement ? () => onSelectImageForRefinement(url) : undefined}
                  sortableId={getAllMediaIds[unifiedIndex]}
                  fileType={item.type === 'file' ? item.file.type : undefined}
                />
                {isGeneratingImage && isSelectedForRefinement && unifiedIndex === selectedImageIndex && (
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
      </SortableContext>
    </DndContext>
  )
}

