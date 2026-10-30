'use client'

import React from 'react'
import Image from 'next/image'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { getImageUrl } from '@/lib/image-utils'
import { renderTextWithLinks } from './render-text-with-links'
import { getMockContent } from './mock-content'

interface GoogleBusinessPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

/**
 * A Google Business Profile update as it shows under "Updates" on the
 * business's profile in Search and Maps: the business name, the one photo
 * (the publisher sends at most one), then the text. Only standard updates are
 * published, so there is no event or offer header and no button.
 */
export const GoogleBusinessPreview = React.memo(function GoogleBusinessPreview({ post, account, theme = 'light' }: GoogleBusinessPreviewProps) {
  const mock = getMockContent('google_business')
  const text = post.content?.text?.trim() ? post.content.text : ('text' in mock ? mock.text : '')
  const photo = (post.content?.mediaUrls || []).find(Boolean)
  const name = account.accountName || 'Business'
  const isDark = theme === 'dark'
  const muted = isDark ? 'text-[#9AA0A6]' : 'text-[#70757A]'

  return (
    <div className={`${isDark ? 'bg-[#202124]' : 'bg-[#F1F3F4]'} flex flex-col h-full`}>
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <div className={`rounded-xl overflow-hidden ${isDark ? 'bg-[#303134] text-[#E8EAED]' : 'bg-white text-[#202124]'}`}>
          <div className="flex items-center gap-3 px-4 pt-3.5 pb-3">
            <Avatar className="w-9 h-9 flex-shrink-0">
              <AvatarImage src={account.profileImageUrl} />
              <AvatarFallback className="bg-[#1A73E8] text-white">{name.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="truncate text-[15px] font-medium">{name}</div>
              <div className={`text-[12.5px] ${muted}`}>now</div>
            </div>
            <Image src="/google-business-logo.png" alt="Google Business Profile" width={22} height={22} className="ml-auto" />
          </div>
          {photo && (
            <div className="relative aspect-[4/3]">
              <Image src={getImageUrl(photo) || photo} alt="" fill className="object-cover" sizes="400px" unoptimized />
            </div>
          )}
          {text && (
            <p className="px-4 pt-3 pb-4 whitespace-pre-wrap break-words text-[14px] leading-[1.45]">{renderTextWithLinks(text, isDark)}</p>
          )}
        </div>
      </div>
    </div>
  )
})
