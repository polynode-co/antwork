'use client'

import React from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { FileText, Play, X as XIcon, GripVertical, Check } from 'lucide-react'
import Image from 'next/image'
import { getImageUrl } from '@/lib/image-utils'
import { cn } from '@/lib/utils'

interface SortableMediaItemProps {
  url: string
  index: number
  isEditing?: boolean
  onRemove?: () => void
  onClick?: () => void
  isImageRefinementMode?: boolean
  isSelectedForRefinement?: boolean
  onSelectForRefinement?: () => void
}

export function SortableMediaItem({ 
  url, 
  index, 
  isEditing = false,
  onRemove,
  onClick,
  isImageRefinementMode = false,
  isSelectedForRefinement = false,
  onSelectForRefinement,
}: SortableMediaItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: url })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
  const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
  const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                 /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                 url.includes('image') ||
                 url.includes('generated-image')
  const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path) || 
                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(url) || 
                 url.includes('video')
  
  const imageUrl = isImage ? (getImageUrl(url) || url) : url

  return (
    <div ref={setNodeRef} style={style} className="relative group overflow-visible">
      <div 
        className={cn(
          "w-24 h-24 rounded-lg border bg-gray-50 overflow-visible flex items-center justify-center relative transition-all duration-200",
          isImageRefinementMode && isImage && isSelectedForRefinement
            ? "border-2 border-palette-gold shadow-md ring-2 ring-palette-gold/20 bg-palette-gold/5"
            : isImageRefinementMode && isImage
            ? "border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-100"
            : "border border-gray-300",
          isImage && (onClick || (isImageRefinementMode && onSelectForRefinement)) ? "cursor-pointer" : ""
        )}
        onClick={(e) => {
          if (isImageRefinementMode && isImage && onSelectForRefinement) {
            e.preventDefault()
            e.stopPropagation()
            onSelectForRefinement()
          } else if (onClick && !(e.target as HTMLElement).closest('[data-drag-handle]')) {
            onClick()
          }
        }}
      >
        {/* Drag handle - top left corner, shows on hover */}
        {isEditing && !isImageRefinementMode && (
          <div
            {...attributes}
            {...listeners}
            data-drag-handle
            className="absolute top-0 left-0 z-20 w-6 h-6 bg-gray-800/70 hover:bg-gray-800 flex items-center justify-center cursor-grab active:cursor-grabbing rounded-tl-lg pointer-events-auto opacity-0 group-hover:opacity-100 transition-opacity"
            title="Drag to reorder"
            style={{ touchAction: 'none' }}
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <GripVertical className="h-3 w-3 text-white" />
          </div>
        )}
        
        {isImage ? (
          <>
            <Image
              src={imageUrl}
              alt={`Media ${index + 1}`}
              fill
              className="object-cover rounded-lg pointer-events-none"
              sizes="96px"
            />
            {isImageRefinementMode && isSelectedForRefinement && (
              <div className="absolute inset-0 bg-palette-gold/20 flex items-center justify-center pointer-events-none z-20 rounded-lg">
                <div className="bg-palette-gold rounded-full p-1.5">
                  <Check className="w-4 h-4 text-white" />
                </div>
              </div>
            )}
          </>
        ) : isVideo ? (
          <div className="w-full h-full flex items-center justify-center">
            <Play className="h-8 w-8 text-gray-400" />
          </div>
        ) : (
          <FileText className="h-8 w-8 text-gray-400" />
        )}
        
        {isEditing && onRemove && !isImageRefinementMode && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              onRemove()
            }}
            className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg z-10"
          >
            <XIcon className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )
}

