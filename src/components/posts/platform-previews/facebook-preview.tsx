'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'
import { useVideoHandling } from './use-video-handling'

interface FacebookPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
}

export function FacebookPreview({ post, account, mediaTypes }: FacebookPreviewProps) {
  const displayContent = post.content?.text || ''
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  const hasVideos = videoUrls.length > 0
  const hasImages = imageUrls.length > 0 && !hasVideos

  return (
    <div className="bg-white border border-gray-300 rounded-lg">
      <div className="p-4">
        <div className="flex gap-3 mb-3">
          <Avatar className="w-10 h-10">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-palette-navy text-white">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <div className="font-semibold text-palette-navy">{userName}</div>
            <div className="text-xs text-gray-500">Just now · 🌎</div>
          </div>
        </div>
        
        <p className="text-palette-navy whitespace-pre-wrap break-words mb-3">
          {renderBoldText(displayContent)}
        </p>
      </div>

      {/* Videos */}
      {hasVideos && (
        <div className="border-t border-gray-200">
          {videoUrls.map((url, index) => {
            const videoUrl = videoSignedUrls.get(url) || url
            const isLoading = videoLoadingStates.get(url) ?? false
            return (
              <div key={`video-${index}`} className="relative bg-black aspect-video">
                {isLoading ? (
                  <div className="w-full h-full flex items-center justify-center">
                    <div className="text-sm text-gray-400">Loading video...</div>
                  </div>
                ) : (
                  <video
                    src={videoUrl}
                    controls
                    className="w-full h-full object-contain"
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
        <div className="border-t border-gray-200">
          {imageUrls.map((url, index) => (
            <div key={index} className="relative bg-black aspect-video">
              <Image
                src={url}
                alt=""
                fill
                className="object-contain"
                sizes="(max-width: 600px) 500px, 500px"
              />
            </div>
          ))}
        </div>
      )}

      <div className="p-2 border-t border-gray-200">
        <div className="flex items-center justify-around">
          <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
            <span className="text-sm font-medium">👍 Like</span>
          </button>
          <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
            <span className="text-sm font-medium">💬 Comment</span>
          </button>
          <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
            <span className="text-sm font-medium">↗️ Share</span>
          </button>
        </div>
      </div>
    </div>
  )
}

