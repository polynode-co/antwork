'use client'

import React, { useState, useEffect } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { FileText, Play, X as XIcon, GripVertical, Check, Eye } from 'lucide-react'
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
  onDeselectForRefinement?: () => void
  sortableId?: string // Optional prefixed ID for unified DndContext
  fileType?: 'image' | 'video' | 'pdf' | 'other' // Optional file type hint for blob URLs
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
  onDeselectForRefinement,
  sortableId,
  fileType,
}: SortableMediaItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: sortableId || url })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  // If fileType is provided (for blob URLs), use it directly
  let isVideo = false
  let isImage = false
  let isPdf = false

  if (fileType) {
    isVideo = fileType === 'video'
    isImage = fileType === 'image'
    isPdf = fileType === 'pdf'
  } else {
    // Extract path from Firebase Storage URL or use URL directly
    const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
    const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url

    // Use centralized media type detection
    const detectedType = detectMediaTypeFromPath(path) || detectMediaTypeFromPath(url)
    const urlLower = url.toLowerCase()
    const pathLower = path.toLowerCase()

    isPdf = /\.pdf($|\?)/i.test(pathLower) || /\.pdf($|\?)/i.test(urlLower)

    // Enhanced video detection
    isVideo = detectedType === 'video' ||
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

    isImage = !isPdf && (detectedType === 'image' ||
               detectedType === 'gif' ||
               urlLower.includes('image/') ||
               urlLower.includes('contenttype=image') ||
               urlLower.includes('contenttype%3dimage') ||
               url.includes('image') ||
               url.includes('generated-image'))
  }

  // Build PDF URL (proxy Firebase Storage URLs; use blob URLs directly)
  const pdfUrl = isPdf
    ? (url.includes('firebasestorage.googleapis.com')
        ? `/api/image/proxy?url=${encodeURIComponent(url)}`
        : url)
    : url
  
  const imageUrl = isImage ? (getImageUrl(url) || url) : url
  
  // Fetch signed URL for Firebase Storage videos to avoid CORS issues
  const [videoUrl, setVideoUrl] = useState<string>(url)
  const [isLoadingVideo, setIsLoadingVideo] = useState(false)
  
  useEffect(() => {
    if (isVideo && url.startsWith('https://firebasestorage.googleapis.com')) {
      setIsLoadingVideo(true)
      // Use IIFE to handle async token retrieval
      ;(async () => {
        try {
          const { getAuth } = await import('firebase/auth')
          const auth = getAuth()
          const token = await auth.currentUser?.getIdToken()

          const res = await fetch(`/api/media/signed-url?url=${encodeURIComponent(url)}`, {
            headers: {
              'Authorization': `Bearer ${token}`,
            },
          })
          const data = await res.json()
          // Check if we got a real signed URL or if it's just the original URL
          if (data.signedUrl && data.signedUrl !== url && !data.isOriginalUrl) {
            setVideoUrl(data.signedUrl)
          } else {
            // If signed URL API returned original URL (can't sign), use proxy endpoint instead
            // This avoids CORS issues with Firebase Storage URLs
            const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`
            setVideoUrl(proxyUrl)
          }
        } catch (err) {
          // error-reporting: log-only — falls back to the image proxy below,
          // which is the CORS-safe path and plays identically.
          console.warn('Failed to get signed URL for video:', err)
          // Use proxy endpoint as fallback to avoid CORS issues
          const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`
          setVideoUrl(proxyUrl)
        } finally {
          setIsLoadingVideo(false)
        }
      })()
    } else {
      setVideoUrl(url)
    }
  }, [isVideo, url])

  // Track if we're doing HTML5 drag (for dropping into text editor) vs @dnd-kit drag (for reordering)
  const isHtml5DragRef = React.useRef(false)

  // Handle HTML5 drag for dropping into textarea (only when not in image refinement mode)
  const handleDragStart = (e: React.DragEvent) => {
    if (!isImageRefinementMode) {
      // Mark that we're doing HTML5 drag (not @dnd-kit drag)
      isHtml5DragRef.current = true
      
      e.dataTransfer.setData('text/plain', url)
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
    // Reset HTML5 drag flag
    isHtml5DragRef.current = false
  }

  return (
    <div ref={setNodeRef} style={style} className="relative group overflow-visible">
      <div 
        draggable={true}
        onDragStart={(e) => {
          // Only allow HTML5 drag if not dragging from the drag handle
          if (!(e.target as HTMLElement).closest('[data-drag-handle]')) {
            handleDragStart(e)
          } else {
            // If dragging from handle, prevent HTML5 drag (let @dnd-kit handle it)
            e.preventDefault()
          }
        }}
        onDragEnd={handleDragEnd}
        className={cn(
          "w-[80px] h-[80px] rounded-lg border overflow-hidden relative transition-all duration-200",
          isImageRefinementMode && isImage && isSelectedForRefinement
            ? "border-2 border-palette-gold shadow-md ring-2 ring-palette-gold/20 bg-palette-gold/5"
            : isImageRefinementMode && isImage
            ? "border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-100"
            : "border border-gray-300",
          !isImage && !isVideo && !isPdf ? "bg-gray-50 flex items-center justify-center" : "",
          isPdf ? "bg-white" : "",
          (isImage || isVideo || isPdf) && onClick ? "cursor-pointer" : ""
        )}
        onClick={(e) => {
          // Don't handle click if clicking on drag handle, remove button, or preview button
          if ((e.target as HTMLElement).closest('[data-drag-handle]') ||
              (e.target as HTMLElement).closest('[data-remove-button]') ||
              (e.target as HTMLElement).closest('[data-preview-button]')) {
            return
          }
          
          // In image refinement mode, clicking an image toggles selection
          if (isImageRefinementMode && isImage) {
            e.preventDefault()
            e.stopPropagation()
            if (isSelectedForRefinement && onDeselectForRefinement) {
              // Deselect if already selected
              onDeselectForRefinement()
            } else if (!isSelectedForRefinement && onSelectForRefinement) {
              // Select if not selected
              onSelectForRefinement()
            }
          } else if ((isImage || isVideo) && onClick) {
            // For images and videos, allow preview click (when not in image refinement mode)
            // Prevent default and stop propagation to ensure click works with DndContext
            e.preventDefault()
            e.stopPropagation()
            onClick()
          }
        }}
      >
        <div className="absolute inset-0">
          {isImage ? (
            <>
              <Image
                src={imageUrl}
                alt={`Media ${index + 1}`}
                fill
                className="object-cover pointer-events-none rounded-lg"
                sizes="96px"
                style={{ borderRadius: '0.5rem' }}
              />
              {isImageRefinementMode && isSelectedForRefinement && (
                <div className="absolute inset-0 bg-palette-gold/20 flex items-center justify-center pointer-events-none z-20">
                  <div className="bg-palette-gold rounded-full p-1.5">
                    <Check className="w-4 h-4 text-white" />
                  </div>
                </div>
              )}
            </>
          ) : isPdf ? (
            <div className="absolute inset-0">
              <iframe
                src={`${pdfUrl}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
                className="absolute inset-0 w-full h-full pointer-events-none rounded-lg"
                title={`PDF ${index + 1}`}
              />
              <div className="absolute inset-0" />
            </div>
          ) : isVideo ? (
            <div className="absolute inset-0">
              {isLoadingVideo ? (
                <div className="absolute inset-0 flex items-center justify-center bg-gray-100">
                  <Play className="h-8 w-8 text-gray-400 animate-pulse" />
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
          ) : (
            <FileText className="h-8 w-8 text-gray-400" />
          )}
        </div>
      </div>
      
      {/* Drag handle - always visible when editing - positioned relative to outer wrapper */}
      {isEditing && (
        <div
          {...attributes}
          {...listeners}
          data-drag-handle
          className="absolute top-0 left-0 z-20 w-6 h-6 bg-gray-800/70 hover:bg-gray-800 flex items-center justify-center cursor-grab active:cursor-grabbing rounded-br-lg pointer-events-auto"
          title="Drag to reorder"
          style={{ touchAction: 'none' }}
          onClick={(e) => {
            e.stopPropagation()
          }}
          onDragStart={(e) => {
            // Prevent HTML5 drag when using drag handle for reordering
            // @dnd-kit will handle the drag
            e.preventDefault()
            isHtml5DragRef.current = false
          }}
        >
          <GripVertical className="h-3 w-3 text-white" />
        </div>
      )}
      
      {/* Remove/Deselect button - behavior changes based on refinement mode and selection state */}
      {isEditing && (
        <button
          data-remove-button
          onClick={(e) => {
            e.stopPropagation()
            e.preventDefault()
            // In refinement mode, if image is selected, deselect it instead of removing
            if (isImageRefinementMode && isImage && isSelectedForRefinement && onDeselectForRefinement) {
              onDeselectForRefinement()
            } else if (onRemove) {
              onRemove()
            }
          }}
          className={cn(
            "absolute -top-2 -right-2 w-6 h-6 text-white rounded-full flex items-center justify-center shadow-lg z-10 transition-opacity",
            isImageRefinementMode && isImage && isSelectedForRefinement
              ? "bg-blue-500 dark:bg-blue-600 opacity-100" // Always visible when selected in refinement mode
              : "bg-red-500 opacity-0 group-hover:opacity-100" // Show on hover otherwise
          )}
          title={isImageRefinementMode && isImage && isSelectedForRefinement ? "Deselect image" : "Remove image"}
        >
          <XIcon className="h-4 w-4" />
        </button>
      )}
      
      {/* Preview button - show in image refinement mode for images - positioned next to remove button on its left */}
      {isImageRefinementMode && isImage && onClick && (
        <button
          data-preview-button
          onClick={(e) => {
            e.stopPropagation()
            e.preventDefault()
            onClick()
          }}
          className="absolute -top-2 right-4 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg z-10"
          title="Preview image"
        >
          <Eye className="h-4 w-4" />
        </button>
      )}
      
    </div>
  )
}

