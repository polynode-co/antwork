'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'

interface GenericPreviewProps {
  post: ScheduledPost
  account: SocialAccount
}

export function GenericPreview({ post, account }: GenericPreviewProps) {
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
            {userHandle && <span className="text-gray-500">@{userHandle}</span>}
          </div>
          <p className="text-palette-navy whitespace-pre-wrap break-words">
            {renderBoldText(displayContent)}
          </p>
          
          {hasMedia && (
            <div className="mt-3 rounded-lg overflow-hidden">
              {mediaUrls.map((url, index) => (
                <div key={index} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video">
                  <Image
                    src={url}
                    alt={`Media ${index + 1}`}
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
    </div>
  )
}

