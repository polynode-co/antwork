'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'
import { getMockContent, MOCK_FEED_POSTS, getAvatarColor } from './mock-content'
import { Heart, MessageCircle, Share2 } from 'lucide-react'

interface GenericPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export function GenericPreview({ post, account, mediaTypes, theme = 'light' }: GenericPreviewProps) {
  const mockContent = getMockContent('generic')
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userHandle = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  const hasVideos = videoUrls.length > 0
  const hasImages = imageUrls.length > 0 && !hasVideos
  
  const isDark = theme === 'dark'

  return (
    <div className={`${isDark ? 'bg-black' : 'bg-white'} p-4`}>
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
            {userHandle && <span className={isDark ? 'text-gray-400' : 'text-gray-500'}>@{userHandle}</span>}
          </div>
          <p className={`whitespace-pre-wrap break-words ${isDark ? 'text-white' : 'text-palette-navy'}`}>
            {renderTextWithLinks(displayContent, isDark)}
          </p>
          
          {/* Videos */}
          {hasVideos && (
            <div className="mt-3 rounded-lg overflow-hidden">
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
                        className="w-full h-full object-cover rounded-lg"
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
            <div className="mt-3 rounded-lg overflow-hidden">
              {imageUrls.map((url, index) => (
                <div key={index} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video">
                  <Image
                    src={url}
                    alt=""
                    fill
                    className="object-cover rounded-lg"
                    sizes="(max-width: 600px) 500px, 500px"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      
      {/* Mock Feed Posts */}
      {MOCK_FEED_POSTS.map((mockPost, index) => (
        <div key={index} className={`${isDark ? 'bg-black border-t border-gray-800' : 'bg-white border-t border-gray-200'} p-4`}>
          <div className="flex gap-3">
            <div className={`w-12 h-12 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0`}>
              <span className="text-white font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1 mb-1">
                <span className={`font-bold ${isDark ? 'text-white' : 'text-palette-navy'}`}>{mockPost.username}</span>
                <span className={isDark ? 'text-gray-400' : 'text-gray-500'}>• {mockPost.time}</span>
              </div>
              <p className={`whitespace-pre-wrap break-words ${isDark ? 'text-white' : 'text-palette-navy'} mb-2`}>
                {mockPost.text}
              </p>
              
              {/* Media */}
              {mockPost.imageUrl && (
                <div className="mt-3 mb-3 rounded-lg overflow-hidden">
                  <div className="relative bg-gray-100 aspect-video">
                    <Image
                      src={mockPost.imageUrl}
                      alt=""
                      fill
                      className="object-cover rounded-lg"
                      sizes="(max-width: 600px) 500px, 500px"
                    />
                  </div>
                </div>
              )}
              {mockPost.videoUrl && (
                <div className="mt-3 mb-3 rounded-lg overflow-hidden">
                  <div className="relative bg-gray-100 aspect-video">
                    <video
                      src={mockPost.videoUrl}
                      className="w-full h-full object-cover rounded-lg"
                      loop
                      muted
                      playsInline
                    />
                  </div>
                </div>
              )}
              
              <div className={`flex items-center gap-4 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-white' : 'hover:text-gray-900'}`}>
                  <Heart className="w-5 h-5" />
                  <span className="text-sm">{Math.floor(Math.random() * 100)}</span>
                </button>
                <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-white' : 'hover:text-gray-900'}`}>
                  <MessageCircle className="w-5 h-5" />
                  <span className="text-sm">{Math.floor(Math.random() * 50)}</span>
                </button>
                <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-white' : 'hover:text-gray-900'}`}>
                  <Share2 className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

