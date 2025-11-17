'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Repeat2, Heart, BarChart3, Share } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'

interface XPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export function XPreview({ post, account, mediaTypes, theme = 'light' }: XPreviewProps) {
  const displayContent = post.content?.text || ''
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userHandle = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  const hasVideos = videoUrls.length > 0
  const hasImages = imageUrls.length > 0 && !hasVideos
  
  const isDark = theme === 'dark'

  return (
    <div className={`${isDark ? 'bg-black border-gray-700' : 'bg-white border-gray-300'} border rounded-lg p-4`}>
      <div className="flex gap-3">
        <Avatar className="w-12 h-12">
          <AvatarImage src={userAvatar} />
          <AvatarFallback className="bg-palette-navy text-white">
            {userName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 mb-1">
            <span className={`font-bold ${isDark ? 'text-white' : 'text-palette-navy'}`}>{userName}</span>
            <span className={isDark ? 'text-gray-400' : 'text-gray-500'}>@{userHandle}</span>
          </div>
          <p className={`whitespace-pre-wrap break-words ${isDark ? 'text-white' : 'text-palette-navy'}`}>
            {renderTextWithLinks(displayContent, isDark)}
          </p>
          
          {/* Videos */}
          {hasVideos && (
            <div className="mt-3 rounded-2xl overflow-hidden border border-gray-200">
              {videoUrls.map((url, index) => {
                const videoUrl = videoSignedUrls.get(url) || url
                const isLoading = videoLoadingStates.get(url) ?? false
                return (
                  <div key={`video-${index}`} className="relative bg-gray-100 aspect-video">
                    {isLoading ? (
                      <div className="w-full h-full flex items-center justify-center">
                        <div className="text-sm text-gray-500">Loading video...</div>
                      </div>
                    ) : (
                      <video
                        src={videoUrl}
                        controls
                        className="w-full h-full object-cover"
                        preload="metadata"
                        playsInline
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* Images */}
          {hasImages && (
            <div className={`mt-3 rounded-2xl overflow-hidden border border-gray-200 ${
              imageUrls.length === 1 ? '' : 'grid grid-cols-2 gap-0.5'
            }`}>
              {imageUrls.slice(0, 4).map((url, index) => (
                <div key={index} className="relative bg-gray-100 aspect-video">
                  <Image
                    src={url}
                    alt=""
                    fill
                    className="object-cover"
                    sizes="(max-width: 600px) 300px, 300px"
                  />
                </div>
              ))}
            </div>
          )}

          <div className={`flex items-center justify-between mt-3 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
              <MessageCircle className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-green-400' : 'hover:text-green-500'}`}>
              <Repeat2 className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-red-400' : 'hover:text-red-500'}`}>
              <Heart className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
              <BarChart3 className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className={`transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
              <Share className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

