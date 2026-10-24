'use client'

import React from 'react'
import Image from 'next/image'
import { Hash } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { getImageUrl } from '@/lib/image-utils'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'
import { getMockContent } from './mock-content'

interface DiscordPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

/**
 * A webhook message as the channel shows it: the webhook's name and avatar
 * with Discord's APP tag, the text, then the attachments stacked below
 * (Discord shows up to ten; the preview draws four).
 */
export const DiscordPreview = React.memo(function DiscordPreview({ post, account, mediaTypes, theme = 'dark' }: DiscordPreviewProps) {
  const mock = getMockContent('discord')
  const text = post.content?.text?.trim() ? post.content.text : ('text' in mock ? mock.text : '')
  const mediaUrls = React.useMemo(() => [...new Set(post.content?.mediaUrls || [])], [post.content?.mediaUrls])
  const name = account.accountName || 'Antwork'
  const isDark = theme === 'dark'
  const { isVideo, videoSignedUrls } = useVideoHandling(mediaUrls, mediaTypes)

  const bg = isDark ? 'bg-[#313338]' : 'bg-white'
  const ink = isDark ? 'text-[#dbdee1]' : 'text-[#313338]'
  const strong = isDark ? 'text-white' : 'text-[#060607]'
  const muted = isDark ? 'text-[#949ba4]' : 'text-[#5c5e66]'
  const border = isDark ? 'border-[#1e1f22]' : 'border-[#e3e5e8]'
  const shown = mediaUrls.slice(0, 4)

  return (
    <div className={`${bg} flex flex-col h-full`}>
      <div className={`flex-shrink-0 px-4 py-3 flex items-center gap-2 border-b ${border}`}>
        <Image src="/discord-logo.svg" alt="Discord" width={22} height={22} />
        <Hash className={`w-4 h-4 ${muted}`} aria-hidden />
        <span className={`text-[15px] font-semibold ${strong}`}>announcements</span>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        <div className="flex items-start gap-3">
          <Avatar className="w-10 h-10 flex-shrink-0">
            <AvatarImage src={account.profileImageUrl} />
            <AvatarFallback className="bg-[#5865f2] text-white">{name.charAt(0).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 leading-tight">
              <span className={`font-medium text-[15px] truncate ${strong}`}>{name}</span>
              <span className="rounded-[3px] bg-[#5865f2] px-1 text-[10px] font-semibold leading-[15px] text-white">APP</span>
              <span className={`text-[12px] ${muted}`}>Today</span>
            </div>
            <p className={`mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-[1.375] ${ink}`}>
              {renderTextWithLinks(text, isDark)}
            </p>
            {shown.length > 0 && (
              <div className="mt-2 flex flex-col gap-1 max-w-[320px]">
                {shown.map((url) =>
                  isVideo(url) ? (
                    <div key={url} className="rounded-lg overflow-hidden bg-black aspect-video">
                      <video src={videoSignedUrls.get(url) || url} className="w-full h-full object-cover" muted playsInline controls preload="metadata" />
                    </div>
                  ) : (
                    <div key={url} className="relative rounded-lg overflow-hidden aspect-[4/3]">
                      <Image src={getImageUrl(url) || url} alt="" fill className="object-cover" sizes="320px" unoptimized />
                    </div>
                  ),
                )}
                {mediaUrls.length > shown.length && (
                  <span className={`text-[12px] ${muted}`}>+{mediaUrls.length - shown.length}</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
})
