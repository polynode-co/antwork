'use client'

import React from 'react'
import Image from 'next/image'
import { Eye } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { getImageUrl } from '@/lib/image-utils'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'
import { getMockContent } from './mock-content'

interface TelegramPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

/**
 * A Telegram channel post as subscribers see it: the channel's name on the
 * bubble, the media first (one file, or an album of up to ten), then the
 * text as plain text, which is how the publisher sends it (no parse_mode).
 */
export const TelegramPreview = React.memo(function TelegramPreview({ post, account, mediaTypes, theme = 'light' }: TelegramPreviewProps) {
  const mock = getMockContent('telegram')
  const text = post.content?.text?.trim() ? post.content.text : ('text' in mock ? mock.text : '')
  const mediaUrls = React.useMemo(() => [...new Set(post.content?.mediaUrls || [])].slice(0, 10), [post.content?.mediaUrls])
  const name = account.accountName || account.accountHandle || 'Channel'
  const isDark = theme === 'dark'
  const { isVideo, videoSignedUrls } = useVideoHandling(mediaUrls, mediaTypes)

  const bubble = isDark ? 'bg-[#182533] text-white' : 'bg-white text-black'
  const muted = isDark ? 'text-[#6d7f8f]' : 'text-[#8e9aa6]'

  return (
    <div className={`${isDark ? 'bg-[#0e1621]' : 'bg-[#dce7ef]'} flex flex-col h-full`}>
      <div className={`flex-shrink-0 px-4 py-3 flex items-center gap-3 ${isDark ? 'bg-[#17212b]' : 'bg-white'}`}>
        <Avatar className="w-9 h-9 flex-shrink-0">
          <AvatarImage src={account.profileImageUrl} />
          <AvatarFallback className="bg-[#3390ec] text-white">{name.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className={`truncate text-[15px] font-semibold ${isDark ? 'text-white' : 'text-black'}`}>{name}</div>
          <div className={`text-[13px] ${muted}`}>channel</div>
        </div>
        <Image src="/telegram-logo.svg" alt="Telegram" width={24} height={24} className="ml-auto" />
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 flex flex-col justify-end">
        <div className={`max-w-[92%] rounded-2xl rounded-bl-md overflow-hidden ${bubble}`}>
          {mediaUrls.length > 0 && (
            <div className={`grid gap-[2px] ${mediaUrls.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {mediaUrls.map((url) =>
                isVideo(url) ? (
                  <div key={url} className="relative bg-black aspect-video">
                    <video src={videoSignedUrls.get(url) || url} className="w-full h-full object-cover" muted playsInline controls preload="metadata" />
                  </div>
                ) : (
                  <div key={url} className={`relative ${mediaUrls.length === 1 ? 'aspect-[4/3]' : 'aspect-square'}`}>
                    <Image src={getImageUrl(url) || url} alt="" fill className="object-cover" sizes="300px" unoptimized />
                  </div>
                ),
              )}
            </div>
          )}
          <div className="px-3 pt-2 pb-1.5">
            <div className="text-[14px] font-semibold text-[#3390ec] truncate">{name}</div>
            {text && (
              <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-[1.35]">{renderTextWithLinks(text, isDark)}</p>
            )}
            <div className={`mt-1 flex items-center justify-end gap-1 text-[12px] ${muted}`}>
              <Eye className="w-3.5 h-3.5" />
              <span>1</span>
              <span className="ml-1">now</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
})
