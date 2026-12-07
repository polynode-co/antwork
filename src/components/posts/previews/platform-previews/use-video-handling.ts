'use client'

import { isStorageDownloadUrl } from '@/lib/media/storage-origin'
import { useState, useEffect } from 'react'
import { detectMediaTypeFromPath } from '@/lib/platforms/client'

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
            // error-reporting: log-only — probing a blob URL's media type; the
            // 'other' default below renders a generic preview.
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
      if (type && type !== 'other') {
        // If we have type info and it's not video, it's definitely not a video
        return false
      }
    }
    
    // For blob URLs, check our cached type
    if (url.startsWith('blob:')) {
      const cachedType = blobUrlTypes.get(url)
      if (cachedType === 'video') {
        return true
      }
      // If we have cached type and it's not video, return false
      if (cachedType && cachedType !== 'other') {
        return false
      }
      // If no cached type yet, continue to detection below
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
    const urlLower = url.toLowerCase()
    const hasVideoMimeType = urlLower.includes('video/') || 
                              urlLower.includes('contenttype=video') ||
                              urlLower.includes('contenttype%3dvideo') // URL encoded
    
    if (hasVideoMimeType) {
      return true
    }
    
    // Additional check: Look for video file extensions in the path even if not at the end
    // Some Firebase Storage URLs might have the extension in the middle of the path
    const videoExtensions = ['.mp4', '.mov', '.avi', '.wmv', '.flv', '.webm', '.mkv', '.m4v', '.3gp']
    const hasVideoExtension = videoExtensions.some(ext => path.toLowerCase().includes(ext))
    
    return hasVideoExtension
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

      // Get auth token for API calls
      const { getAuth } = await import('firebase/auth')
      const auth = getAuth()
      const token = await auth.currentUser?.getIdToken()

      for (const url of videoUrls) {
        // Only fetch signed URLs for Firebase Storage URLs (not blob URLs)
        if (isStorageDownloadUrl(url)) {
          loadingStates.set(url, true)
          try {
            const response = await fetch(`/api/media/signed-url?url=${encodeURIComponent(url)}`, {
              headers: {
                'Authorization': `Bearer ${token}`,
              },
            })
            if (response.ok) {
              const data = await response.json()
              // Check if we got a real signed URL or if it's just the original URL
              if (data.signedUrl && data.signedUrl !== url && !data.isOriginalUrl) {
                newSignedUrls.set(url, data.signedUrl)
              } else {
                // If signed URL API returned original URL (can't sign), use proxy endpoint instead
                // This avoids CORS issues with Firebase Storage URLs
                const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`
                newSignedUrls.set(url, proxyUrl)
              }
            } else {
              console.warn('Failed to get signed URL for:', url)
              // Use proxy endpoint as fallback to avoid CORS issues
              const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`
              newSignedUrls.set(url, proxyUrl)
            }
          } catch (error) {
            // error-reporting: log-only — falls back to the image proxy on the
            // next line, which is the CORS-safe path and renders identically.
            console.error('Error fetching signed URL:', error)
            // Use proxy endpoint as fallback to avoid CORS issues
            const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`
            newSignedUrls.set(url, proxyUrl)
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
    } else {
      // Clear signed URLs if no videos
      setVideoSignedUrls(new Map())
      setVideoLoadingStates(new Map())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoUrls.join(',')]) // Use join to create a stable dependency string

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

