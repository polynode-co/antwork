'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Repeat2, Heart, BarChart3, Share } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'

interface XPreviewProps {
  post: ScheduledPost
  account: SocialAccount
}

export function XPreview({ post, account }: XPreviewProps) {
  const displayContent = post.content?.text || ''
  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userHandle = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  return (
    <div className="bg-white border border-gray-300 rounded-lg p-4">
      <div className="flex gap-3">
        <Avatar className="w-12 h-12">
          <AvatarImage src={userAvatar} />
          <AvatarFallback className="bg-palette-navy text-white">
            {userName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 mb-1">
            <span className="font-bold text-palette-navy">{userName}</span>
            <span className="text-gray-500">@{userHandle}</span>
          </div>
          <p className="text-palette-navy whitespace-pre-wrap break-words">
            {renderBoldText(displayContent)}
          </p>
          
          {hasMedia && (
            <div className={`mt-3 rounded-2xl overflow-hidden border border-gray-200 ${
              mediaUrls.length === 1 ? '' : 'grid grid-cols-2 gap-0.5'
            }`}>
              {mediaUrls.slice(0, 4).map((url, index) => (
                <div key={index} className="relative bg-gray-100 aspect-video">
                  <Image
                    src={url}
                    alt={`Media ${index + 1}`}
                    fill
                    className="object-cover"
                    sizes="(max-width: 600px) 300px, 300px"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between mt-3 text-gray-500">
            <button className="flex items-center gap-2 hover:text-blue-500 transition-colors">
              <MessageCircle className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="flex items-center gap-2 hover:text-green-500 transition-colors">
              <Repeat2 className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="flex items-center gap-2 hover:text-red-500 transition-colors">
              <Heart className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="flex items-center gap-2 hover:text-blue-500 transition-colors">
              <BarChart3 className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="hover:text-blue-500 transition-colors">
              <Share className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

