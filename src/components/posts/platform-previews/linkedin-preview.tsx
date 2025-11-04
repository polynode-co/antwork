'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'

interface LinkedInPreviewProps {
  post: ScheduledPost
  account: SocialAccount
}

export function LinkedInPreview({ post, account }: LinkedInPreviewProps) {
  const displayContent = post.content?.text || ''
  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userAvatar = account.profileImageUrl

  return (
    <div className="bg-white border border-gray-300 rounded-lg">
      <div className="p-4">
        <div className="flex gap-3 mb-3">
          <Avatar className="w-12 h-12">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-palette-navy text-white">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <div className="font-semibold text-palette-navy">{userName}</div>
            <div className="text-sm text-gray-500">Just now</div>
          </div>
        </div>
        
        <p className="text-palette-navy whitespace-pre-wrap break-words mb-3">
          {renderBoldText(displayContent)}
        </p>
      </div>

      {hasMedia && (
        <div className="border-t border-gray-200">
          {mediaUrls.map((url, index) => (
            <div key={index} className="relative bg-gray-100 aspect-video">
              <Image
                src={url}
                alt={`Media ${index + 1}`}
                fill
                className="object-cover"
                sizes="(max-width: 600px) 500px, 500px"
              />
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-around border-t border-gray-200 p-2">
        <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
          <span className="text-sm font-medium">Like</span>
        </button>
        <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
          <span className="text-sm font-medium">Comment</span>
        </button>
        <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
          <span className="text-sm font-medium">Repost</span>
        </button>
        <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
          <span className="text-sm font-medium">Send</span>
        </button>
      </div>
    </div>
  )
}

