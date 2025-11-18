'use client'

import React, { useState, useEffect, useRef } from 'react'
import Image from 'next/image'
import { Heart, MessageCircle, Send, Bookmark, Play, MoreHorizontal } from 'lucide-react'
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
import { MobilePhoneFrame } from './mobile-phone-frame'
import { XPreview } from './x-preview'
import { LinkedInPreview } from './linkedin-preview'
import { FacebookPreview } from './facebook-preview'
import { ThreadsPreview } from './threads-preview'
import { RedditPreview } from './reddit-preview'
import { YouTubePreview } from './youtube-preview'
import { PinterestPreview } from './pinterest-preview'
import { TikTokPreview } from './tiktok-preview'
import { GenericPreview } from './generic-preview'
import { getMockContent, MOCK_FEED_POSTS, getAvatarColor } from './mock-content'

interface InstagramPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
  selectedAccounts?: SocialAccount[]
  onPlatformChange?: (account: SocialAccount) => void
  toggleTheme?: () => void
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

export function InstagramPreview({ 
  post, 
  account, 
  mediaTypes, 
  theme: themeProp = 'light',
  selectedAccounts = [],
  onPlatformChange,
  toggleTheme: toggleThemeProp
}: InstagramPreviewProps) {
  const [currentPlatformAccount, setCurrentPlatformAccount] = useState<SocialAccount>(account)
  const [theme, setTheme] = useState<'light' | 'dark'>(themeProp)
  
  // Update current platform when account prop changes
  useEffect(() => {
    setCurrentPlatformAccount(account)
  }, [account])

  // Update theme when themeProp changes
  useEffect(() => {
    setTheme(themeProp)
  }, [themeProp])

  // Use mock content if post content is empty
  const mockContent = getMockContent(currentPlatformAccount.platform)
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = post.content?.mediaUrls || []
  const userName = currentPlatformAccount.accountName
  const userAvatar = currentPlatformAccount.profileImageUrl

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

  const handlePlatformChange = (clickedAccount: SocialAccount) => {
    setCurrentPlatformAccount(clickedAccount)
    if (onPlatformChange) {
      onPlatformChange(clickedAccount)
    }
  }

  const handleToggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light')
    if (toggleThemeProp) {
      toggleThemeProp()
    }
  }

  // Render platform preview based on current platform
  const renderPlatformContent = () => {
    switch (currentPlatformAccount.platform) {
      case 'x':
        return <XPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'linkedin':
        return <LinkedInPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'facebook':
        return <FacebookPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'threads':
        return <ThreadsPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'reddit':
        return <RedditPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'youtube':
        return <YouTubePreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'pinterest':
        return <PinterestPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'tiktok':
        return <TikTokPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'instagram':
        // Render Instagram content - User's post + Mock post for feed context
        return (
          <>
            {/* User's Post */}
            <div className={`${isDark ? 'bg-black border-gray-700' : 'bg-white border-gray-300'} border-t border-b overflow-hidden`}>
              {/* Header */}
              <div className={`px-3 py-2 flex items-center justify-between ${isDark ? 'bg-black' : 'bg-white'}`}>
                <div className="flex items-center gap-2.5">
                  {userAvatar ? (
                    <div className="relative w-8 h-8 rounded-full overflow-hidden flex-shrink-0">
                      <Image
                        src={userAvatar}
                        alt={userName}
                        fill
                        className="object-cover"
                        sizes="32px"
                      />
                    </div>
                  ) : (
                    <div className={`w-8 h-8 rounded-full bg-gradient-to-br from-purple-600 to-pink-600 flex items-center justify-center flex-shrink-0`}>
                      <span className="text-white text-xs font-semibold">{userName.charAt(0).toUpperCase()}</span>
                    </div>
                  )}
                  <div className="flex flex-col">
                    <span className={`text-xs font-semibold leading-tight ${isDark ? 'text-white' : 'text-black'}`}>{userName}</span>
                    {currentPlatformAccount.accountHandle && (
                      <span className={`text-[10px] leading-tight ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                        {currentPlatformAccount.accountHandle}
                      </span>
                    )}
                  </div>
                </div>
                <button className={`${isDark ? 'text-white' : 'text-black'}`}>
                  <MoreHorizontal className="w-5 h-5" />
                </button>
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
                <div className={`text-xs ${isDark ? 'text-white' : 'text-black'}`}>
                  <span className="font-semibold">{userName}</span>{' '}
                  <span>{renderTextWithLinks(displayContent, isDark)}</span>
                </div>

                {/* Comments */}
                <button className={`text-xs mt-0.5 ${isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-500 hover:text-gray-700'}`}>
                  View all 0 comments
                </button>
              </div>
            </div>

            {/* Mock Feed Posts */}
            {MOCK_FEED_POSTS.map((mockPost, index) => (
              <div key={index} className={`${isDark ? 'bg-black border-gray-700' : 'bg-white border-gray-300'} border-b overflow-hidden`}>
                {/* Header */}
                <div className={`px-3 py-2 flex items-center gap-2 ${isDark ? 'bg-black' : 'bg-white'}`}>
                  <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center`}>
                    <span className="text-white text-xs font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
                  </div>
                  <span className={`text-xs font-semibold ${isDark ? 'text-white' : 'text-black'}`}>{mockPost.username}</span>
                </div>
                
                {/* Media */}
                {mockPost.imageUrl && (
                  <div className="relative w-full aspect-square bg-gray-100">
                    <Image
                      src={mockPost.imageUrl}
                      alt=""
                      fill
                      className="object-cover"
                      sizes="375px"
                    />
                  </div>
                )}
                {mockPost.videoUrl && (
                  <div className="relative w-full aspect-square bg-gray-100">
                    <video
                      src={mockPost.videoUrl}
                      className="w-full h-full object-cover"
                      loop
                      muted
                      playsInline
                    />
                  </div>
                )}
                
                {/* Actions & Caption */}
                <div className={`px-3 py-2 ${isDark ? 'bg-black' : 'bg-white'}`}>
                  <div className="flex items-center gap-3 mb-2">
                    <button className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                      <Heart className="w-6 h-6" />
                    </button>
                    <button className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                      <MessageCircle className="w-6 h-6" />
                    </button>
                    <button className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                      <Send className="w-6 h-6" />
                    </button>
                  </div>
                  <div className={`text-xs ${isDark ? 'text-white' : 'text-black'}`}>
                    <span className="font-semibold">{mockPost.username}</span>{' '}
                    <span>{mockPost.text}</span>
                  </div>
                  <div className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'} mt-1`}>
                    {mockPost.time}
                  </div>
                </div>
              </div>
            ))}
          </>
        )
      default:
        return <GenericPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
    }
  }

  return (
    <MobilePhoneFrame
      theme={theme}
      toggleTheme={handleToggleTheme}
      selectedAccounts={selectedAccounts}
      currentAccount={currentPlatformAccount}
      onPlatformChange={handlePlatformChange}
    >
      {renderPlatformContent()}
    </MobilePhoneFrame>
  )
}

