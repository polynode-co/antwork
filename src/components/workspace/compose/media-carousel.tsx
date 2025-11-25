'use client'

import React from 'react'
import { Upload, ImageIcon, X as XIcon } from 'lucide-react'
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

  return (
    <div className="flex gap-2 items-center overflow-x-auto">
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
              const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                             /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                             url.includes('image') ||
                             url.includes('generated-image')
              const isSelectedForRefinement = isImageRefinementMode && url === selectedImageForRefinement
              
              return (
                <SortableMediaItem
                  key={url}
                  url={url}
                  index={index}
                  isEditing={isEditing && !isImageRefinementMode}
                  onClick={() => {
                    if (isImageRefinementMode && isImage && onSelectImageForRefinement) {
                      onSelectImageForRefinement(url)
                    } else if (onMediaClick) {
                      onMediaClick(mediaUrls, index)
                    }
                  }}
                  onRemove={() => {
                    onMediaUrlsChange(mediaUrls.filter((_, i) => i !== index))
                  }}
                  isImageRefinementMode={isImageRefinementMode}
                  isSelectedForRefinement={isSelectedForRefinement}
                  onSelectForRefinement={isImage && onSelectImageForRefinement ? () => onSelectImageForRefinement(url) : undefined}
                />
              )
            })}
          </SortableContext>
        </DndContext>
      )}
      
      {newMediaFiles.map((file, index) => (
        <div key={`new-${index}`} className="relative group">
          <div className="w-24 h-24 rounded-lg border border-gray-300 bg-gray-50 overflow-hidden">
            {file.preview ? (
              <Image
                src={file.preview}
                alt={`New media ${index + 1}`}
                width={96}
                height={96}
                className="object-cover w-full h-full"
                unoptimized
              />
            ) : (
              <div className="flex items-center justify-center h-full">
                <ImageIcon className="h-8 w-8 text-gray-400" />
              </div>
            )}
          </div>
          <button
            onClick={() => handleRemoveNewMedia(index)}
            className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
      ))}
      
      <button
        onClick={onAddMedia}
        className="w-24 h-24 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 hover:border-purple-400 hover:bg-purple-50 flex items-center justify-center transition-colors flex-shrink-0"
      >
        <Upload className="w-6 h-6 text-gray-400" />
      </button>
    </div>
  )
}

