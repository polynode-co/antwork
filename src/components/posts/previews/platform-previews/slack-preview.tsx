'use client'

import React from 'react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { getImageUrl } from '@/lib/image-utils'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'
import { getMockContent } from './mock-content'
import { effectiveSlackChannel } from '@/lib/platforms/slack/channels'

interface SlackPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

/**
 * A Slack message in the connected channel, as its members see it: posted as
 * the person who connected the channel (whose Slack name Antwork does not
 * read, so "You"), the text first and its files under it, one message.
 */
export const SlackPreview = React.memo(function SlackPreview({ post, account, mediaTypes, theme = 'light' }: SlackPreviewProps) {
  const mock = getMockContent('slack')
  const text = post.content?.text?.trim() ? post.content.text : ('text' in mock ? mock.text : '')
  const mediaUrls = React.useMemo(() => [...new Set(post.content?.mediaUrls || [])].slice(0, 10), [post.content?.mediaUrls])
  // The post's own channel, else the account's default.
  const picked = effectiveSlackChannel(account, post.platformMetadata, account.id)
  const channel = picked ? `#${picked.name || picked.id}` : 'channel'
  const isDark = theme === 'dark'
  const { isVideo, videoSignedUrls } = useVideoHandling(mediaUrls, mediaTypes)
  const muted = isDark ? 'text-[#ababad]' : 'text-[#616061]'

  return (
    <div className={`${isDark ? 'bg-[#1a1d21] text-[#d1d2d3]' : 'bg-white text-[#1d1c1d]'} flex flex-col h-full`}>
      <div className={`flex-shrink-0 px-4 py-3 flex items-center gap-2 border-b ${isDark ? 'border-[#35373b]' : 'border-[#e8e8e8]'}`}>
        <div className="min-w-0">
          <div className="truncate text-[15px] font-bold">{channel}</div>
          <div className={`truncate text-[12px] ${muted}`}>{account.slackTeamName || account.accountName}</div>
        </div>
        <Image src="/slack-logo.svg" alt="Slack" width={22} height={22} className="ml-auto" />
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col justify-end">
        <div className="flex gap-2.5">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${isDark ? 'bg-[#2c2d30]' : 'bg-[#f4ede4]'}`}>
            <Image src="/slack-logo.svg" alt="" width={18} height={18} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[15px] font-bold">You</span>
              <span className={`text-[12px] ${muted}`}>now</span>
            </div>
            {text && <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.45]">{renderTextWithLinks(text, isDark)}</p>}
            {mediaUrls.length > 0 && (
              <div className={`mt-2 grid max-w-[300px] gap-1 ${mediaUrls.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {mediaUrls.map((url) =>
                  isVideo(url) ? (
                    <div key={url} className="relative overflow-hidden rounded-lg bg-black aspect-video">
                      <video src={videoSignedUrls.get(url) || url} className="w-full h-full object-cover" muted playsInline controls preload="metadata" />
                    </div>
                  ) : (
                    <div key={url} className={`relative overflow-hidden rounded-lg ${mediaUrls.length === 1 ? 'aspect-[4/3]' : 'aspect-square'}`}>
                      <Image src={getImageUrl(url) || url} alt="" fill className="object-cover" sizes="300px" unoptimized />
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
})
