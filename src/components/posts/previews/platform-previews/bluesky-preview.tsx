'use client'

import React, { useEffect, useState } from 'react'
import Image from 'next/image'
import { Heart, MessageCircle, MoreHorizontal, Repeat2 } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { getImageUrl } from '@/lib/image-utils'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'
import { getMockContent } from './mock-content'
import { extractUrls, getDomain } from './link-utils'

interface LinkMetadata {
  title?: string
  description?: string
  image?: string
  url: string
}

interface BlueskyPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

/**
 * A Bluesky post as it will appear: up to four images in a grid, one video,
 * or, for a post with a link and no media, the link card the publisher builds
 * from the page's Open Graph tags (`bluesky/link-card.ts`). The card uses the
 * FIRST link, which is the one the publisher picks.
 */
export const BlueskyPreview = React.memo(function BlueskyPreview({ post, account, mediaTypes, theme = 'light' }: BlueskyPreviewProps) {
  const mock = getMockContent('bluesky')
  const text = post.content?.text?.trim() ? post.content.text : ('text' in mock ? mock.text : '')
  const mediaUrls = React.useMemo(() => [...new Set(post.content?.mediaUrls || [])], [post.content?.mediaUrls])
  const hasMedia = mediaUrls.length > 0
  const handle = (account.accountHandle || 'you.bsky.social').replace(/^@/, '')
  const displayName = account.accountName || handle
  const isDark = theme === 'dark'
  const { isVideo, videoSignedUrls } = useVideoHandling(mediaUrls, mediaTypes)

  const firstUrl = extractUrls(text)[0] ?? null
  const [card, setCard] = useState<LinkMetadata | null>(null)

  useEffect(() => {
    if (!firstUrl || hasMedia) {
      setCard(null)
      return
    }
    let cancelled = false
    fetch(`/api/link/metadata?url=${encodeURIComponent(firstUrl)}`)
      .then(async (res) => (res.ok ? ((await res.json()) as LinkMetadata) : { url: firstUrl }))
      // error-reporting: log-only — a link card preview is decorative; the
      // domain alone renders instead
      .catch(() => ({ url: firstUrl }))
      .then((data) => {
        if (!cancelled) setCard(data)
      })
    return () => {
      cancelled = true
    }
  }, [firstUrl, hasMedia])

  const ink = isDark ? 'text-white' : 'text-[#0b0f14]'
  const muted = isDark ? 'text-[#8c9eb2]' : 'text-[#6f869f]'
  const border = isDark ? 'border-[#2e4052]' : 'border-[#d4dbe2]'
  const images = mediaUrls.filter((url) => !isVideo(url)).slice(0, 4)
  const video = mediaUrls.find((url) => isVideo(url))

  return (
    <div className={`${isDark ? 'bg-[#161e27]' : 'bg-white'} flex flex-col h-full`}>
      <div className={`flex-shrink-0 px-4 py-3 flex items-center justify-center border-b ${border}`}>
        <Image src="/bluesky-logo.svg" alt="Bluesky" width={28} height={25} />
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className={`px-4 py-3 border-b ${border}`}>
          <div className="flex items-start gap-3">
            <Avatar className="w-10 h-10 flex-shrink-0">
              <AvatarImage src={account.profileImageUrl} />
              <AvatarFallback className="bg-[#1185fe] text-white">{displayName.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1 text-[15px] leading-tight">
                <span className={`font-semibold truncate ${ink}`}>{displayName}</span>
                <span className={`truncate ${muted}`}>@{handle} · 1m</span>
              </div>
              <p className={`mt-1 whitespace-pre-wrap break-words text-[15px] leading-[1.35] ${ink}`}>
                {renderTextWithLinks(text, isDark)}
              </p>

              {video ? (
                <div className="mt-2 rounded-lg overflow-hidden bg-black aspect-video">
                  <video src={videoSignedUrls.get(video) || video} className="w-full h-full object-cover" muted playsInline controls preload="metadata" />
                </div>
              ) : images.length > 0 ? (
                <div className={`mt-2 grid gap-1 rounded-lg overflow-hidden ${images.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {images.map((url) => (
                    <div key={url} className={`relative ${images.length === 1 ? 'aspect-[4/3]' : 'aspect-square'}`}>
                      <Image src={getImageUrl(url) || url} alt="" fill className="object-cover" sizes="300px" unoptimized />
                    </div>
                  ))}
                </div>
              ) : card ? (
                <div className={`mt-2 rounded-lg overflow-hidden border ${border}`}>
                  {card.image && (
                    <div className="relative w-full aspect-[1.91/1]">
                      <Image
                        src={`/api/image/proxy-external?url=${encodeURIComponent(card.image)}`}
                        alt=""
                        fill
                        className="object-cover"
                        sizes="400px"
                        unoptimized
                      />
                    </div>
                  )}
                  <div className="px-3 py-2">
                    <div className={`text-[13px] ${muted}`}>{getDomain(card.url)}</div>
                    {card.title && <div className={`text-[14px] font-semibold leading-snug ${ink}`}>{card.title}</div>}
                    {card.description && <div className={`text-[13px] line-clamp-2 ${muted}`}>{card.description}</div>}
                  </div>
                </div>
              ) : null}

              <div className={`mt-2 flex items-center justify-between max-w-[300px] ${muted}`}>
                <MessageCircle className="w-[18px] h-[18px]" />
                <Repeat2 className="w-[18px] h-[18px]" />
                <Heart className="w-[18px] h-[18px]" />
                <MoreHorizontal className="w-[18px] h-[18px]" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
})
