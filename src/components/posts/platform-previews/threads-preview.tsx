'use client'

import React, { useRef, useState } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Heart, MessageCircle, Repeat2, Send, MoreHorizontal, VolumeX, Play } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'
import { useVideoHandling } from './use-video-handling'

interface ThreadsPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

interface VideoThumbnailProps {
  url: string
  videoUrl: string | null
  isVideo: boolean
  isLoading: boolean
  isSingleItem: boolean
}

function VideoThumbnail({ url, videoUrl, isVideo, isLoading, isSingleItem }: VideoThumbnailProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)

  const handleVideoClick = () => {
    if (!videoRef.current) return
    
    if (isPlaying) {
      videoRef.current.pause()
      setIsPlaying(false)
    } else {
      videoRef.current.play()
      setIsPlaying(true)
    }
  }

  const handleVideoPlay = () => {
    setIsPlaying(true)
  }

  const handleVideoPause = () => {
    setIsPlaying(false)
  }

  const handleVideoEnded = () => {
    setIsPlaying(false)
    if (videoRef.current) {
      videoRef.current.currentTime = 0
    }
  }

  const containerClass = isSingleItem
    ? "relative w-full max-w-[500px] rounded-lg overflow-hidden bg-gray-800"
    : "relative flex-shrink-0 w-[200px] h-[200px] rounded-lg overflow-hidden bg-gray-800"

  if (isVideo) {
    return (
      <div 
        className={`${containerClass} cursor-pointer group ${isSingleItem ? 'aspect-video' : ''}`}
        onClick={handleVideoClick}
      >
        {isLoading ? (
          <div className="w-full h-full flex items-center justify-center">
            <div className="text-sm text-gray-400">Loading...</div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              src={videoUrl || ''}
              className="w-full h-full object-cover"
              preload="metadata"
              playsInline
              muted
              onPlay={handleVideoPlay}
              onPause={handleVideoPause}
              onEnded={handleVideoEnded}
              onError={(e) => {
                console.error('Video load error:', e, videoUrl)
              }}
            />
            {/* Play button overlay when paused */}
            {!isPlaying && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                <div className="bg-black/50 rounded-full p-3">
                  <Play className="w-6 h-6 text-white fill-white" />
                </div>
              </div>
            )}
            {/* Muted video indicator */}
            <div className="absolute bottom-2 right-2 bg-gray-900/70 rounded-full p-1.5">
              <VolumeX className="w-4 h-4 text-white" />
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className={`${containerClass} ${isSingleItem ? 'aspect-video' : ''}`}>
      <Image
        src={url}
        alt=""
        fill
        className="object-cover"
        sizes={isSingleItem ? "(max-width: 600px) 100vw, 500px" : "200px"}
      />
    </div>
  )
}

export function ThreadsPreview({ post, account, mediaTypes, theme = 'light' }: ThreadsPreviewProps) {
  const displayContent = post.content?.text || ''
  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  const hasVideos = videoUrls.length > 0
  
  // Combine all media for carousel display - prioritize videos, but show all if mixed
  const allMedia = hasVideos ? videoUrls : imageUrls
  
  const isDark = theme === 'dark'

  return (
    <div className={`${isDark ? 'bg-[#1a1a1a] border-gray-700' : 'bg-white border-gray-300'} border rounded-lg p-4`}>
      <div className="flex items-start gap-3">
        {/* Avatar */}
        <Avatar className="w-10 h-10 flex-shrink-0">
          <AvatarImage src={userAvatar} />
          <AvatarFallback className="bg-gray-600 text-white">
            {userName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        
        {/* Content area - username, text, media aligned vertically */}
        <div className="flex-1 min-w-0">
          {/* Username row */}
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <span className={`font-bold text-base ${isDark ? 'text-white' : 'text-gray-900'}`}>{userName}</span>
              <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>1m</span>
            </div>
            <button className={isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-500 hover:text-gray-700'}>
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>

          {/* Post text content */}
          {displayContent && (
            <div className="mb-3">
              <p className={`whitespace-pre-wrap break-words text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>
                {renderBoldText(displayContent)}
              </p>
            </div>
          )}
          
          {/* Media carousel */}
          {hasMedia && allMedia.length > 0 && (
            <div className={`mb-3 ${allMedia.length > 1 ? 'flex gap-2 overflow-x-auto scrollbar-hide' : ''}`}>
              {allMedia.map((url, index) => {
                const isVideoMedia = hasVideos && videoUrls.includes(url)
                const videoUrl = isVideoMedia ? (videoSignedUrls.get(url) || url) : null
                const isLoading = isVideoMedia ? (videoLoadingStates.get(url) ?? false) : false
                const isSingleItem = allMedia.length === 1
                
                return (
                  <VideoThumbnail
                    key={`media-${index}`}
                    url={url}
                    videoUrl={videoUrl}
                    isVideo={isVideoMedia}
                    isLoading={isLoading}
                    isSingleItem={isSingleItem}
                  />
                )
              })}
            </div>
          )}

          {/* Interaction icons */}
          <div className={`flex items-center gap-6 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            <button className={isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}>
              <Heart className="w-5 h-5 stroke-2" />
            </button>
            <button className={isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}>
              <MessageCircle className="w-5 h-5 stroke-2" />
            </button>
            <button className={isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}>
              <Repeat2 className="w-5 h-5 stroke-2" />
            </button>
            <button className={isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}>
              <Send className="w-5 h-5 stroke-2" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

