'use client'

import React, { useState, useEffect } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { FileText, Play, X as XIcon, GripVertical, Check } from 'lucide-react'
import Image from 'next/image'
import { getImageUrl } from '@/lib/image-utils'
import { cn } from '@/lib/utils'
import { detectMediaTypeFromPath } from '@/lib/platforms/client'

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

  // Extract path from Firebase Storage URL or use URL directly
  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
  const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
  
  // Use centralized media type detection
  const detectedType = detectMediaTypeFromPath(path) || detectMediaTypeFromPath(url)
  const urlLower = url.toLowerCase()
  const pathLower = path.toLowerCase()
  
  // Enhanced video detection
  const isVideo = detectedType === 'video' || 
                 urlLower.includes('video/') || 
                 urlLower.includes('contenttype=video') ||
                 urlLower.includes('contenttype%3dvideo') ||
                 pathLower.includes('.mp4') ||
                 pathLower.includes('.mov') ||
                 pathLower.includes('.avi') ||
                 pathLower.includes('.webm') ||
                 pathLower.includes('.mkv') ||
                 pathLower.includes('.m4v') ||
                 pathLower.includes('.3gp')
  
  const isImage = detectedType === 'image' || 
                 detectedType === 'gif' || 
                 urlLower.includes('image/') ||
                 urlLower.includes('contenttype=image') ||
                 urlLower.includes('contenttype%3dimage') ||
                 url.includes('image') || 
                 url.includes('generated-image')
  
  const imageUrl = isImage ? (getImageUrl(url) || url) : url
  
  // Fetch signed URL for Firebase Storage videos to avoid CORS issues
  const [videoUrl, setVideoUrl] = useState<string>(url)
  const [isLoadingVideo, setIsLoadingVideo] = useState(false)
  
  useEffect(() => {
    if (isVideo && url.startsWith('https://firebasestorage.googleapis.com')) {
      setIsLoadingVideo(true)
      fetch(`/api/media/signed-url?url=${encodeURIComponent(url)}`)
        .then(res => res.json())
        .then(data => {
          // Check if we got a real signed URL or if it's just the original URL
          if (data.signedUrl && data.signedUrl !== url && !data.isOriginalUrl) {
            setVideoUrl(data.signedUrl)
          } else {
            // If signed URL API returned original URL (can't sign), use proxy endpoint instead
            // This avoids CORS issues with Firebase Storage URLs
            const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`
            setVideoUrl(proxyUrl)
          }
        })
        .catch(err => {
          console.warn('Failed to get signed URL for video:', err)
          // Use proxy endpoint as fallback to avoid CORS issues
          const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`
          setVideoUrl(proxyUrl)
        })
        .finally(() => {
          setIsLoadingVideo(false)
        })
    } else {
      setVideoUrl(url)
    }
  }, [isVideo, url])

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
          <div className="relative w-full h-full rounded-lg overflow-hidden">
            {isLoadingVideo ? (
              <div className="w-full h-full flex items-center justify-center bg-gray-100">
                <Play className="h-8 w-8 text-gray-400 animate-pulse" />
              </div>
            ) : (
              <>
                <video
                  src={videoUrl}
                  className="w-full h-full object-cover"
                  preload="metadata"
                  muted
                  playsInline
                  crossOrigin="anonymous"
                  onError={(e) => {
                    // Fallback to play icon if video fails to load
                    const target = e.target as HTMLVideoElement
                    console.error('Video load error in carousel:', {
                      error: target.error,
                      videoUrl,
                      originalUrl: url
                    })
                    target.style.display = 'none'
                    const fallback = target.parentElement?.querySelector('.video-fallback')
                    if (fallback) {
                      (fallback as HTMLElement).style.display = 'flex'
                    }
                  }}
                />
                <div className="video-fallback absolute inset-0 flex items-center justify-center bg-gray-100" style={{ display: 'none' }}>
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

