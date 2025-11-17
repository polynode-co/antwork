'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Bookmark, Share2, ArrowUp, ArrowDown, MoreHorizontal } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'

interface RedditPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export function RedditPreview({ post, account, mediaTypes, theme = 'light' }: RedditPreviewProps) {
  const displayContent = post.content?.text || ''
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userHandle = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  const hasVideos = videoUrls.length > 0
  const hasImages = imageUrls.length > 0 && !hasVideos
  
  const isDark = theme === 'dark'

  // Extract title and body from content
  // If content has multiple lines and first line is short, treat it as title
  const contentLines = displayContent.split('\n').filter(line => line.trim())
  const firstLine = contentLines[0] || ''
  const hasTitle = contentLines.length > 1 && firstLine.length > 0 && firstLine.length < 200
  
  const title = hasTitle ? firstLine : displayContent
  const body = hasTitle ? contentLines.slice(1).join('\n') : ''

  return (
    <div className={`${isDark ? 'bg-black border-gray-700' : 'bg-white border-gray-200'} border rounded-md overflow-hidden shadow-sm`}>
      <div className="p-3">
          {/* Header - Reddit post metadata */}
        <div className="flex items-center gap-2 mb-2">
          {/* User avatar */}
          <Avatar className="w-5 h-5 flex-shrink-0">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-green-500 text-white text-[10px] font-bold leading-none">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className={`text-xs font-medium cursor-pointer ${isDark ? 'text-white hover:text-blue-400' : 'text-gray-900 hover:text-blue-600'}`}>u/{userHandle}</span>
          <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>•</span>
          <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>1 min. ago</span>
          <div className="ml-auto">
            <button className={`transition-colors p-1 rounded ${isDark ? 'text-gray-400 hover:text-gray-300 hover:bg-gray-800' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'}`}>
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Title */}
        {hasTitle && (
          <h2 className={`text-lg font-semibold mb-2 leading-snug ${isDark ? 'text-white' : 'text-gray-900'}`}>
            {title}
          </h2>
        )}

        {/* Body Text */}
        {(body || !hasTitle) && (
          <div className={`text-[15px] whitespace-pre-wrap break-words mb-3 leading-relaxed ${isDark ? 'text-gray-200' : 'text-gray-800'}`}>
            {renderTextWithLinks(body || displayContent, isDark)}
          </div>
        )}

        {/* Videos */}
        {hasVideos && (
          <div className="mb-3 rounded-md overflow-hidden">
            {videoUrls.map((url, index) => {
              const videoUrl = videoSignedUrls.get(url) || url
              const isLoading = videoLoadingStates.get(url) ?? false
              return (
                <div key={`video-${index}`} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video">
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
          <div className="mb-3 rounded-md overflow-hidden">
            {imageUrls.map((url, index) => (
              <div key={index} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video">
                <Image
                  src={url}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="(max-width: 600px) 500px, 500px"
                />
              </div>
            ))}
          </div>
        )}

        {/* Footer Actions - Reddit style */}
        <div className="flex items-center gap-1 pt-2">
          {/* Vote buttons - combined into single chip with separate clickable arrows */}
          <div className={`flex items-center gap-0 rounded px-2 py-1.5 transition-colors ${isDark ? 'hover:bg-gray-800' : 'hover:bg-gray-100'}`}>
            <button className={`p-0.5 rounded transition-colors ${isDark ? 'text-gray-400 hover:text-orange-500' : 'text-gray-600 hover:text-orange-600'}`}>
              <ArrowUp className="w-4 h-4" />
            </button>
            <span className={`text-xs font-semibold px-1.5 min-w-[20px] text-center ${isDark ? 'text-white' : 'text-gray-900'}`}>1</span>
            <button className={`p-0.5 rounded transition-colors ${isDark ? 'text-gray-400 hover:text-blue-400' : 'text-gray-600 hover:text-blue-600'}`}>
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>
          
          {/* Comments */}
          <button className={`flex items-center gap-1.5 px-2 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400 hover:text-gray-300' : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'}`}>
            <MessageCircle className="w-4 h-4" />
            <span className="text-xs font-medium">0</span>
          </button>
          
          {/* Save */}
          <button className={`flex items-center gap-1.5 px-2 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400 hover:text-gray-300' : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'}`}>
            <Bookmark className="w-4 h-4" />
          </button>
          
          {/* Share */}
          <button className={`flex items-center gap-1.5 px-2 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400 hover:text-gray-300' : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'}`}>
            <Share2 className="w-4 h-4" />
            <span className="text-xs font-medium">Share</span>
          </button>
        </div>
      </div>
    </div>
  )
}

