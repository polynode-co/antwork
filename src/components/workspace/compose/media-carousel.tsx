'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Upload, Loader2 } from 'lucide-react'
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
  isReadOnly?: boolean
  alwaysShow?: boolean // If true, always show the carousel even when empty (for compose mode)
  isImageRefinementMode?: boolean
  selectedImageForRefinement?: string
  onSelectImageForRefinement?: (imageUrl: string) => void
  onDeselectImageForRefinement?: () => void
  isGeneratingImage?: boolean // Whether an image is currently being refined/generated
  isGeneratingNewImage?: boolean // Whether a new image is being generated (without reference image)
}

export function MediaCarousel({
  mediaUrls,
  newMediaFiles,
  onMediaUrlsChange,
  onNewMediaFilesChange,
  onMediaClick,
  onAddMedia,
  isEditing = true,
  isReadOnly = false,
  alwaysShow = false,
  isImageRefinementMode = false,
  selectedImageForRefinement,
  onSelectImageForRefinement,
  onDeselectImageForRefinement,
  isGeneratingImage = false,
  isGeneratingNewImage = false,
}: MediaCarouselProps) {
  const t = useTranslations('compose.editor.media')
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

  // Which paste shortcut to name. Resolved after mount rather than during
  // render: the server cannot know the platform, so naming one there is either
  // a guess or a hydration mismatch. Null until then, and the hint simply is
  // not rendered yet — it is a hint, and a frame late is invisible.
  const [pasteShortcut, setPasteShortcut] = React.useState<string | null>(null)
  React.useEffect(() => {
    const platform =
      (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
        ?.platform || navigator.platform || ''
    setPasteShortcut(/mac|iphone|ipad/i.test(platform) ? '\u2318V' : 'Ctrl+V')
  }, [])

  // Paste is handled once, by the document-level listener in `compose-canvas.tsx`.
  // This component used to have its own `onPaste` as well, and both ran for a
  // single paste: React delegates to the app root, which is INSIDE document, so
  // the synthetic handler fired on the way up and the document listener fired
  // after it. `preventDefault` does not stop propagation, so the image was
  // uploaded and attached twice.

  // Only return null if alwaysShow is false and there's no media
  if (!alwaysShow && mediaUrls.length === 0 && newMediaFiles.length === 0) {
    return null
  }

  return (
    <DndContext
      sensors={isReadOnly ? [] : sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={getAllMediaIds} strategy={horizontalListSortingStrategy}>
        <div
          className="flex gap-2 items-center overflow-x-auto overflow-y-visible pt-3 pb-3 px-4 media-carousel-scrollbar max-w-full"
          style={{ scrollPaddingLeft: '0.75rem', scrollPaddingRight: '0.75rem' }}
        >
          {unifiedMedia.map((item, unifiedIndex) => {
            // Get URL and determine media type
            const url = item.url
            let isImage = false
            
            if (item.type === 'file') {
              // For local files, use the file's type property for accurate detection
              const fileType = item.file.type || (item.file.file?.type?.startsWith('video/') ? 'video' : 
                                                  item.file.file?.type?.startsWith('image/') ? 'image' : 
                                                  item.file.file?.type === 'application/pdf' ? 'pdf' : 'other')
              isImage = fileType === 'image' || item.file.file?.type?.startsWith('image/') || false
            } else {
              // For workspace URLs, detect from URL path
              const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
              const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
              const detectedType = detectMediaTypeFromPath(path) || detectMediaTypeFromPath(url)
              isImage = detectedType === 'image' || detectedType === 'gif' || 
                       url.includes('image') || url.includes('generated-image')
            }
            
            const isSelectedForRefinement = isImageRefinementMode && url === selectedImageForRefinement
            
            return (
              <React.Fragment key={getAllMediaIds[unifiedIndex]}>
                <SortableMediaItem
                  url={url}
                  index={unifiedIndex}
                  isEditing={isEditing && !isReadOnly}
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
                  onDeselectForRefinement={isImage && isSelectedForRefinement && onDeselectImageForRefinement ? onDeselectImageForRefinement : undefined}
                  sortableId={getAllMediaIds[unifiedIndex]}
                  fileType={item.type === 'file' ? item.file.type : undefined}
                />
                {isGeneratingImage && isSelectedForRefinement && unifiedIndex === selectedImageIndex && (
                  <div className="w-[80px] h-[80px] border border-dashed border-flame bg-flame-tint flex items-center justify-center animate-pulse">
                    <div className="flex flex-col items-center gap-2">
                      <Loader2 className="h-6 w-6 text-ink-faint animate-spin" />
                      <span className="text-xs text-ink-muted">Refining...</span>
                    </div>
                  </div>
                )}
              </React.Fragment>
            )
          })}
          
          {/* Show prerender placeholder when generating a new image (without reference) */}
          {isGeneratingNewImage && (
            <div className="w-[80px] h-[80px] border border-dashed border-[#D8D3C9] bg-band flex items-center justify-center animate-pulse">
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="h-6 w-6 text-ink-faint animate-spin" />
                <span className="text-xs text-ink-muted">Generating...</span>
              </div>
            </div>
          )}
          
          <button
            onClick={onAddMedia}
            disabled={isReadOnly}
            className="w-[80px] h-[80px] border border-dashed border-[#D8D3C9] bg-band hover:border-flame hover:bg-flame-tint flex flex-col items-center justify-center gap-1.5 transition-colors flex-shrink-0 group disabled:opacity-50 disabled:pointer-events-none"
            >
            <Upload className="w-5 h-5 text-ink-faint group-hover:text-flame transition-colors" />
            <span className="font-sans text-[11px] text-ink-muted group-hover:text-flame transition-colors">{t('addMedia')}</span>
          </button>

          {/* Pasting a screenshot has always worked and nothing said so, which
              is the same as it not working. */}
          {!isReadOnly && pasteShortcut && (
            <span className="font-sans text-[11px] text-ink-faint flex-shrink-0 whitespace-nowrap">
              {t('orPaste', { shortcut: pasteShortcut })}
            </span>
          )}
        </div>
      </SortableContext>
    </DndContext>
  )
}

