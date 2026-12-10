'use client'

import { isStorageDownloadUrl } from '@/lib/media/storage-origin'
import React, { useState, useRef, useEffect, useMemo } from 'react'
import Image from 'next/image'
import { Heart, MessageCircle, Bookmark, Share2, Play, Search, Plus, Home, Users, MessageSquare, User } from 'lucide-react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'
import { getMockContent, getAvatarColor } from './mock-content'
import { MockControl } from './mock-control'

interface TikTokPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export const TikTokPreview = React.memo(function TikTokPreview({ post, account, mediaTypes }: TikTokPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)

  // Use mock content if post content is empty
  const mockContent = useMemo(() => getMockContent('tiktok'), [])
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = useMemo(() => post.content?.mediaUrls || [], [post.content?.mediaUrls])
  const userName = account.accountName || 'user'
  const userAvatar = account.profileImageUrl
  const userHandle = account.accountHandle || `@${userName.toLowerCase().replace(/\s+/g, '')}`

  // Use mock video if no media is provided
  const mockVideoUrl = useMemo(() => 'videoUrl' in mockContent ? mockContent.videoUrl : undefined, [mockContent])
  const effectiveMediaUrls = useMemo(() => {
    const hasUserMedia = mediaUrls.length > 0
    return hasUserMedia ? mediaUrls : (mockVideoUrl ? [mockVideoUrl] : [])
  }, [mediaUrls, mockVideoUrl])

  const { videoSignedUrls, videoLoadingStates, isVideo, videoUrls, imageUrls } = useVideoHandling(effectiveMediaUrls, mediaTypes)
  
  // For TikTok, prioritize video content, but also handle images
  const hasVideos = videoUrls.length > 0
  const hasImages = imageUrls.length > 0 && !hasVideos
  
  // Get the first media item (video or image)
  const firstMedia = hasVideos ? videoUrls[0] : (hasImages ? imageUrls[0] : effectiveMediaUrls[0])
  const isVideoContent = hasVideos || (firstMedia ? isVideo(firstMedia) : false)
  
  // Get video URL - use signed URL if available, otherwise use original URL
  // For videos, we need to check if signed URL is ready or use original URL
  const getVideoUrl = () => {
    if (!firstMedia || !isVideoContent) return ''
    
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
    
    // For blob URLs, other public URLs, or Firebase Storage URLs that failed to get signed URL,
    // use the original URL directly
    return firstMedia
  }
  
  const videoUrl = getVideoUrl()
  const isLoading = firstMedia && isVideoContent ? (videoLoadingStates.get(firstMedia) ?? false) : false

  // Debug logging
  useEffect(() => {
    console.log('TikTok Preview Debug:', {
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

  // Track video URL changes
  useEffect(() => {
    if (videoUrl) {
      console.log('TikTok video URL changed:', videoUrl)
    }
  }, [videoUrl])

  const handleVideoClick = () => {
    console.log('TikTok video clicked, isPlaying:', isPlaying, 'videoRef.current:', !!videoRef.current)
    if (!videoRef.current) {
      console.log('Video ref is null')
      return
    }
    
    if (isPlaying) {
      console.log('Pausing video')
      videoRef.current.pause()
      setIsPlaying(false)
    } else {
      console.log('Playing video')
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
  const handleVideoEnded = () => {
    setIsPlaying(false)
    if (videoRef.current) {
      videoRef.current.currentTime = 0
    }
  }

  return (
    <div className="w-full h-full flex flex-col absolute inset-0 overflow-hidden bg-transparent" style={{ backgroundColor: 'transparent' }}>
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
                  onEnded={handleVideoEnded}
                  onError={(e) => {
                    const target = e.target as HTMLVideoElement
                    console.error('TikTok video error:', {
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
                      isFirebaseUrl: isStorageDownloadUrl(videoUrl)
                    })
                  }}
                  onLoadedData={() => {
                    console.log('TikTok video loaded successfully:', videoUrl)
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
                    console.log('TikTok video load started:', videoUrl)
                  }}
                  onCanPlay={() => {
                    console.log('TikTok video can play:', videoUrl)
                    // Auto-play when can play
                    if (videoRef.current && !isPlaying) {
                      // error-reporting: log-only — browsers block autoplay without
                      // a user gesture; the poster frame stays visible
                      videoRef.current.play().catch(err => {
                        console.log('Autoplay prevented:', err)
                      })
                    }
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
              onError={(e) => {
                console.error('TikTok image error:', e, firstMedia)
              }}
            />
          </div>
        )
      ) : (
        <div className="absolute inset-0 flex items-center justify-center z-0">
          <div className="text-gray-500 text-sm">No media</div>
        </div>
      )}

      {/* Top Navigation */}
      <div className="flex items-center justify-between px-4 py-3 mt-11 text-white relative z-10 flex-shrink-0 bg-transparent" style={{ backgroundColor: 'transparent' }}>
        <div className="flex items-center gap-6 flex-1 justify-center">
          <MockControl className="text-white/60 text-base font-medium bg-transparent" style={{ backgroundColor: 'transparent' }}>Explore</MockControl>
          <MockControl className="text-white/60 text-base font-medium bg-transparent" style={{ backgroundColor: 'transparent' }}>Following</MockControl>
          <MockControl className="text-white/60 text-base font-medium bg-transparent" style={{ backgroundColor: 'transparent' }}>Shop</MockControl>
          <MockControl className="text-white text-base font-semibold relative bg-transparent" style={{ backgroundColor: 'transparent' }}>
            For You
            <div className="absolute -bottom-1 left-0 right-0 h-0.5 bg-white"></div>
          </MockControl>
        </div>
        <MockControl className="text-white ml-3 bg-transparent" style={{ backgroundColor: 'transparent' }}>
          <Search className="w-6 h-6" />
        </MockControl>
      </div>

      {/* Video Content Area */}
      <div className="flex-1 relative overflow-hidden pointer-events-none">
        {/* Right Side Actions */}
        <div className="absolute right-3 bottom-24 flex flex-col items-center gap-5 z-20 pointer-events-auto">
          {/* Profile with Follow Button */}
          <div className="relative">
            {userAvatar ? (
              <div className="relative w-12 h-12 rounded-full overflow-hidden border-2 border-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={userAvatar}
                  alt={userName}
                  className="object-cover w-full h-full"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                />
              </div>
            ) : (
              <div className={`w-12 h-12 rounded-full bg-gradient-to-br ${getAvatarColor(userName)} flex items-center justify-center border-2 border-white`}>
                <span className="text-white text-sm font-semibold">{userName.charAt(0).toUpperCase()}</span>
              </div>
            )}
            <MockControl className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#fe2c55] flex items-center justify-center border-2 border-black">
              <Plus className="w-3 h-3 text-white" strokeWidth={3} />
            </MockControl>
          </div>

          {/* Like */}
          <MockControl className="flex flex-col items-center gap-1">
            <Heart className="w-8 h-8 text-white" strokeWidth={1.5} />
            <span className="text-white text-xs font-semibold">859K</span>
          </MockControl>

          {/* Comment */}
          <MockControl className="flex flex-col items-center gap-1">
            <MessageCircle className="w-8 h-8 text-white" strokeWidth={1.5} />
            <span className="text-white text-xs font-semibold">13.1K</span>
          </MockControl>

          {/* Bookmark */}
          <MockControl className="flex flex-col items-center gap-1">
            <Bookmark className="w-7 h-7 text-white" strokeWidth={1.5} />
            <span className="text-white text-xs font-semibold">42.6K</span>
          </MockControl>

          {/* Share */}
          <MockControl className="flex flex-col items-center gap-1">
            <Share2 className="w-7 h-7 text-white" strokeWidth={1.5} />
            <span className="text-white text-xs font-semibold">17.1K</span>
          </MockControl>
        </div>

        {/* Bottom Content Overlay */}
        <div className="absolute bottom-4 left-3 z-10 max-w-[calc(100%-120px)] pointer-events-auto">
          <div className="text-white">
            <h3 className="font-semibold text-base mb-1">{userHandle}</h3>
            <p className="text-sm leading-tight line-clamp-2">{displayContent}</p>
          </div>
        </div>
      </div>

      {/* Bottom Navigation */}
      <div className="flex items-center justify-around px-6 py-2 bg-black relative z-10">
        <MockControl className="flex flex-col items-center gap-1">
          <Home className="w-6 h-6 text-white fill-white" />
          <span className="text-white text-[10px] font-medium">Home</span>
        </MockControl>
        <MockControl className="flex flex-col items-center gap-1">
          <Users className="w-6 h-6 text-gray-400" />
          <span className="text-gray-400 text-[10px]">Friends</span>
        </MockControl>
        <MockControl className="relative">
          <div className="w-12 h-8 bg-white rounded-xl flex items-center justify-center">
            <div className="absolute left-0 w-8 h-8 bg-[#25f4ee] rounded-xl"></div>
            <div className="absolute right-0 w-8 h-8 bg-[#fe2c55] rounded-xl"></div>
            <Plus className="w-6 h-6 text-black relative z-10" strokeWidth={3} />
          </div>
        </MockControl>
        <MockControl className="flex flex-col items-center gap-1">
          <MessageSquare className="w-6 h-6 text-gray-400" />
          <span className="text-gray-400 text-[10px]">Inbox</span>
        </MockControl>
        <MockControl className="flex flex-col items-center gap-1">
          <User className="w-6 h-6 text-gray-400" />
          <span className="text-gray-400 text-[10px]">Profile</span>
        </MockControl>
      </div>

      {/* Home Indicator (iPhone style) */}
      <div className="flex justify-center py-2 bg-black relative z-10">
        <div className="w-32 h-1 bg-white rounded-full"></div>
      </div>
    </div>
  )
})
