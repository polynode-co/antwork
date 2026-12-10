'use client'

import { isStorageDownloadUrl } from '@/lib/media/storage-origin'
import React, { useState, useRef, useEffect, useMemo } from 'react'
import Image from 'next/image'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'
import { getMockContent } from './mock-content'
import { MockControl } from './mock-control'
import { 
  Play, 
  ThumbsUp, 
  ThumbsDown, 
  MessageSquare, 
  Share2, 
  MoreVertical,
  Search,
  Repeat2
} from 'lucide-react'

interface YouTubePreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}


export const YouTubePreview = React.memo(function YouTubePreview({ post, account, mediaTypes }: YouTubePreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)

  const mockContent = useMemo(() => getMockContent('youtube'), [])
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = useMemo(() => post.content?.mediaUrls || [], [post.content?.mediaUrls])
  const userName = account.accountName
  const userAvatar = account.profileImageUrl

  // Use mock video if no media is provided
  const mockVideoUrl = useMemo(() => 'videoUrl' in mockContent ? mockContent.videoUrl : undefined, [mockContent])
  const effectiveMediaUrls = useMemo(() => {
    const hasUserMedia = mediaUrls.length > 0
    return hasUserMedia ? mediaUrls : (mockVideoUrl ? [mockVideoUrl] : [])
  }, [mediaUrls, mockVideoUrl])

  const { videoUrls, videoSignedUrls, videoLoadingStates, imageUrls, isVideo } = useVideoHandling(effectiveMediaUrls, mediaTypes)
  
  // For YouTube, prioritize video content, but also handle images
  const hasVideos = videoUrls.length > 0
  const hasImages = imageUrls.length > 0 && !hasVideos
  
  // Get the first media item (video or image)
  const firstMedia = hasVideos ? videoUrls[0] : (hasImages ? imageUrls[0] : effectiveMediaUrls[0])
  const isVideoContent = hasVideos || (firstMedia ? isVideo(firstMedia) : false)
  
  // Get video URL - use signed URL if available, otherwise use original URL
  const getVideoUrl = () => {
    if (!firstMedia || !isVideoContent) return ''
    
    // For blob URLs, use them directly (they should be valid)
    const isBlobUrl = firstMedia.startsWith('blob:')
    if (isBlobUrl) {
      return firstMedia
    }
    
    // Check if we have a signed URL for this video
    const signedUrl = videoSignedUrls.get(firstMedia)
    if (signedUrl) {
      return signedUrl
    }
    
    // If it's a Firebase Storage URL and we're still loading, wait for signed URL
    const isFirebaseStorageUrl = isStorageDownloadUrl(firstMedia)
    const mediaIsLoading = videoLoadingStates.get(firstMedia) ?? false
    
    if (isFirebaseStorageUrl && mediaIsLoading) {
      // Still loading signed URL, return empty to show loading state
      return ''
    }
    
    // For other public URLs or Firebase Storage URLs that failed to get signed URL,
    // use the original URL directly
    return firstMedia
  }
  
  const videoUrl = getVideoUrl()
  const isLoading = firstMedia && isVideoContent ? (videoLoadingStates.get(firstMedia) ?? false) : false

  const handleVideoClick = () => {
    if (!videoRef.current) return
    
    if (isPlaying) {
      videoRef.current.pause()
      setIsPlaying(false)
    } else {
      // error-reporting: log-only — browsers block autoplay without a user gesture;
      // the poster frame stays visible
      videoRef.current.play().catch(err => {
        console.error('Error playing video:', err)
      })
      setIsPlaying(true)
    }
  }

  const handleVideoPlay = () => setIsPlaying(true)
  const handleVideoPause = () => setIsPlaying(false)

  // Debug logging
  useEffect(() => {
    console.log('YouTube Preview Debug:', {
      mediaUrls,
      effectiveMediaUrls,
      mediaTypes: mediaTypes ? Array.from(mediaTypes.entries()) : 'undefined',
      videoUrls,
      imageUrls,
      firstMedia,
      isVideoContent,
      videoUrl,
      isLoading,
      hasVideos,
      hasImages,
      videoSignedUrlsSize: videoSignedUrls.size,
      videoSignedUrlsEntries: Array.from(videoSignedUrls.entries())
    })
  }, [mediaUrls, effectiveMediaUrls, mediaTypes, videoUrls, imageUrls, firstMedia, isVideoContent, videoUrl, isLoading, hasVideos, hasImages, videoSignedUrls])

  return (
    <div className="w-full h-full flex flex-col absolute inset-0 overflow-hidden bg-black">
      {/* Video/Image Background - fills entire container */}
      {firstMedia ? (
        isVideoContent ? (
          <div 
            className="absolute inset-0 cursor-pointer z-0"
            onClick={handleVideoClick}
          >
            {isLoading && !videoUrl ? (
              <div className="w-full h-full flex items-center justify-center">
                <div className="text-sm text-gray-400">Loading video...</div>
              </div>
            ) : videoUrl ? (
              <>
                <video
                  key={videoUrl}
                  ref={videoRef}
                  src={videoUrl}
                  className="w-full h-full object-cover pointer-events-none"
                  style={{ display: 'block', width: '100%', height: '100%' }}
                  preload="auto"
                  playsInline
                  loop
                  muted
                  autoPlay
                  crossOrigin={videoUrl.startsWith('blob:') || !isStorageDownloadUrl(videoUrl) ? 'anonymous' : undefined}
                  onPlay={handleVideoPlay}
                  onPause={handleVideoPause}
                  onError={(e) => {
                    const target = e.target as HTMLVideoElement
                    console.error('YouTube video error:', {
                      error: target.error,
                      errorCode: target.error?.code,
                      errorMessage: target.error?.message,
                      networkState: target.networkState,
                      readyState: target.readyState,
                      videoUrl,
                      firstMedia,
                      hasVideos,
                      videoUrls,
                      videoSignedUrls: Array.from(videoSignedUrls.entries()),
                      isBlobUrl: videoUrl.startsWith('blob:'),
                      isFirebaseUrl: isStorageDownloadUrl(videoUrl)
                    })
                  }}
                  onLoadedData={() => {
                    console.log('YouTube video loaded successfully:', videoUrl)
                    // Auto-play when loaded
                    if (videoRef.current && !isPlaying) {
                      // error-reporting: log-only — browsers block autoplay without
                      // a user gesture; the poster frame stays visible
                      videoRef.current.play().catch(err => {
                        console.log('Autoplay prevented:', err)
                      })
                    }
                  }}
                  onLoadStart={() => {
                    console.log('YouTube video load started:', videoUrl)
                  }}
                  onCanPlay={() => {
                    console.log('YouTube video can play:', videoUrl)
                    // Auto-play when can play
                    if (videoRef.current && !isPlaying) {
                      // error-reporting: log-only — browsers block autoplay without
                      // a user gesture; the poster frame stays visible
                      videoRef.current.play().catch(err => {
                        console.log('Autoplay prevented:', err)
                      })
                    }
                  }}
                  onLoadedMetadata={() => {
                    console.log('YouTube video metadata loaded:', videoUrl)
                  }}
                />
                {!isPlaying && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
                    <Play className="w-16 h-16 text-white fill-white opacity-80" />
                  </div>
                )}
              </>
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <div className="text-sm text-gray-400">Video URL not available</div>
              </div>
            )}
          </div>
        ) : (
          <div className="absolute inset-0 z-0">
            <Image
              src={firstMedia}
              alt="Post content"
              fill
              className="object-cover"
              sizes="400px"
            />
          </div>
        )
      ) : (
        <div className="absolute inset-0 flex items-center justify-center z-0">
          <div className="bg-gradient-to-br from-red-900 via-red-700 to-red-500 w-full h-full flex items-center justify-center">
            <Play className="w-24 h-24 text-white opacity-30" />
          </div>
        </div>
      )}

      {/* Top bar with search and menu */}
      <div className="absolute top-12 left-0 right-0 flex items-center justify-end gap-4 p-4 z-10 bg-transparent" style={{ backgroundColor: 'transparent' }}>
        <MockControl className="text-white hover:text-gray-300 bg-transparent" style={{ backgroundColor: 'transparent' }}>
          <Search className="w-6 h-6" />
        </MockControl>
        <MockControl className="text-white hover:text-gray-300 bg-transparent" style={{ backgroundColor: 'transparent' }}>
          <MoreVertical className="w-6 h-6" />
        </MockControl>
      </div>

      {/* Right side action buttons */}
      <div className="absolute right-3 bottom-24 flex flex-col items-center gap-5 z-10">
        {/* Like button */}
        <div className="flex flex-col items-center gap-1">
          <MockControl className="text-white hover:text-gray-300">
            <ThumbsUp className="w-7 h-7" />
          </MockControl>
          <span className="text-white text-xs font-semibold">25K</span>
        </div>

        {/* Dislike button */}
        <div className="flex flex-col items-center gap-1">
          <MockControl className="text-white hover:text-gray-300">
            <ThumbsDown className="w-7 h-7" />
          </MockControl>
          <span className="text-white text-xs font-semibold">Dislike</span>
        </div>

        {/* Comment button */}
        <div className="flex flex-col items-center gap-1">
          <MockControl className="text-white hover:text-gray-300">
            <MessageSquare className="w-7 h-7" />
          </MockControl>
          <span className="text-white text-xs font-semibold">67</span>
        </div>

        {/* Share button */}
        <div className="flex flex-col items-center gap-1">
          <MockControl className="text-white hover:text-gray-300">
            <Share2 className="w-7 h-7" />
          </MockControl>
          <span className="text-white text-xs font-semibold">Share</span>
        </div>

        {/* Remix button */}
        <div className="flex flex-col items-center gap-1">
          <MockControl className="text-white hover:text-gray-300">
            <Repeat2 className="w-7 h-7" />
          </MockControl>
          <span className="text-white text-xs font-semibold">Remix</span>
        </div>

        {/* Profile picture */}
        <div className="flex flex-col items-center gap-1">
          <Avatar className="w-10 h-10 rounded-lg border-2 border-white/50">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-red-600 text-white rounded-lg text-sm">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
        </div>
      </div>

      {/* Bottom overlay with user info and caption */}
      <div className="absolute bottom-10 left-0 right-0 p-4 z-10">
        <div className="flex items-end gap-3 mb-2">
          <div className="flex-1">
            {/* User info */}
            <div className="flex items-center gap-3 mb-2">
              <Avatar className="w-10 h-10 border-2 border-white">
                <AvatarImage src={userAvatar} />
                <AvatarFallback className="bg-red-600 text-white">
                  {userName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <span className="text-white font-semibold">@{userName}</span>
            </div>

            {/* Caption */}
            <p className="text-white text-sm line-clamp-2 mb-2">
              {displayContent}
            </p>
          </div>
        </div>
      </div>

      {/* Bottom navigation bar */}
      <div className="absolute bottom-0 left-0 right-0 bg-black/90 backdrop-blur-sm z-20">
        <div className="flex items-center justify-around py-2">
          <MockControl className="flex flex-col items-center gap-1 text-white/60 hover:text-white">
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
            <span className="text-[10px]">Home</span>
          </MockControl>
          <MockControl className="flex flex-col items-center gap-1 text-white">
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10 3v18M14 3v18M3 8h18M3 16h18" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
            <span className="text-[10px] font-semibold">Shorts</span>
          </MockControl>
          <MockControl className="flex flex-col items-center">
            <div className="w-10 h-6 bg-white rounded-sm flex items-center justify-center">
              <span className="text-black text-2xl font-light">+</span>
            </div>
          </MockControl>
          <MockControl className="flex flex-col items-center gap-1 text-white/60 hover:text-white relative">
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="2" y="7" width="20" height="15" rx="2" />
              <path d="M16 3v4M8 3v4M2 11h20" />
            </svg>
            <span className="text-[10px]">Subscriptions</span>
            <div className="absolute top-0 right-0 w-2 h-2 bg-red-600 rounded-full"></div>
          </MockControl>
          <MockControl className="flex flex-col items-center gap-1 text-white/60 hover:text-white">
            <Avatar className="w-6 h-6">
              <AvatarImage src={userAvatar} />
              <AvatarFallback className="bg-red-600 text-white text-xs">
                {userName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="text-[10px]">You</span>
          </MockControl>
        </div>
      </div>
    </div>
  )
})
