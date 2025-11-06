'use client'

import { useState, useEffect } from 'react'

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
    
    // Check file extension in URL - try multiple patterns
    const videoExtensions = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i
    
    // Extract path from Firebase Storage URL if needed
    // Firebase Storage URLs have format: .../o/path%2Fto%2Ffile.mp4?alt=media&token=...
    const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
    const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
    
    // Check the decoded path
    const isVideoByExtension = videoExtensions.test(path)
    
    // Also check the original URL in case path extraction fails
    const isVideoInUrl = videoExtensions.test(url)
    
    // Check for video MIME type indicators
    const hasVideoMimeType = url.toLowerCase().includes('video/') || 
                              url.toLowerCase().includes('contenttype=video')
    
    return isVideoByExtension || isVideoInUrl || hasVideoMimeType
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

