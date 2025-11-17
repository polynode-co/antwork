'use client'

import React, { useState, useEffect, useRef } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import Image from 'next/image'
import { Heart, MessageCircle, Send, Bookmark, MoreHorizontal, Play } from 'lucide-react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from '@/components/ui/carousel'

interface InstagramPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

interface VideoItemProps {
  url: string
  isVideo: boolean
  videoUrl: string
  isLoading: boolean
}

function VideoItem({ url, isVideo, videoUrl, isLoading }: VideoItemProps) {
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

  if (isVideo) {
    return (
      <div 
        className="relative bg-black aspect-square cursor-pointer"
        onClick={handleVideoClick}
      >
        {isLoading ? (
          <div className="w-full h-full flex items-center justify-center">
            <div className="text-sm text-gray-400">Loading video...</div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              src={videoUrl}
              className="w-full h-full object-contain"
              preload="metadata"
              playsInline
              muted
              onPlay={handleVideoPlay}
              onPause={handleVideoPause}
              onEnded={handleVideoEnded}
            />
            {/* Play button icon when paused */}
            {!isPlaying && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <Play className="w-12 h-12 text-white fill-white" />
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  return (
    <div className="relative bg-black aspect-square">
      <Image
        src={url}
        alt={`Post media`}
        fill
        className="object-contain"
        sizes="(max-width: 600px) 500px, 500px"
      />
    </div>
  )
}

export function InstagramPreview({ post, account, mediaTypes, theme = 'light' }: InstagramPreviewProps) {
  const displayContent = post.content?.text || ''
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userAvatar = account.profileImageUrl

  const { videoSignedUrls, videoLoadingStates, isVideo } = useVideoHandling(mediaUrls, mediaTypes)
  
  // Use original mediaUrls array to preserve insertion order (left to right)
  const allMediaUrls = mediaUrls
  const hasMedia = allMediaUrls.length > 0
  const [api, setApi] = useState<CarouselApi>()
  const [current, setCurrent] = useState(0)

  useEffect(() => {
    if (!api) {
      return
    }

    setCurrent(api.selectedScrollSnap() + 1)

    api.on('select', () => {
      setCurrent(api.selectedScrollSnap() + 1)
    })
  }, [api])

  const isDark = theme === 'dark'

  return (
    <div className={`${isDark ? 'bg-black border-gray-700' : 'bg-white border-gray-300'} border rounded-lg overflow-hidden max-w-sm mx-auto`}>
      {/* Header */}
      <div className={`px-3 py-2 flex items-center justify-between ${isDark ? 'bg-black' : 'bg-white'}`}>
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <Avatar className="w-7 h-7 flex-shrink-0">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className={`${isDark ? 'bg-gray-800 text-white' : 'bg-gray-200 text-gray-700'}`}>
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className={`font-semibold text-xs ${isDark ? 'text-white' : 'text-black'}`}>
              {userName}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {hasMedia && allMediaUrls.length > 1 && (
            <span className={`text-xs font-medium ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
              {current}/{allMediaUrls.length}
            </span>
          )}
          <button className={`p-0.5 ${isDark ? 'text-gray-300 hover:text-white' : 'text-gray-700 hover:text-black'}`}>
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Media Carousel */}
      {hasMedia && (
        <div className="relative bg-black">
          <Carousel setApi={setApi} className="w-full">
            <CarouselContent className="ml-0">
              {allMediaUrls.map((url, index) => {
                const isVideoUrl = isVideo(url)
                const videoUrl = videoSignedUrls.get(url) || url
                const isLoading = videoLoadingStates.get(url) ?? false

                return (
                  <CarouselItem key={index} className="basis-full pl-0">
                    <VideoItem
                      url={url}
                      isVideo={isVideoUrl}
                      videoUrl={videoUrl}
                      isLoading={isLoading}
                    />
                  </CarouselItem>
                )
              })}
            </CarouselContent>
            {allMediaUrls.length > 1 && (
              <>
                <CarouselPrevious 
                  className="absolute left-1 top-1/2 -translate-y-1/2 bg-white/80 hover:bg-white border-gray-300 h-6 w-6 rounded-full"
                  variant="outline"
                  size="icon"
                />
                <CarouselNext 
                  className="absolute right-1 top-1/2 -translate-y-1/2 bg-white/80 hover:bg-white border-gray-300 h-6 w-6 rounded-full"
                  variant="outline"
                  size="icon"
                />
              </>
            )}
          </Carousel>

          {/* Carousel Dots Indicator */}
          {allMediaUrls.length > 1 && (
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1 z-10">
              {allMediaUrls.map((_, index) => (
                <button
                  key={index}
                  className={`h-1 rounded-full transition-all ${
                    index + 1 === current
                      ? 'bg-white w-4'
                      : 'bg-white/50 w-1'
                  }`}
                  onClick={() => api?.scrollTo(index)}
                  aria-label={`Go to slide ${index + 1}`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Action Icons */}
      <div className={`px-3 py-1.5 ${isDark ? 'bg-black' : 'bg-white'}`}>
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-3">
            <button className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
              <Heart className="w-5 h-5" />
            </button>
            <button className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
              <MessageCircle className="w-5 h-5" />
            </button>
            <button className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
              <Send className="w-5 h-5" />
            </button>
          </div>
          <button className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
            <Bookmark className="w-5 h-5" />
          </button>
        </div>

        {/* Likes count */}
        <div className={`text-xs font-semibold mb-1 ${isDark ? 'text-white' : 'text-black'}`}>
          0 likes
        </div>

        {/* Caption */}
        {displayContent && (
          <div className={`text-xs ${isDark ? 'text-white' : 'text-black'}`}>
            <span className="font-semibold">{userName}</span>{' '}
            <span>{renderTextWithLinks(displayContent, isDark)}</span>
          </div>
        )}

        {/* Comments */}
        <button className={`text-xs mt-0.5 ${isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-500 hover:text-gray-700'}`}>
          View all 0 comments
        </button>
      </div>
    </div>
  )
}

