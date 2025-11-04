'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Heart, MessageCircle, Repeat2, Share } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'

interface ThreadsPreviewProps {
  post: ScheduledPost
  account: SocialAccount
}

export function ThreadsPreview({ post, account }: ThreadsPreviewProps) {
  const displayContent = post.content?.text || ''
  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userAvatar = account.profileImageUrl

  return (
    <div className="bg-white border border-gray-300 rounded-lg p-4">
      <div className="flex gap-3">
        <div className="flex flex-col items-center">
          <Avatar className="w-10 h-10">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-palette-navy text-white">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          {hasMedia && <div className="w-0.5 bg-gray-300 flex-1 mt-2"></div>}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <span className="font-bold text-palette-navy">{userName}</span>
            </div>
          </div>
          <p className="text-palette-navy whitespace-pre-wrap break-words mb-3">
            {renderBoldText(displayContent)}
          </p>
          
          {hasMedia && (
            <div className="mb-3 rounded-lg overflow-hidden">
              {mediaUrls.map((url, index) => (
                <div key={index} className="relative bg-gray-100 mb-1 last:mb-0 aspect-video">
                  <Image
                    src={url}
                    alt={`Media ${index + 1}`}
                    fill
                    className="object-cover rounded-lg"
                    sizes="(max-width: 600px) 300px, 300px"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-4 text-gray-500">
            <button className="hover:scale-110 transition-transform">
              <Heart className="w-6 h-6" />
            </button>
            <button className="hover:scale-110 transition-transform">
              <MessageCircle className="w-6 h-6" />
            </button>
            <button className="hover:scale-110 transition-transform">
              <Repeat2 className="w-6 h-6" />
            </button>
            <button className="hover:scale-110 transition-transform">
              <Share className="w-6 h-6" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

