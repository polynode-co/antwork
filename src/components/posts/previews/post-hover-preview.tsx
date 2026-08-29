'use client'

import React, { useState, useRef, useEffect } from 'react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { cn, renderBoldText } from '@/lib/utils'
import Image from 'next/image'
import { FileText, Play } from 'lucide-react'
import { getImageUrl } from '@/lib/image-utils'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { detectMediaTypeFromPath } from '@/lib/platforms/common/media-specs'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { StatusChip, type PostStatus } from '@/components/ui/app-surface'
import { useTranslations, useLocale } from 'next-intl'

/** Card geometry, shared by the placement maths and the rendered element. */
const PREVIEW_WIDTH = 320
const PREVIEW_HEIGHT = 400
const EDGE_PADDING = 16

// Single-account posts have exactly one bound platform. Returns it (or []).
const getPostPlatforms = (post: ScheduledPost, socialAccounts: SocialAccount[] = []): string[] => {
  if (post.platform) return [post.platform]
  if (post.accountId) {
    const account = socialAccounts.find(acc => acc.id === post.accountId)
    if (account?.platform) return [account.platform]
  }
  return []
}

/**
 * The hover card behind a calendar event.
 *
 * Same vocabulary as the post details modal it previews: paper on an ink
 * border with the hard offset shadow, a band header strip carrying the mono
 * eyebrow and the status chip, and the caption on a flame rail. It floats and
 * there is only ever one on screen, so unlike a month cell it earns the lift.
 */
interface PostHoverPreviewWrapperProps {
  post: ScheduledPost
  /** The status the calendar already resolved — kept as one source of truth. */
  status: PostStatus
  children: React.ReactNode
  className?: string
}

export function PostHoverPreviewWrapper({
  post,
  status,
  children,
  className = ''
}: PostHoverPreviewWrapperProps) {
  const { socialAccounts } = useSocialAccounts()
  const t = useTranslations('calendarPage')
  const tDetails = useTranslations('posts.details')
  const locale = useLocale()
  const [isVisible, setIsVisible] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0, maxHeight: PREVIEW_HEIGHT, showAbove: false })
  const timeoutRef = useRef<NodeJS.Timeout | null>(null)

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  const handleMouseEnter = (e: React.MouseEvent<HTMLElement>) => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }

    const rect = e.currentTarget.getBoundingClientRect()

    const dotTopInViewport = rect.top
    const dotBottomInViewport = rect.bottom
    const viewportHeight = window.innerHeight
    const viewportMidpoint = viewportHeight / 2

    let top: number
    let maxHeight = PREVIEW_HEIGHT
    let showAbove = false
    let left = rect.left + rect.width / 2

    if (dotTopInViewport < viewportMidpoint) {
      // Upper half - show below
      top = dotBottomInViewport + EDGE_PADDING
      const availableSpace = viewportHeight - top - EDGE_PADDING
      maxHeight = Math.max(200, Math.min(PREVIEW_HEIGHT, availableSpace))
    } else {
      // Lower half - show above: anchor bottom edge near the dot
      showAbove = true
      top = dotTopInViewport - EDGE_PADDING
      const availableSpace = dotTopInViewport - EDGE_PADDING
      maxHeight = Math.max(200, Math.min(PREVIEW_HEIGHT, availableSpace))
    }

    // Check if preview would go off screen to the right
    if (left + PREVIEW_WIDTH / 2 > window.innerWidth) {
      left = window.innerWidth - PREVIEW_WIDTH / 2 - EDGE_PADDING
    }

    // Check if preview would go off screen to the left
    if (left - PREVIEW_WIDTH / 2 < 0) {
      left = PREVIEW_WIDTH / 2 + EDGE_PADDING
    }

    setPosition({ top, left, maxHeight, showAbove })
    setIsVisible(true)
  }

  const handleMouseLeave = () => {
    timeoutRef.current = setTimeout(() => {
      setIsVisible(false)
    }, 150)
  }

  const handlePreviewMouseEnter = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }
    setIsVisible(true)
  }

  const handlePreviewMouseLeave = () => {
    setIsVisible(false)
  }

  const mediaUrls = post.content?.mediaUrls ?? []
  const hasMedia = mediaUrls.length > 0
  const platform = getPostPlatforms(post, socialAccounts)[0]
  const logoPath = platform ? getPlatformLogo(platform) : null
  const caption = post.content?.text?.trim() || ''
  const hashtags = post.content?.hashtags ?? []

  const dayLabel = post.scheduledFor.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
  const timeLabel = `${String(post.scheduledFor.getHours()).padStart(2, '0')}:${String(
    post.scheduledFor.getMinutes()
  ).padStart(2, '0')}`

  return (
    <>
      <div
        className={`relative ${className}`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {children}
      </div>

      {isVisible && (
        <div
          className="fixed z-[100] pointer-events-auto"
          style={{
            top: `${position.top}px`,
            left: `${position.left}px`,
            transform: position.showAbove ? 'translateX(-50%) translateY(-100%)' : 'translateX(-50%)',
            maxHeight: `${position.maxHeight}px`,
          }}
          onMouseEnter={handlePreviewMouseEnter}
          onMouseLeave={handlePreviewMouseLeave}
        >
          <div
            className="w-[320px] flex flex-col overflow-hidden bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)]"
            style={{ maxHeight: `${position.maxHeight}px` }}
          >
            {/* Header: what it is, where it goes, when */}
            <div className="shrink-0 flex flex-col gap-[9px] px-3.5 py-3 bg-band border-b-[1.5px] border-ink">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#8C857D]">
                  {t('preview.eyebrow')}
                </span>
                <StatusChip status={status} label={t(`status.${status}`)} />
              </div>

              <div className="flex items-center gap-[9px] min-w-0">
                {logoPath && platform && (
                  <span className="w-[22px] h-[22px] shrink-0 flex items-center justify-center bg-paper border border-[#D8D3C9] rounded-[3px]">
                    <Image
                      src={logoPath}
                      alt={platform}
                      width={12}
                      height={12}
                      className="object-contain"
                      unoptimized
                    />
                  </span>
                )}
                {platform && (
                  <span className="font-sans text-[12.5px] font-semibold text-ink truncate">
                    {getPlatformDisplayName(platform)}
                  </span>
                )}
                <span className="ml-auto shrink-0 font-mono text-[10.5px] text-ink-muted tabular-nums whitespace-nowrap">
                  {dayLabel} · {timeLabel}
                </span>
              </div>
            </div>

            {/* Caption, tags, attachments */}
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 px-3.5 py-3">
              <div className="pl-3 border-l-2 border-flame">
                <p
                  className={cn(
                    'font-sans text-[13px] leading-[21px] whitespace-pre-wrap break-words',
                    caption ? 'text-ink' : 'text-ink-faint'
                  )}
                >
                  {caption ? renderBoldText(caption) : t('noCaption')}
                </p>
              </div>

              {hashtags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pl-3">
                  {hashtags.map((tag, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 bg-band border border-rule rounded-[3px] font-mono text-[10.5px] text-ink-soft"
                    >
                      {tag.startsWith('#') ? tag : `#${tag}`}
                    </span>
                  ))}
                </div>
              )}

              {hasMedia && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
                      {tDetails('mediaLabel')}
                    </span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-muted">
                      {tDetails('mediaCount', { count: mediaUrls.length })}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {mediaUrls.slice(0, 4).map((url, index) => {
                      let path = url

                      if (url.startsWith('/api/image/proxy?url=')) {
                        const decodedUrl = decodeURIComponent(url.split('url=')[1] || '')
                        path = decodedUrl
                      }

                      const pathMatch = path.match(/\/o\/(.+?)(\?|$)/) || path.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                      const extractedPath = pathMatch ? decodeURIComponent(pathMatch[1]) : path

                      const mediaType = detectMediaTypeFromPath(extractedPath) || detectMediaTypeFromPath(url)
                      const isVideo = mediaType === 'video'
                      const isImage = mediaType === 'image' || mediaType === 'gif'

                      const imageUrl = isImage ? getImageUrl(url) || url : url

                      return (
                        <div
                          key={index}
                          className="relative aspect-square overflow-hidden bg-band border border-[#D8D3C9] rounded-[3px]"
                        >
                          {isVideo ? (
                            <>
                              <video
                                src={url}
                                className="w-full h-full object-cover"
                                muted
                                preload="metadata"
                              />
                              <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                                <span className="w-5 h-5 flex items-center justify-center bg-paper/95 rounded-full">
                                  <Play className="w-2.5 h-2.5 text-ink ml-[1px]" />
                                </span>
                              </span>
                            </>
                          ) : isImage ? (
                            <Image
                              src={imageUrl}
                              alt={`${tDetails('mediaLabel')} ${index + 1}`}
                              fill
                              className="object-cover"
                              sizes="72px"
                              unoptimized
                              onError={(e) => {
                                const target = e.target as HTMLImageElement;
                                target.style.display = 'none';
                              }}
                            />
                          ) : (
                            <span className="w-full h-full flex items-center justify-center text-[#8C857D]">
                              <FileText className="w-4 h-4" />
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
