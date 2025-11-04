'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Bookmark, Share2, ArrowUp, ArrowDown, MoreHorizontal } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'

interface RedditPreviewProps {
  post: ScheduledPost
  account: SocialAccount
}

export function RedditPreview({ post, account }: RedditPreviewProps) {
  const displayContent = post.content?.text || ''
  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userHandle = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  // Extract title and body from content
  // If content has multiple lines and first line is short, treat it as title
  const contentLines = displayContent.split('\n').filter(line => line.trim())
  const firstLine = contentLines[0] || ''
  const hasTitle = contentLines.length > 1 && firstLine.length > 0 && firstLine.length < 200
  
  const title = hasTitle ? firstLine : displayContent
  const body = hasTitle ? contentLines.slice(1).join('\n') : ''

  return (
    <div className="bg-white border border-gray-200 rounded-md overflow-hidden shadow-sm">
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
          <span className="text-xs font-medium text-gray-900 hover:text-blue-600 cursor-pointer">u/{userHandle}</span>
          <span className="text-xs text-gray-500">•</span>
          <span className="text-xs text-gray-500">1 min. ago</span>
          <div className="ml-auto">
            <button className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded hover:bg-gray-100">
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Title */}
        {hasTitle && (
          <h2 className="text-lg font-semibold text-gray-900 mb-2 leading-snug">
            {title}
          </h2>
        )}

        {/* Body Text */}
        {(body || !hasTitle) && (
          <div className="text-[15px] text-gray-800 whitespace-pre-wrap break-words mb-3 leading-relaxed">
            {renderBoldText(body || displayContent)}
          </div>
        )}

        {/* Media */}
        {hasMedia && (
          <div className="mb-3 rounded-md overflow-hidden">
            {mediaUrls.map((url, index) => (
              <div key={index} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video">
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

        {/* Footer Actions - Reddit style */}
        <div className="flex items-center gap-1 pt-2">
          {/* Vote buttons - combined into single chip with separate clickable arrows */}
          <div className="flex items-center gap-0 rounded px-2 py-1.5 hover:bg-gray-100 transition-colors">
            <button className="p-0.5 rounded transition-colors text-gray-600 hover:text-orange-600">
              <ArrowUp className="w-4 h-4" />
            </button>
            <span className="text-xs font-semibold text-gray-900 px-1.5 min-w-[20px] text-center">1</span>
            <button className="p-0.5 rounded transition-colors text-gray-600 hover:text-blue-600">
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>
          
          {/* Comments */}
          <button className="flex items-center gap-1.5 px-2 py-1.5 hover:bg-gray-100 rounded transition-colors text-gray-600 hover:text-gray-900">
            <MessageCircle className="w-4 h-4" />
            <span className="text-xs font-medium">0</span>
          </button>
          
          {/* Save */}
          <button className="flex items-center gap-1.5 px-2 py-1.5 hover:bg-gray-100 rounded transition-colors text-gray-600 hover:text-gray-900">
            <Bookmark className="w-4 h-4" />
          </button>
          
          {/* Share */}
          <button className="flex items-center gap-1.5 px-2 py-1.5 hover:bg-gray-100 rounded transition-colors text-gray-600 hover:text-gray-900">
            <Share2 className="w-4 h-4" />
            <span className="text-xs font-medium">Share</span>
          </button>
        </div>
      </div>
    </div>
  )
}

