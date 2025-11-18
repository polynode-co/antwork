'use client'

import React, { useState, useRef } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'
import { getMockContent, MOCK_FEED_POSTS, getAvatarColor } from './mock-content'
import { 
  Play, 
  ThumbsUp, 
  ThumbsDown, 
  Share2, 
  Repeat2, 
  Download, 
  ChevronDown,
  Pause,
  Maximize,
  Settings,
  Radio,
  SkipBack,
  SkipForward
} from 'lucide-react'

interface YouTubePreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

interface VideoPlayerProps {
  videoUrl: string
  isLoading: boolean
}

function VideoPlayer({ videoUrl, isLoading }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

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

  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime)
    }
  }

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration)
    }
  }

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0

  if (isLoading) {
    return (
      <div className="relative bg-black w-full h-full flex items-center justify-center">
        <div className="text-sm text-gray-400">Loading video...</div>
      </div>
    )
  }

  return (
    <div className="relative bg-black w-full h-full group">
      <video
        ref={videoRef}
        src={videoUrl}
        className="w-full h-full object-cover"
        preload="metadata"
        playsInline
        muted
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false)
          if (videoRef.current) {
            videoRef.current.currentTime = 0
          }
        }}
      />
      
      {/* Top controls */}
      <div className="absolute top-0 left-0 right-0 flex items-center justify-between p-3 opacity-0 group-hover:opacity-100 transition-opacity">
        <button className="text-white hover:text-gray-300">
          <ChevronDown className="w-6 h-6" />
        </button>
        <div className="flex items-center gap-3">
          <button className="text-white hover:text-gray-300 bg-gray-800/80 rounded-full p-2">
            <Pause className="w-5 h-5" />
          </button>
          <button className="text-white hover:text-gray-300">
            <Radio className="w-5 h-5" />
          </button>
          <button className="text-white hover:text-gray-300">
            <span className="text-xs">CC</span>
          </button>
          <button className="text-white hover:text-gray-300">
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Center play controls */}
      {!isPlaying && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="flex items-center gap-4">
            <button 
              className="text-white hover:text-gray-300 pointer-events-auto"
              onClick={(e) => {
                e.stopPropagation()
                if (videoRef.current) {
                  videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10)
                }
              }}
            >
              <SkipBack className="w-8 h-8" />
            </button>
            <button 
              className="text-white hover:text-gray-300 pointer-events-auto"
              onClick={(e) => {
                e.stopPropagation()
                handleVideoClick()
              }}
            >
              <Play className="w-16 h-16 fill-white" />
            </button>
            <button 
              className="text-white hover:text-gray-300 pointer-events-auto"
              onClick={(e) => {
                e.stopPropagation()
                if (videoRef.current) {
                  videoRef.current.currentTime = Math.min(duration, videoRef.current.currentTime + 10)
                }
              }}
            >
              <SkipForward className="w-8 h-8" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom controls */}
      <div className="absolute bottom-0 left-0 right-0 p-3 opacity-0 group-hover:opacity-100 transition-opacity">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2 text-white text-sm">
            <span>{formatTime(currentTime)}</span>
            <span>/</span>
            <span>{formatTime(duration)}</span>
          </div>
          <button className="text-white hover:text-gray-300">
            <Maximize className="w-5 h-5" />
          </button>
        </div>
        {/* Progress bar */}
        <div className="h-1 bg-gray-700 rounded-full overflow-hidden">
          <div 
            className="h-full bg-red-600 transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* Click overlay for play/pause */}
      <div 
        className="absolute inset-0 cursor-pointer"
        onClick={handleVideoClick}
      />
    </div>
  )
}

export function YouTubePreview({ post, account, mediaTypes, theme = 'light' }: YouTubePreviewProps) {
  const mockContent = getMockContent('youtube')
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  const hasVideo = videoUrls.length > 0
  const videoUrl = hasVideo ? (videoSignedUrls.get(videoUrls[0]) || videoUrls[0]) : ''
  const isLoading = hasVideo ? (videoLoadingStates.get(videoUrls[0]) ?? false) : false

  const isDark = theme === 'dark'

  // Format time ago (mock for now)
  const timeAgo = '14 min ago'

  return (
    <div className={`${isDark ? 'bg-black' : 'bg-white'} overflow-hidden flex flex-col h-full`}>
      {/* Video Player - starts from top */}
      {hasVideo && (
        <div className="flex-1 min-h-0">
          <VideoPlayer 
            videoUrl={videoUrl}
            isLoading={isLoading}
          />
        </div>
      )}

      {/* Content below video */}
      <div className={`px-4 py-3 pb-4 flex-shrink-0 flex flex-col ${isDark ? 'bg-black' : 'bg-white'}`}>
        {/* Title */}
        <h3 className={`text-lg font-semibold mb-1.5 ${isDark ? 'text-white' : 'text-black'}`}>
          {displayContent}
        </h3>

        {/* Metadata row */}
        <div className={`flex items-center gap-2 text-sm mb-2 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
          <span>No views</span>
          <span>·</span>
          <span>{timeAgo}</span>
          <span>·</span>
          <button className="hover:underline">...more</button>
        </div>

        {/* Author section */}
        <div className="flex items-center gap-3 mb-4">
          <Avatar className="w-10 h-10">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className={`${isDark ? 'bg-gray-700 text-white' : 'bg-gray-200 text-gray-700'}`}>
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <div className={`font-medium ${isDark ? 'text-white' : 'text-black'}`}>
              {userName}
            </div>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-4 pt-2">
          <button className={`flex items-center gap-2 ${isDark ? 'text-white hover:text-gray-300' : 'text-gray-700 hover:text-gray-900'}`}>
            <ThumbsUp className="w-5 h-5" />
            <span className="text-sm">0</span>
          </button>
          <button className={`${isDark ? 'text-white hover:text-gray-300' : 'text-gray-700 hover:text-gray-900'}`}>
            <ThumbsDown className="w-5 h-5" />
          </button>
          <button className={`flex items-center gap-2 ${isDark ? 'text-white hover:text-gray-300' : 'text-gray-700 hover:text-gray-900'}`}>
            <Share2 className="w-5 h-5" />
            <span className="text-sm">Share</span>
          </button>
          <button className={`flex items-center gap-2 ${isDark ? 'text-white hover:text-gray-300' : 'text-gray-700 hover:text-gray-900'}`}>
            <Repeat2 className="w-5 h-5" />
            <span className="text-sm">Remix</span>
          </button>
          <button className={`flex items-center gap-2 ${isDark ? 'text-white hover:text-gray-300' : 'text-gray-700 hover:text-gray-900'}`}>
            <Download className="w-5 h-5" />
            <span className="text-sm">Download</span>
          </button>
        </div>
      </div>
      
      {/* Mock Feed Videos */}
      {MOCK_FEED_POSTS.slice(0, 5).map((mockPost, index) => (
        <div key={index} className={`${isDark ? 'bg-black border-t border-gray-800' : 'bg-white border-t border-gray-200'} p-4`}>
          <div className="flex gap-3">
            <div className={`w-40 h-24 rounded-lg bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0 relative`}>
              <Play className="w-12 h-12 text-white fill-white opacity-70" />
              <div className="absolute bottom-1 right-1 bg-black bg-opacity-80 text-white text-xs px-1 rounded">
                {Math.floor(Math.random() * 10) + 1}:{Math.floor(Math.random() * 60).toString().padStart(2, '0')}
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <h4 className={`font-semibold text-sm mb-1 line-clamp-2 ${isDark ? 'text-white' : 'text-gray-900'}`}>
                {mockPost.text}
              </h4>
              <div className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'} mb-1`}>
                {mockPost.username.replace('_', ' ')}
              </div>
              <div className={`text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                {Math.floor(Math.random() * 100)}K views • {mockPost.time}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

