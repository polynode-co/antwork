'use client'

import React, { useState, useRef, useEffect } from 'react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { cn, renderBoldText } from '@/lib/utils'
import Image from 'next/image'
import { CalendarClock, CircleCheck, CircleDashed, FileText, Hourglass, Play, Smartphone, TriangleAlert, type LucideIcon } from 'lucide-react'
import { getImageUrl } from '@/lib/image-utils'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { detectMediaTypeFromPath } from '@/lib/platforms/common/media-specs'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { type PostStatus } from '@/components/ui/app-surface'
import { accountLabel } from '@/lib/platforms/display-handle'
import { STATUS_TONE } from '@/components/calendar/calendar-status'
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
 * Status as the Posts v3 table writes it, an icon and words, in the colour the
 * calendar entry behind the card carries (`STATUS_TONE`).
 */
const STATUS_LOOK: Record<PostStatus, { icon: LucideIcon; className: string }> = {
  published: { icon: CircleCheck, className: 'text-ok' },
  scheduled: { icon: CalendarClock, className: 'text-info' },
  pending_approval: { icon: Hourglass, className: 'text-flame' },
  waiting_in_app: { icon: Smartphone, className: 'text-flame' },
  draft: { icon: CircleDashed, className: 'text-ink-muted' },
  failed: { icon: TriangleAlert, className: 'text-danger' },
  unknown: { icon: TriangleAlert, className: 'text-ink-muted' },
}

/**
 * The hover card behind a calendar event, in the v3 language of the post
 * details page it leads to: white on a thin rule with 6px corners, the account
 * and its network on top with the status in words, the time in mono, then the
 * caption and its media. It floats over the grid, so it keeps one soft shadow.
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
  const account = post.accountId ? socialAccounts.find((a) => a.id === post.accountId) ?? null : null
  const StatusIcon = STATUS_LOOK[status].icon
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
            className="w-[320px] flex flex-col overflow-hidden bg-white border border-rule rounded-[8px] shadow-[0_16px_40px_-16px_rgba(20,20,20,0.28)]"
            style={{ maxHeight: `${position.maxHeight}px` }}
          >
            {/* The status colour along the top, as on the entry it came from. */}
            <div className={cn('shrink-0 h-[3px]', STATUS_TONE[status].bar)} aria-hidden />
            {/* Header: where it goes, what state it is in, when */}
            <div className="shrink-0 flex flex-col gap-1.5 px-3.5 pt-3 pb-2.5 border-b border-rule">
              <div className="flex items-center gap-2 min-w-0">
                {logoPath && platform && (
                  <Image src={logoPath} alt="" width={14} height={14} className="shrink-0 object-contain" unoptimized />
                )}
                <span className="min-w-0 truncate font-sans text-[13px] font-medium text-ink">
                  {account ? accountLabel(account) : platform ? getPlatformDisplayName(platform) : ''}
                </span>
                <span className={cn('ml-auto flex shrink-0 items-center gap-1.5 font-sans text-[12px]', status === 'failed' || status === 'scheduled' || status === 'pending_approval' ? STATUS_TONE[status].text : 'text-ink-soft')}>
                  <StatusIcon className={cn('w-3.5 h-3.5', STATUS_LOOK[status].className)} aria-hidden />
                  {t(`status.${status}`)}
                </span>
              </div>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {platform ? `${getPlatformDisplayName(platform)} · ` : ''}
                {dayLabel} · {timeLabel}
              </span>
            </div>

            {/* Caption, tags, attachments */}
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 px-3.5 py-3">
              <p
                className={cn(
                  'font-sans text-[13px] leading-[20px] whitespace-pre-wrap break-words line-clamp-6',
                  caption ? 'text-ink' : 'text-ink-faint'
                )}
              >
                {caption ? renderBoldText(caption) : t('noCaption')}
              </p>

              {hashtags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {hashtags.map((tag, idx) => (
                    <span
                      key={idx}
                      className="font-mono text-[11px] text-ink-muted"
                    >
                      {tag.startsWith('#') ? tag : `#${tag}`}
                    </span>
                  ))}
                </div>
              )}

              {hasMedia && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-warm">
                    {tDetails('mediaCount', { count: mediaUrls.length })}
                  </span>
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
                          className="relative aspect-square overflow-hidden bg-band border border-rule rounded-[4px]"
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
