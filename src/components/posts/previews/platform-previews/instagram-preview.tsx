'use client'

import React, { useState, useEffect, useRef } from 'react'
import Image from 'next/image'
import { Heart, MessageCircle, Send, Bookmark, Play, MoreHorizontal, Volume2, VolumeX, MapPin, Music, Users, Home, Search, PlusSquare, UserCircle } from 'lucide-react'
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
import { YouTubePreview } from './youtube-preview'
import { PinterestPreview } from './pinterest-preview'
import { TikTokPreview } from './tiktok-preview'
import { getMockContent, MOCK_FEED_POSTS, getAvatarColor } from './mock-content'
import { getImageUrl } from '@/lib/image-utils'
import { getPublishedUrl } from '@/components/posts/shared/table-utils'
import { MockControl } from './mock-control'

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
  const [isMuted, setIsMuted] = useState(true)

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

  const handleMuteToggle = (e: React.MouseEvent) => {
    e.stopPropagation()
    setIsMuted(!isMuted)
    if (videoRef.current) {
      videoRef.current.muted = !isMuted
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
        className="relative bg-black aspect-square cursor-pointer overflow-hidden"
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
              className="w-full h-full object-cover"
              preload="auto"
              playsInline
              muted={isMuted}
              autoPlay
              loop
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
            {/* Mute button in bottom right */}
            <button
              onClick={handleMuteToggle}
              className="absolute bottom-3 right-3 bg-black/60 rounded-full p-1.5 hover:bg-black/80 transition-colors z-10"
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4 text-white" />
              ) : (
                <Volume2 className="w-4 h-4 text-white" />
              )}
            </button>
          </>
        )}
      </div>
    )
  }

  const imageUrl = getImageUrl(url) || url
  
  return (
    <div className="relative bg-black aspect-square overflow-hidden">
      <Image
        src={imageUrl}
        alt={`Post media`}
        fill
        className="object-cover"
        sizes="(max-width: 600px) 500px, 500px"
        unoptimized
      />
    </div>
  )
}

// Helper function to format numbers like Instagram (146K, 2.6M, etc.)
function formatCount(count: number): string {
  if (count >= 1000000) {
    const formatted = (count / 1000000).toFixed(1)
    return formatted.endsWith('.0') ? `${Math.floor(count / 1000000)}M` : `${formatted}M`
  }
  if (count >= 1000) {
    const formatted = (count / 1000).toFixed(1)
    return formatted.endsWith('.0') ? `${Math.floor(count / 1000)}K` : `${formatted}K`
  }
  return count.toString()
}

// Helper function to truncate caption text
function truncateCaption(text: string, maxLength: number = 125): { text: string; isTruncated: boolean } {
  if (text.length <= maxLength) {
    return { text, isTruncated: false }
  }
  const truncated = text.slice(0, maxLength).trim()
  return { text: truncated, isTruncated: true }
}

export const InstagramPreview = React.memo(function InstagramPreview({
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
  const mediaUrls = React.useMemo(() => post.content?.mediaUrls || [], [post.content?.mediaUrls])
  const userName = currentPlatformAccount.accountName
  const userAvatar = currentPlatformAccount.profileImageUrl

  const { videoSignedUrls, videoLoadingStates, isVideo } = useVideoHandling(mediaUrls, mediaTypes)
  
  // Use original mediaUrls array to preserve insertion order (left to right)
  // Deduplicate URLs to prevent duplicate rendering
  const allMediaUrls = React.useMemo(() => {
    const seen = new Set<string>()
    return mediaUrls.filter(url => {
      if (seen.has(url)) {
        return false
      }
      seen.add(url)
      return true
    })
  }, [mediaUrls])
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
      case 'youtube':
        return <YouTubePreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'pinterest':
        return <PinterestPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'tiktok':
        return <TikTokPreview post={post} account={currentPlatformAccount} mediaTypes={mediaTypes} theme={theme} />
      case 'instagram':
        // Render Instagram content - Stories bar + User's post + Mock feed posts
        const hasVideo = allMediaUrls.some(url => isVideo(url))
        const { text: truncatedText, isTruncated } = truncateCaption(displayContent)
        
        // Mock engagement numbers
        const likesCount = Math.floor(Math.random() * 1000) + 11
        
        return (
          <div className="relative min-h-full">
            {/* Instagram Header & Stories */}
            <div className={`${isDark ? 'bg-black' : 'bg-white'} px-4 pt-3 pb-2`}>
              <div className="flex items-center justify-between mb-4">
                <div className={`font-cursive text-3xl tracking-tight ${isDark ? 'text-white' : 'text-black'}`} style={{ fontFamily: 'Brush Script MT, cursive' }}>
                  Instagram
                </div>
                <div className="flex items-center gap-4">
                  <Heart className={`w-6 h-6 ${isDark ? 'text-white' : 'text-black'}`} />
                  <Send className={`w-6 h-6 ${isDark ? 'text-white' : 'text-black'}`} />
                </div>
              </div>
              
              {/* Stories Bar */}
              <div className="flex gap-4 overflow-x-auto pb-2 -mx-4 px-4 scrollbar-hide">
                {/* Your Story */}
                <div className="flex flex-col items-center gap-1 flex-shrink-0">
                  <div className="relative">
                    {userAvatar ? (
                      <div className="relative w-16 h-16 rounded-full overflow-hidden border-2 border-gray-300">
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
                      <div className="w-16 h-16 rounded-full bg-gradient-to-br from-purple-600 to-pink-600 flex items-center justify-center border-2 border-gray-300">
                        <span className="text-white text-lg font-semibold">{userName.charAt(0).toUpperCase()}</span>
                      </div>
                    )}
                    <div className="absolute bottom-0 right-0 bg-blue-500 rounded-full w-5 h-5 flex items-center justify-center border-2 border-white">
                      <span className="text-white text-xs font-bold">+</span>
                    </div>
                  </div>
                  <span className={`text-[10px] ${isDark ? 'text-white' : 'text-black'}`}>Your story</span>
                </div>
                
                {/* Find Friends Story */}
                <div className="flex flex-col items-center gap-1 flex-shrink-0">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-purple-600 via-pink-600 to-orange-500 p-0.5">
                    <div className={`w-full h-full rounded-full ${isDark ? 'bg-black' : 'bg-white'} flex items-center justify-center`}>
                      <Users className="w-7 h-7 text-pink-600" />
                    </div>
                  </div>
                  <span className={`text-[10px] ${isDark ? 'text-white' : 'text-black'}`}>Find friends</span>
                </div>
              </div>
            </div>

            {/* User's Post */}
            <div className={`${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'} border-t overflow-hidden`}>
              {/* Header - Only show above media for non-video posts */}
              {!hasVideo && (
                <div className={`px-3 py-2 flex items-center justify-between ${isDark ? 'bg-black' : 'bg-white'}`}>
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    {userAvatar ? (
                      <div className="relative w-8 h-8 rounded-full overflow-hidden flex-shrink-0">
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
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-600 to-pink-600 flex items-center justify-center flex-shrink-0">
                        <span className="text-white text-xs font-semibold">{userName.charAt(0).toUpperCase()}</span>
                      </div>
                    )}
                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className={`text-[13px] font-semibold leading-tight ${isDark ? 'text-white' : 'text-black'} truncate`}>{userName}</span>
                      </div>
                      {currentPlatformAccount.accountHandle && (
                        <div className="flex items-center gap-1">
                          <MapPin className="w-2.5 h-2.5 text-gray-500" />
                          <span className={`text-[11px] leading-tight ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                            {currentPlatformAccount.accountHandle}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <MockControl className={`px-3 py-1 text-sm font-semibold rounded-lg ${isDark ? 'bg-[#363636] text-white' : 'bg-transparent text-black'}`}>
                      Follow
                    </MockControl>
                    <MockControl className={`${isDark ? 'text-white' : 'text-black'}`}>
                      <MoreHorizontal className="w-6 h-6" />
                    </MockControl>
                  </div>
                </div>
              )}

              {/* Media Carousel */}
              {hasMedia && (
                <div className="relative bg-black">
                  {/* Header Overlay - Only for video posts */}
                  {hasVideo && (
                    <div className="absolute top-0 left-0 right-0 z-20 px-3 py-3 bg-gradient-to-b from-black/60 to-transparent">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5 flex-1 min-w-0">
                          {userAvatar ? (
                            <div className="relative w-8 h-8 rounded-full overflow-hidden flex-shrink-0">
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
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-600 to-pink-600 flex items-center justify-center flex-shrink-0">
                              <span className="text-white text-xs font-semibold">{userName.charAt(0).toUpperCase()}</span>
                            </div>
                          )}
                          <div className="flex flex-col min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span className="text-[13px] font-semibold leading-tight text-white truncate">{userName}</span>
                              <svg className="w-3 h-3 text-white flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
                                <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                              </svg>
                            </div>
                            <div className="flex items-center gap-1">
                              <Music className="w-3 h-3 text-white" />
                              <span className="text-[11px] leading-tight text-white truncate">
                                Original audio
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <MockControl className="px-3 py-1.5 text-[13px] font-semibold rounded-lg bg-transparent text-white border border-white/50">
                            Follow
                          </MockControl>
                          <MockControl className="text-white">
                            <MoreHorizontal className="w-6 h-6" />
                          </MockControl>
                        </div>
                      </div>
                    </div>
                  )}

                  <Carousel setApi={setApi} className="w-full">
                    <CarouselContent className="ml-0">
                      {allMediaUrls.map((url, index) => {
                        const isVideoUrl = isVideo(url)
                        const videoUrl = videoSignedUrls.get(url) || url
                        const isLoading = videoLoadingStates.get(url) ?? false

                        return (
                          <CarouselItem key={`media-${url}-${index}`} className="basis-full pl-0">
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
                          className="absolute left-2 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white border-0 h-7 w-7 rounded-full shadow-lg z-10"
                          variant="outline"
                          size="icon"
                        />
                        <CarouselNext 
                          className="absolute right-2 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white border-0 h-7 w-7 rounded-full shadow-lg z-10"
                          variant="outline"
                          size="icon"
                        />
                      </>
                    )}
                  </Carousel>

                  {/* Carousel Dots Indicator */}
                  {allMediaUrls.length > 1 && (
                    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5 z-10">
                      {allMediaUrls.map((_, index) => (
                        <button
                          key={index}
                          className={`h-1.5 rounded-full transition-all ${
                            index + 1 === current
                              ? 'bg-white w-1.5'
                              : 'bg-white/60 w-1.5'
                          }`}
                          onClick={() => api?.scrollTo(index)}
                          aria-label={`Go to slide ${index + 1}`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* View Insights / Boost Post Banner */}
              <div className={`flex items-center justify-between px-3 py-2 ${isDark ? 'bg-black border-b border-gray-800' : 'bg-white border-b border-gray-200'}`}>
                <MockControl className="flex items-center gap-1 text-blue-500 text-xs font-medium">
                  <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
                  </svg>
                  {likesCount} · View insights
                </MockControl>
                <MockControl className="px-4 py-1 bg-blue-500 text-white text-xs font-semibold rounded-lg">
                  Boost post
                </MockControl>
              </div>

              {/* Action Icons */}
              <div className={`px-3 py-2 ${isDark ? 'bg-black' : 'bg-white'}`}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-4">
                    <MockControl className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                      <Heart className="w-7 h-7" strokeWidth={1.5} />
                    </MockControl>
                    <MockControl className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                      <MessageCircle className="w-7 h-7" strokeWidth={1.5} />
                    </MockControl>
                    <MockControl className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                      <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M12.5 4.5l9 9-9 9M21 13.5H3" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </MockControl>
                  </div>
                  <MockControl className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                    <Bookmark className="w-7 h-7" strokeWidth={1.5} />
                  </MockControl>
                </div>

                {/* Likes & Shares count */}
                <div className={`text-[13px] font-semibold mb-1.5 ${isDark ? 'text-white' : 'text-black'}`}>
                  {formatCount(likesCount)} likes
                </div>

                {/* Caption */}
                <div className={`text-[13px] leading-[18px] ${isDark ? 'text-white' : 'text-black'}`}>
                  <span className="font-semibold">{userName}</span>{' '}
                  <span>{renderTextWithLinks(truncatedText, isDark)}</span>
                  {isTruncated && (
                    <MockControl className={`ml-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                      ... more
                    </MockControl>
                  )}
                </div>

                {/* Timestamp */}
                <div className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-gray-500'} mt-2 uppercase`}>
                  22 hours ago
                </div>
              </div>
            </div>

            {/* Mock Feed Posts - Add padding bottom for footer */}
            <div className="pb-20">
            {MOCK_FEED_POSTS.map((mockPost, index) => {
              const mockLikes = index === 0 ? 146000 : index === 1 ? 2600000 : 16300
              const isVideoPost = !!mockPost.videoUrl
              
              return (
                <div key={index} className={`${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'} border-t overflow-hidden`}>
                  {/* Header - Only show above media for non-video posts */}
                  {!isVideoPost && (
                    <div className={`px-3 py-2 flex items-center justify-between ${isDark ? 'bg-black' : 'bg-white'}`}>
                      <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center`}>
                          <span className="text-white text-xs font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
                        </div>
                        <div className="flex flex-col">
                          <div className="flex items-center gap-1">
                            <span className={`text-[13px] font-semibold leading-tight ${isDark ? 'text-white' : 'text-black'}`}>{mockPost.username}</span>
                            {index === 0 && (
                              <svg className="w-3 h-3 text-blue-500" viewBox="0 0 24 24" fill="currentColor">
                                <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                              </svg>
                            )}
                          </div>
                          {mockPost.location && (
                            <div className="flex items-center gap-0.5">
                              <MapPin className="w-2.5 h-2.5 text-gray-500" />
                              <span className={`text-[11px] leading-tight ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                                {mockPost.location}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                      <MockControl className={`${isDark ? 'text-white' : 'text-black'}`}>
                        <MoreHorizontal className="w-6 h-6" />
                      </MockControl>
                    </div>
                  )}
                  
                  {/* Media */}
                  {mockPost.imageUrl && (
                    <div className="relative w-full aspect-square bg-black overflow-hidden">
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
                    <div className="relative w-full aspect-square bg-black overflow-hidden">
                      {/* Header Overlay for video posts */}
                      <div className="absolute top-0 left-0 right-0 z-20 px-3 py-3 bg-gradient-to-b from-black/60 to-transparent">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5 flex-1 min-w-0">
                            <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0`}>
                              <span className="text-white text-xs font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
                            </div>
                            <div className="flex flex-col min-w-0 flex-1">
                              <div className="flex items-center gap-1">
                                <span className="text-[13px] font-semibold leading-tight text-white truncate">{mockPost.username}</span>
                                {index === 2 && (
                                  <svg className="w-3 h-3 text-white flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
                                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                                  </svg>
                                )}
                              </div>
                              {mockPost.audio && (
                                <div className="flex items-center gap-1">
                                  <Music className="w-3 h-3 text-white" />
                                  <span className="text-[11px] leading-tight text-white truncate">
                                    {mockPost.audio}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <MockControl className="px-3 py-1.5 text-[13px] font-semibold rounded-lg bg-transparent text-white border border-white/50">
                              Follow
                            </MockControl>
                            <MockControl className="text-white">
                              <MoreHorizontal className="w-6 h-6" />
                            </MockControl>
                          </div>
                        </div>
                      </div>
                      
                      <video
                        src={mockPost.videoUrl}
                        className="w-full h-full object-cover"
                        loop
                        muted
                        playsInline
                        autoPlay
                        preload="auto"
                      />
                      {/* Mute icon for mock videos */}
                      <div className="absolute bottom-3 right-3 bg-black/60 rounded-full p-1.5 z-10">
                        <VolumeX className="w-4 h-4 text-white" />
                      </div>
                    </div>
                  )}
                  
                  {/* Actions & Caption */}
                  <div className={`px-3 py-2 ${isDark ? 'bg-black' : 'bg-white'}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-4">
                        <MockControl className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                          <Heart className="w-7 h-7" strokeWidth={1.5} />
                        </MockControl>
                        <MockControl className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                          <MessageCircle className="w-7 h-7" strokeWidth={1.5} />
                        </MockControl>
                        <MockControl className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                          <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <path d="M12.5 4.5l9 9-9 9M21 13.5H3" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        </MockControl>
                      </div>
                      <MockControl className={`transition-colors ${isDark ? 'text-white hover:text-gray-300' : 'text-black hover:text-gray-600'}`}>
                        <Bookmark className="w-7 h-7" strokeWidth={1.5} />
                      </MockControl>
                    </div>
                    
                    {/* Likes count */}
                    <div className={`text-[13px] font-semibold mb-1.5 ${isDark ? 'text-white' : 'text-black'}`}>
                      {formatCount(mockLikes)} likes
                    </div>
                    
                    {/* Caption */}
                    <div className={`text-[13px] leading-[18px] ${isDark ? 'text-white' : 'text-black'}`}>
                      <span className="font-semibold">{mockPost.username}</span>{' '}
                      <span>{mockPost.text}</span>
                      {mockPost.text.length > 100 && (
                        <MockControl className={`ml-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                          ... more
                        </MockControl>
                      )}
                    </div>
                    
                    {/* Timestamp */}
                    <div className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-gray-500'} mt-2 uppercase`}>
                      {mockPost.time}
                    </div>
                  </div>
                </div>
              )
            })}
            </div>

            {/* Instagram Footer Navigation - Fixed at bottom */}
            <div className={`${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'} border-t sticky z-30`} style={{ bottom: '-2rem', marginBottom: '-2rem' }}>
              <div className="flex items-center justify-around px-4 py-2">
                <MockControl className={`${isDark ? 'text-white' : 'text-black'} p-2`}>
                  <Home className="w-7 h-7" fill="currentColor" />
                </MockControl>
                <MockControl className={`${isDark ? 'text-white' : 'text-black'} p-2`}>
                  <Search className="w-7 h-7" strokeWidth={2} />
                </MockControl>
                <MockControl className={`${isDark ? 'text-white' : 'text-black'} p-2`}>
                  <PlusSquare className="w-7 h-7" strokeWidth={2} />
                </MockControl>
                <MockControl className={`${isDark ? 'text-white' : 'text-black'} p-2`}>
                  <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/>
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/>
                    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>
                  </svg>
                </MockControl>
                <MockControl className={`${isDark ? 'text-white' : 'text-black'} p-2`}>
                  {userAvatar ? (
                    <div className="relative w-7 h-7 rounded-full overflow-hidden">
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
                    <UserCircle className="w-7 h-7" strokeWidth={2} />
                  )}
                </MockControl>
              </div>
            </div>
          </div>
        )
      default:
        // All supported platforms should have dedicated previews
        console.warn(`No preview component found for platform: ${currentPlatformAccount.platform}`)
        return <div className="p-4 text-center text-gray-500">Preview not available for this platform</div>
    }
  }

  // Check if post is published for any account to show sidebar with live URL
  const hasPublishedUrl = post && selectedAccounts.length > 0 && selectedAccounts.some(acc => {
    const publishedUrl = getPublishedUrl(post, acc.platform, acc)
    return publishedUrl !== null
  })
  
  // Show sidebar if: multiple accounts OR post is published for any account
  const showSidebar = selectedAccounts.length > 1 || (selectedAccounts.length > 0 && hasPublishedUrl)

  return (
    <MobilePhoneFrame
      theme={theme}
      toggleTheme={handleToggleTheme}
      selectedAccounts={selectedAccounts}
      currentAccount={currentPlatformAccount}
      onPlatformChange={handlePlatformChange}
      hideSidebar={!showSidebar}
      hideThemeToggle={!toggleThemeProp}
      post={post}
    >
      {renderPlatformContent()}
    </MobilePhoneFrame>
  )
})
