'use client'

import { useState, useEffect } from 'react'
import { detectMediaTypeFromPath } from '@/lib/platforms/client'

export interface MediaTypes {
  [url: string]: 'image' | 'video' | 'pdf' | 'other'
}

/**
 * Hook to handle video detection and signed URL fetching for media previews
 */
export function useVideoHandling(
  mediaUrls: string[],
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
) {
  const [videoSignedUrls, setVideoSignedUrls] = useState<Map<string, string>>(new Map())
  const [videoLoadingStates, setVideoLoadingStates] = useState<Map<string, boolean>>(new Map())

  // Check if media is a PDF
  const isPdf = (url: string): boolean => {
    return url.toLowerCase().includes('.pdf') || url.toLowerCase().includes('application/pdf')
  }

  // State to cache blob URL types
  const [blobUrlTypes, setBlobUrlTypes] = useState<Map<string, 'image' | 'video' | 'pdf' | 'other'>>(new Map())

  // Check blob URL type by fetching and checking MIME type
  useEffect(() => {
    const checkBlobTypes = async () => {
      const blobUrls = mediaUrls.filter(url => url.startsWith('blob:'))
      if (blobUrls.length === 0) return

      setBlobUrlTypes(prevTypes => {
        const newTypes = new Map(prevTypes)
        const urlsToCheck = blobUrls.filter(url => !newTypes.has(url))
        
        if (urlsToCheck.length === 0) return prevTypes

        // Check each blob URL
        urlsToCheck.forEach(async (blobUrl) => {
          try {
            const response = await fetch(blobUrl)
            const blob = await response.blob()
            const mimeType = blob.type

            let detectedType: 'image' | 'video' | 'pdf' | 'other' = 'other'
            if (mimeType.startsWith('video/')) {
              detectedType = 'video'
            } else if (mimeType.startsWith('image/')) {
              detectedType = 'image'
            } else if (mimeType === 'application/pdf') {
              detectedType = 'pdf'
            }

            setBlobUrlTypes(prev => {
              const updated = new Map(prev)
              updated.set(blobUrl, detectedType)
              return updated
            })
          } catch (error) {
            console.warn('Failed to check blob URL type:', blobUrl, error)
            // Default to 'other' if we can't determine
            setBlobUrlTypes(prev => {
              const updated = new Map(prev)
              updated.set(blobUrl, 'other')
              return updated
            })
          }
        })

        return prevTypes
      })
    }

    checkBlobTypes()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaUrls.join(',')]) // Only depend on mediaUrls, not blobUrlTypes

  // Check if media is a video
  const isVideo = (url: string): boolean => {
    // First check if we have explicit type information from mediaTypes prop
    if (mediaTypes) {
      const type = mediaTypes.get(url)
      if (type === 'video') {
        return true
      }
      if (type) {
        // If we have type info and it's not video, it's definitely not a video
        return false
      }
    }
    
    // For blob URLs, check our cached type
    if (url.startsWith('blob:')) {
      const cachedType = blobUrlTypes.get(url)
      return cachedType === 'video'
    }
    
    // Extract path from Firebase Storage URL if needed
    // Firebase Storage URLs have format: .../o/path%2Fto%2Ffile.mp4?alt=media&token=...
    const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
    const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
    
    // Use centralized media type detection
    const detectedType = detectMediaTypeFromPath(path) || detectMediaTypeFromPath(url)
    if (detectedType === 'video') {
      return true
    }
    
    // Fallback: Check for video MIME type indicators in URL
    const hasVideoMimeType = url.toLowerCase().includes('video/') || 
                              url.toLowerCase().includes('contenttype=video')
    
    return hasVideoMimeType
  }

  // Categorize media URLs
  const pdfUrls = mediaUrls.filter(url => isPdf(url))
  const videoUrls = mediaUrls.filter(url => isVideo(url))
  const imageUrls = mediaUrls.filter(url => {
    const isPdfUrl = isPdf(url)
    const isVideoUrl = isVideo(url)
    return !isPdfUrl && !isVideoUrl
  })

  // Fetch signed URLs for Firebase Storage video URLs
  useEffect(() => {
    const fetchSignedUrls = async () => {
      const newSignedUrls = new Map<string, string>()
      const loadingStates = new Map<string, boolean>()
      
      for (const url of videoUrls) {
        // Only fetch signed URLs for Firebase Storage URLs (not blob URLs)
        if (url.startsWith('https://firebasestorage.googleapis.com')) {
          loadingStates.set(url, true)
          try {
            const response = await fetch(`/api/media/signed-url?url=${encodeURIComponent(url)}`)
            if (response.ok) {
              const data = await response.json()
              newSignedUrls.set(url, data.signedUrl)
            } else {
              console.warn('Failed to get signed URL for:', url)
              // For Firebase Storage URLs, if signed URL fails, still try the original URL
              // but it may have CORS issues - the video element will handle the error
              newSignedUrls.set(url, url)
            }
          } catch (error) {
            console.error('Error fetching signed URL:', error)
            // Fallback to original URL
            newSignedUrls.set(url, url)
          } finally {
            loadingStates.set(url, false)
          }
        } else {
          // For blob URLs, use them directly
          newSignedUrls.set(url, url)
          loadingStates.set(url, false)
        }
      }
      
      setVideoSignedUrls(newSignedUrls)
      setVideoLoadingStates(loadingStates)
    }
    
    if (videoUrls.length > 0) {
      fetchSignedUrls()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoUrls.length])

  return {
    isVideo,
    isPdf,
    pdfUrls,
    videoUrls,
    imageUrls,
    videoSignedUrls,
    videoLoadingStates,
  }
}

