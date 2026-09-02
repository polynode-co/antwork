'use client'

import React, { useState, useMemo } from 'react'
import Image from 'next/image'
import { reportClientFailure } from '@/lib/client-failure';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { ScheduledPost, SocialAccount, PlatformError } from '@/types/database'
import {
  Heart,
  MessageCircle,
  Repeat2,
  Bookmark,
  ExternalLink,
  Lightbulb,
  Play,
  AlertCircle,
  Pencil,
  Trash2,
  MousePointerClick,
  Users,
  Film,
  Copy,
  X,
  Send,
} from 'lucide-react'
import {
  getPostPlatformAccounts,
  getPublishedUrl,
  getPostOverallStatus,
  formatMetricNumber,
} from '@/components/posts/shared/table-utils'
import { getImageUrl } from '@/lib/image-utils'
import { refreshCadence } from '@/lib/metrics/refresh-cadence'
import { getPlatformLogo, getPlatformDisplayName, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { MediaPreviewDialog } from './media-preview-dialog'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { canDeletePost, canEditOrDeletePost } from '@/lib/utils'
import { useRouter } from 'next/navigation'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations, useLocale } from 'next-intl'
import { translatePlatformError } from '@/lib/error-translations'

interface PostPreviewModalProps {
  post: ScheduledPost | null
  socialAccounts?: SocialAccount[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onUpdate?: () => void | Promise<void>
  /**
   * Show the modal for THIS platform rather than the post's bound account.
   *
   * Set by surfaces that list one row per platform — the analytics table — so a
   * post carrying metrics for a platform it is no longer bound to opens as the
   * row the reader clicked. Omit it everywhere else and the bound account wins,
   * which is what every other caller wants.
   */
  platform?: string
}

/**
 * Coerce whatever shape a timestamp arrives in, or give up honestly.
 *
 * Returns NULL when it cannot read the value. It used to return `new Date()` on
 * both the missing and the unrecognised branch, which meant the Performance
 * card's "Synced" line and the "Metrics synced" timeline row rendered the moment
 * the modal was opened — every post looked freshly synced, always, and the
 * clock moved every time you reopened it.
 *
 * The unrecognised shape was real and specific: a Firestore Admin timestamp that
 * has been through JSON serialisation arrives as `{_seconds, _nanoseconds}`. The
 * underscore is the whole bug — `'seconds' in timestamp` is false, so it fell to
 * the default. `database-service.ts` and two API routes already handle `_seconds`;
 * this helper was the copy that did not.
 *
 * Never reintroduce a `new Date()` fallback here. A missing timestamp must render
 * as absent, not as now: "we have no reading" and "we read it this second" are
 * opposite facts, and defaulting to now asserts the more reassuring one.
 */
const toDate = (
  timestamp:
    | Date
    | string
    | { toDate: () => Date; seconds?: number }
    | { seconds: number }
    | { _seconds: number }
    | null
    | undefined
): Date | null => {
  if (!timestamp) return null
  if (timestamp instanceof Date) return Number.isNaN(timestamp.getTime()) ? null : timestamp
  if (typeof timestamp === 'string') {
    const parsed = new Date(timestamp)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  if (typeof timestamp === 'object' && 'toDate' in timestamp && typeof timestamp.toDate === 'function') {
    return timestamp.toDate()
  }
  if (typeof timestamp === 'object' && 'seconds' in timestamp && typeof timestamp.seconds === 'number') {
    return new Date(timestamp.seconds * 1000)
  }
  // The JSON-serialised Admin SDK shape. See the note above.
  if (typeof timestamp === 'object' && '_seconds' in timestamp && typeof timestamp._seconds === 'number') {
    return new Date(timestamp._seconds * 1000)
  }
  return null
}

/** A mono section label — the same one the compose panels and settings use. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
      {children}
    </span>
  )
}

/** The small mono figure opposite a section label: a count, a sync time. */
function SectionMeta({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-muted">
      {children}
    </span>
  )
}

/** One row of the timeline: dot, what happened, when. */
// `value` is nullable because `stamp` now returns null for a timestamp it cannot
// read. A row with no date is not worth drawing, and drawing one with a
// stand-in date would put an invented fact next to three real ones.
function TimelineRow({ label, value, active }: { label: string; value: string | null; active?: boolean }) {
  if (!value) return null
  return (
    <div className="flex items-center gap-[11px]">
      <span className={cn('w-[6px] h-[6px] shrink-0 rounded-full', active ? 'bg-flame' : 'bg-[#D8D3C9]')} />
      <span className={cn('flex-1 min-w-0 font-sans text-[12.5px]', active ? 'font-semibold text-ink' : 'text-ink-soft')}>
        {label}
      </span>
      <span className="font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap">{value}</span>
    </div>
  )
}

export function PostPreviewModal({
  post,
  socialAccounts = [],
  open,
  onOpenChange,
  onUpdate,
  platform: platformOverride,
}: PostPreviewModalProps) {
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const locale = useLocale()
  const { user } = useAuth()
  const t = useTranslations('posts.errors')
  const tDetails = useTranslations('posts.details')
  const tDelete = useTranslations('posts.delete')
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [isCommenting, setIsCommenting] = useState(false)

  const canEdit = post ? canEditOrDeletePost(post) : false
  const canDelete = post ? canDeletePost(post) : false

  const handleEdit = () => {
    if (!post || !canEdit) return
    onOpenChange(false)
    router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)
  }

  /**
   * Both "Duplicate" and "Post again" land here. The compose page already has
   * a reuse flow (`?reuse=true`): it loads the content and drops the post id,
   * so what gets saved is a new draft rather than an edit of this one.
   */
  const handleReuse = () => {
    if (!post) return
    onOpenChange(false)
    router.push(`/workspace/${workspaceId}/compose?postId=${post.id}&reuse=true`)
  }

  const handleDelete = async (confirm?: { deleteFromPlatforms: string[] }) => {
    if (!post || !user?.uid) return
    setIsDeleting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({
          postId: post.id,
          userId: user.uid,
          deleteFromPlatforms: confirm?.deleteFromPlatforms?.length ? confirm.deleteFromPlatforms : undefined,
        }),
      })
      if (response.ok) {
        toast.success(tDelete('success'))
        onOpenChange(false)
        if (onUpdate) await onUpdate()
      } else {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const data = await response.json().catch(() => ({}))
        toast.error((data as { error?: string })?.error || tDelete('error'))
      }
    } catch (error) {
      reportClientFailure(error, 'post_preview_modal.delete')
      toast.error(tDelete('error'))
    } finally {
      setIsDeleting(false)
      setShowDeleteConfirmation(false)
    }
  }

  const handleComment = async () => {
    if (!post || !user?.uid || !commentText.trim()) return
    setIsCommenting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ postId: post.id, text: commentText.trim() }),
      })
      // error-reporting: log-only — the body of a non-OK response may not be JSON;
      // the empty object feeds the message fallback below
      const data = await response.json().catch(() => ({}))
      if (response.ok) {
        toast.success(tDetails('commentSuccess'))
        setCommentText('')
      } else {
        toast.error((data as { error?: string })?.error || tDetails('commentError'))
      }
    } catch (error) {
      reportClientFailure(error, 'post_preview_modal.comment')
      toast.error(tDetails('commentError'))
    } finally {
      setIsCommenting(false)
    }
  }

  const platformAccounts = useMemo(() => {
    if (!post) return []
    return getPostPlatformAccounts(post, socialAccounts)
  }, [post, socialAccounts])

  const computedStatus = useMemo(() => {
    if (!post) return 'scheduled'
    const overall = getPostOverallStatus(post)
    return overall === 'success' ? 'published' : overall
  }, [post])

  const contentText = post?.content.text || ''

  if (!post) return null

  /**
   * Which platform this modal is about.
   *
   * Normally the post's one bound account. But a caller can open the modal FOR
   * A SPECIFIC PLATFORM, and the analytics table has to: posts published before
   * the single-account migration still carry `platformMetrics` for platforms
   * they are no longer bound to, so the table legitimately shows one row per
   * set of metrics. Clicking the LinkedIn row of a post now bound to X used to
   * open an X post — different handle, different link, different numbers, no
   * explanation.
   */
  const platform = platformOverride || platformAccounts[0]?.platform || post.platform || ''
  /**
   * Only the bound platform has a connected account. For an archived one there
   * is no handle and no published URL, and the header already degrades to the
   * platform name when `account` is null.
   */
  const isBoundPlatform = !platformOverride || platformOverride === (platformAccounts[0]?.platform || post.platform)
  const account = isBoundPlatform ? platformAccounts[0]?.account || null : null
  const platformName = platform ? getPlatformDisplayName(platform) : ''
  const platformLogo = platform ? getPlatformLogo(platform) : null
  const publishedUrl = platform ? getPublishedUrl(post, platform, account) : null

  // Commenting is LinkedIn-only and needs a published post URN to target.
  const linkedinStatus = post.platformStatus?.linkedin
  const linkedinPostUrn =
    linkedinStatus && typeof linkedinStatus === 'object' && 'postId' in linkedinStatus
      ? (linkedinStatus as { postId?: string }).postId
      : undefined
  const canComment =
    post.platform === 'linkedin' && computedStatus === 'published' && !!linkedinPostUrn

  // The one platform's failure, shown inline. There is no second account to
  // collapse it against, so hiding it behind a chevron only costs a click.
  const boundStatus = platform
    ? post.platformStatus?.[platform as keyof typeof post.platformStatus]
    : undefined
  const errorDetails =
    typeof boundStatus === 'object' && boundStatus !== null && 'status' in boundStatus && boundStatus.status === 'failed'
      ? translatePlatformError(boundStatus as PlatformError, t)
      : null

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[], clickedIndex: number) => {
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: Math.min(clickedIndex, mediaUrls.length - 1) })
    }
  }

  const dateLocale = locale === 'es' ? 'es-ES' : 'en-US'
  // Both return null rather than a placeholder date when the value is unreadable.
  // Every call site already guards on the underlying field, so a null here means
  // the field was present but malformed — render nothing rather than a number
  // that looks like a real reading.
  const stamp = (value: Parameters<typeof toDate>[0]) => {
    const d = toDate(value)
    if (!d) return null
    const date = d.toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' })
    const time = d.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })
    return `${date} · ${time}`
  }
  const longStamp = (value: Parameters<typeof toDate>[0]) => {
    const d = toDate(value)
    if (!d) return null
    const date = d.toLocaleDateString(dateLocale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    const time = d.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
    return `${date} · ${time}`
  }

  // Rendered only when the stored value actually parses. `metricsUpdatedAt`
  // being present is not enough — it arrives JSON-serialised from the API as
  // `{_seconds}`, and reading it wrongly is what used to print the current time.
  const syncedStamp = stamp(post.metricsUpdatedAt)

  // What the reader can expect next, from the cron's own age ladder.
  const cadence = refreshCadence(toDate(post.publishedAt))

  // The dialog opens on a list where every row says "Post details", so the
  // title is the post itself: its first line, which is the hook the user wrote.
  const title = contentText.split('\n').map(l => l.trim()).find(Boolean) || tDetails('untitled')

  const statusKey = `status${computedStatus.charAt(0).toUpperCase() + computedStatus.slice(1)}` as
    'statusDraft' | 'statusScheduled' | 'statusPublished' | 'statusFailed'
  const statusChipStyle =
    computedStatus === 'published' ? 'bg-flame'
    : computedStatus === 'failed' ? 'bg-danger'
    : computedStatus === 'scheduled' ? 'bg-ink'
    : 'bg-[#8C857D]'

  // Resolve the date first, then build the sentence — `longStamp` can return
  // null, and a "Published <invented date>" line is worse than no line.
  const whenKey =
    computedStatus === 'published' ? 'whenPublished'
    : computedStatus === 'failed' ? 'whenFailed'
    : computedStatus === 'draft' ? 'whenDraft'
    : 'whenScheduled'
  const whenDatetime = longStamp(
    computedStatus === 'published' ? post.publishedAt || post.scheduledFor
    : computedStatus === 'draft' ? post.createdAt
    : post.scheduledFor
  )
  const whenLine = whenDatetime ? tDetails(whenKey, { datetime: whenDatetime }) : null

  // Metrics live under the platform being shown. The `Object.values(...)[0]`
  // fallback applies ONLY when no platform was asked for — with an explicit
  // one, showing another platform's numbers under its name is the bug this
  // modal had.
  const metricsEntry = platformOverride
    ? post.platformMetrics?.[platformOverride as keyof typeof post.platformMetrics]
    : (platform ? post.platformMetrics?.[platform as keyof typeof post.platformMetrics] : undefined) ||
      Object.values(post.platformMetrics || {})[0]
  const metrics = metricsEntry?.metrics
  const isPinterest = platform === 'pinterest'
  const secondaryMetrics = metrics
    ? [
        ...(!isPinterest
          ? [
              { key: 'likes', icon: Heart, value: metrics.likes ?? 0, label: tDetails('metricsLikes') },
              { key: 'comments', icon: MessageCircle, value: metrics.comments ?? 0, label: tDetails('metricsComments') },
              { key: 'shares', icon: Repeat2, value: metrics.shares ?? 0, label: tDetails('metricsShares') },
            ]
          : []),
        ...(metrics.saves != null ? [{ key: 'saves', icon: Bookmark, value: metrics.saves, label: tDetails('metricsSaves') }] : []),
        ...(metrics.clicks != null ? [{ key: 'clicks', icon: MousePointerClick, value: metrics.clicks, label: tDetails('metricsClicks') }] : []),
        ...(metrics.reach != null ? [{ key: 'reach', icon: Users, value: metrics.reach, label: tDetails('metricsReach') }] : []),
        ...(metrics.bookmarks != null ? [{ key: 'bookmarks', icon: Bookmark, value: metrics.bookmarks, label: tDetails('metricsBookmarks') }] : []),
      ]
    : []
  const impressions = metrics?.impressions ?? 0
  const hasEngagement = secondaryMetrics.some(m => m.value > 0) || impressions > 0
  const showPerformance = computedStatus === 'published'

  const mediaUrls = post.content.mediaUrls || []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'w-[880px] max-w-[calc(100vw-2rem)] sm:max-w-[880px] max-h-[90vh] overflow-y-auto',
          'p-0 gap-0 bg-paper border-[1.5px] border-ink rounded-[4px]',
          'shadow-[0_6px_0_0_theme(colors.lift)]',
          // DialogContent always appends its own close button. The design puts
          // one in the header instead, so the built-in is hidden.
          '[&>button]:hidden'
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-[22px] py-[17px] border-b-[1.5px] border-ink">
          <div className="flex flex-col items-start gap-[7px] min-w-0">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#8C857D]">
              {tDetails('eyebrow')}
            </span>
            <div className="flex items-center gap-[11px] min-w-0">
              <DialogTitle className="font-ibm-plex text-[20px] font-bold leading-tight text-ink truncate max-w-[560px]">
                {title}
              </DialogTitle>
              <span className={cn('shrink-0 flex items-center gap-[6px] px-[9px] py-1 rounded-[3px]', statusChipStyle)}>
                <span className="w-[5px] h-[5px] rounded-full bg-white" />
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.08em] text-white">
                  {tDetails(statusKey)}
                </span>
              </span>
            </div>
            <DialogDescription className="sr-only">{tDetails('title')}</DialogDescription>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={tDetails('close')}
            className="w-[31px] h-[31px] shrink-0 flex items-center justify-center bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] text-[#8C857D] hover:border-ink hover:text-ink transition-colors"
          >
            <X className="w-[15px] h-[15px]" />
          </button>
        </div>

        {/* Identity — who posted it, when, and where to read it */}
        <div className="flex flex-wrap items-center gap-3 px-[22px] py-[14px] bg-band border-b border-rule">
          <span className="w-[34px] h-[34px] shrink-0 flex items-center justify-center overflow-hidden bg-paper border border-[#D8D3C9] rounded-[4px]">
            {account?.profileImageUrl && !avatarFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={account.profileImageUrl}
                alt=""
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
              />
            ) : platformLogo ? (
              <Image
                src={platformLogo}
                alt=""
                width={15}
                height={15}
                className={cn('w-[15px] h-[15px] object-contain', platformLogoNeedsInvert(platform) && 'brightness-0')}
              />
            ) : (
              <span className="font-mono text-[11px] font-semibold text-ink-muted">
                {(account?.accountName || platform || '?').charAt(0).toUpperCase()}
              </span>
            )}
          </span>
          <div className="flex-1 min-w-[140px] flex flex-col gap-[2px]">
            <span className="font-sans text-[14px] font-semibold text-ink truncate">
              {account
                ? `@${(account.accountHandle || account.accountName).replace(/^@/, '')}`
                : platformName || tDetails('noPlatforms')}
            </span>
            {whenLine && <span className="font-mono text-[10.5px] text-ink-muted">{whenLine}</span>}
          </div>
          {publishedUrl && (
            <a
              href={publishedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 flex items-center gap-[7px] px-[13px] py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12.5px] font-semibold text-ink hover:bg-band transition-colors"
            >
              {tDetails('viewOn', { platform: platformName })}
              <ExternalLink className="w-[13px] h-[13px]" />
            </a>
          )}
        </div>

        {/* Body */}
        <div className="flex flex-col lg:flex-row gap-6 px-[22px] pt-[22px] pb-6">
          {/* Left: what was posted */}
          <div className="flex-1 min-w-0 flex flex-col gap-[22px]">
            {/* Content */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3">
                <SectionLabel>{tDetails('content')}</SectionLabel>
                <SectionMeta>{tDetails('charactersCount', { count: contentText.length })}</SectionMeta>
              </div>
              <div className="pl-4 py-0.5 border-l-2 border-flame">
                <p className="font-sans text-[13.5px] leading-[22px] text-ink whitespace-pre-wrap break-words">
                  {contentText}
                </p>
              </div>
              {((post.content.hashtags && post.content.hashtags.length > 0) ||
                (post.content.mentions && post.content.mentions.length > 0)) && (
                <div className="flex flex-wrap gap-1.5 pl-4">
                  {post.content.hashtags?.map((tag, idx) => (
                    <span
                      key={`tag-${idx}`}
                      className="px-2 py-0.5 bg-band border border-rule rounded-[3px] font-mono text-[10.5px] text-ink-soft"
                    >
                      #{tag}
                    </span>
                  ))}
                  {post.content.mentions?.map((mention, idx) => (
                    <span
                      key={`mention-${idx}`}
                      className="px-2 py-0.5 bg-flame-tint border border-[#F7D6C1] rounded-[3px] font-mono text-[10.5px] text-flame"
                    >
                      @{mention}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Why it failed */}
            {errorDetails && (
              <div className="flex flex-col gap-2.5">
                <SectionLabel>{tDetails('failureLabel')}</SectionLabel>
                <div className="flex flex-col gap-2 p-3.5 bg-[#FCEFEF] border border-[#F5C2C2] rounded-[4px]">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-danger" />
                    <p className="font-sans text-[12.5px] leading-[18px] text-[#9B1C1C]">{errorDetails.errorMessage}</p>
                  </div>
                  {errorDetails.actionableAdvice && (
                    <div className="flex items-start gap-2 pt-2 border-t border-[#F5C2C2]">
                      <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D97706]" />
                      <p className="font-sans text-[12.5px] leading-[18px] text-[#92400E]">{errorDetails.actionableAdvice}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Media */}
            {mediaUrls.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-3">
                  <SectionLabel>{tDetails('mediaLabel')}</SectionLabel>
                  <SectionMeta>{tDetails('mediaCount', { count: mediaUrls.length })}</SectionMeta>
                </div>
                <div className="flex flex-wrap gap-[11px]">
                  {mediaUrls.map((url, idx) => {
                    const hasVideoExt = /\.(mp4|mov|avi|webm)$/i.test(url)
                    const hasImageExt = /\.(jpg|jpeg|png|gif|webp)$/i.test(url)
                    const isVideo = hasVideoExt || /video\//i.test(url)
                    const isImage = !isVideo && (hasImageExt || url.includes('generated-image') || url.includes('firebasestorage'))
                    const imageUrl = getImageUrl(url) || url

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={(e) => handleMediaClick(e, mediaUrls, idx)}
                        aria-label={tDetails('viewMedia', { index: idx + 1 })}
                        className="w-[104px] h-[70px] shrink-0 relative flex items-center justify-center overflow-hidden bg-band border-[1.5px] border-[#D8D3C9] rounded-[4px] hover:border-ink transition-colors"
                      >
                        {isImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={imageUrl}
                            alt=""
                            className="w-full h-full object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                          />
                        ) : isVideo ? (
                          <>
                            <video src={imageUrl} className="w-full h-full object-cover" muted preload="metadata" />
                            <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                              <span className="w-7 h-7 flex items-center justify-center bg-paper/95 rounded-full">
                                <Play className="w-3.5 h-3.5 text-ink ml-0.5" />
                              </span>
                            </span>
                          </>
                        ) : (
                          <span className="flex flex-col items-center gap-1">
                            <Film className="w-5 h-5 text-[#8C857D]" />
                            <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-muted">
                              {tDetails('mediaFile')}
                            </span>
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Comment (LinkedIn, published) */}
            {canComment && (
              <div className="flex flex-col gap-2.5">
                <SectionLabel>{tDetails('commentSectionTitle')}</SectionLabel>
                <textarea
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={tDetails('commentPlaceholder')}
                  rows={3}
                  disabled={isCommenting}
                  className="w-full resize-none px-3 py-2.5 bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[13px] text-ink placeholder:text-[#8C857D] focus:outline-none focus:border-flame disabled:opacity-60"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-sans text-[11.5px] text-ink-muted">{tDetails('commentHint')}</span>
                  <button
                    type="button"
                    onClick={handleComment}
                    disabled={isCommenting || !commentText.trim()}
                    className="shrink-0 flex items-center gap-[7px] px-[13px] py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12.5px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Send className="w-[13px] h-[13px]" />
                    {isCommenting ? tDetails('commenting') : tDetails('commentSubmit')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: how it did, and when it happened */}
          <div className="w-full lg:w-[308px] shrink-0 flex flex-col gap-5">
            {showPerformance && (
              <div className="bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-4 py-3 bg-band border-b-[1.5px] border-ink">
                  <SectionLabel>{tDetails('performance')}</SectionLabel>
                  {syncedStamp && (
                    <SectionMeta>{tDetails('syncedAt', { time: syncedStamp })}</SectionMeta>
                  )}
                </div>
                <div className="flex flex-col gap-4 p-[18px]">
                  <div className="flex items-end gap-3">
                    <span className="font-ibm-plex text-[38px] leading-[38px] font-bold text-ink tabular-nums">
                      {formatMetricNumber(impressions)}
                    </span>
                    <div className="flex-1 min-w-0 flex flex-col gap-[2px]">
                      <span className="font-sans text-[14px] font-semibold text-ink">
                        {tDetails('metricsImpressions')}
                      </span>
                      {!hasEngagement && (
                        <span className="font-sans text-[11.5px] leading-4 text-ink-muted">
                          {tDetails('noEngagementYet', { platform: platformName })}
                        </span>
                      )}
                    </div>
                  </div>

                  {secondaryMetrics.length > 0 && (
                    <>
                      <div className="w-full h-px bg-rule" />
                      <div className="grid grid-cols-4 gap-y-4">
                        {secondaryMetrics.map(({ key, icon: Icon, value, label }) => (
                          <div
                            key={key}
                            className="flex flex-col gap-[5px] px-3 [&:nth-child(4n+1)]:pl-0 border-r border-rule [&:nth-child(4n)]:border-r-0 last:border-r-0"
                          >
                            <span className="flex items-center gap-1.5">
                              <Icon className="w-3 h-3 shrink-0 text-[#8C857D]" />
                              <span className="font-mono text-[9px] tracking-[0.06em] text-[#8C857D] truncate">{label}</span>
                            </span>
                            <span
                              className={cn(
                                'font-mono text-[16px] font-semibold tabular-nums',
                                value > 0 ? 'text-ink' : 'text-[#D8D3C9]'
                              )}
                            >
                              {formatMetricNumber(value)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  {!metrics && (
                    <span className="font-sans text-[11.5px] leading-4 text-ink-muted">
                      {tDetails('metricsComingSoon')}
                    </span>
                  )}

                  {/*
                    When these numbers will move next. The cron ticks 6-hourly but
                    tiers by post age, so a flat "every 6 hours" would be true only
                    for the first two days — this reads the same ladder the cron
                    runs on. See `@/lib/metrics/refresh-cadence`.
                  */}
                  {cadence && (
                    <span className="font-sans text-[11.5px] leading-4 text-ink-muted">
                      {tDetails(`refreshCadence.${cadence}`)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {showPerformance && <div className="w-full h-px bg-rule" />}

            <div className="flex flex-col gap-2.5">
              <SectionLabel>{tDetails('timeline')}</SectionLabel>
              <TimelineRow label={tDetails('timelineCreated')} value={stamp(post.createdAt)} />
              {computedStatus === 'published' ? (
                <TimelineRow
                  label={tDetails('timelinePublished')}
                  value={stamp(post.publishedAt || post.scheduledFor)}
                  active
                />
              ) : (
                <TimelineRow
                  label={tDetails('timelineScheduled')}
                  value={stamp(post.scheduledFor)}
                  active={computedStatus === 'scheduled'}
                />
              )}
              {syncedStamp && (
                <TimelineRow label={tDetails('timelineSynced')} value={syncedStamp} />
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-[22px] py-[14px] bg-band border-t-[1.5px] border-ink">
          <div className="flex items-center gap-[9px]">
            {canDelete && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirmation(true)}
                disabled={isDeleting}
                className="flex items-center gap-[7px] px-[13px] py-[9px] bg-paper border-[1.5px] border-danger rounded-[4px] font-sans text-[12.5px] font-semibold text-danger hover:bg-[#FCEFEF] transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-[13px] h-[13px]" />
                {tDetails('delete')}
              </button>
            )}
          </div>
          {/* Duplicate and "Post again" are the same act — the compose reuse
              flow — so only one of them is ever on screen. An editable post
              gets Edit as its primary and Duplicate beside it; a published one
              cannot be edited, and reusing it IS posting it again. */}
          <div className="flex items-center gap-[9px]">
            {/* Reuse copies the post into compose bound to its CURRENT account.
                From an archived platform's row that would silently target a
                different network than the one on screen, so the action is not
                offered there. */}
            {!isBoundPlatform ? null : canEdit ? (
              <>
                <button
                  type="button"
                  onClick={handleReuse}
                  className="flex items-center gap-[7px] px-[14px] py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12.5px] font-semibold text-ink hover:bg-band transition-colors"
                >
                  <Copy className="w-[13px] h-[13px]" />
                  {tDetails('duplicate')}
                </button>
                <button
                  type="button"
                  onClick={handleEdit}
                  className="flex items-center gap-[7px] px-[15px] py-[9px] bg-flame border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12.5px] font-semibold text-white transition-opacity hover:opacity-90"
                >
                  <Pencil className="w-[13px] h-[13px]" />
                  {tDetails('editPost')}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleReuse}
                className="flex items-center gap-[7px] px-[15px] py-[9px] bg-flame border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12.5px] font-semibold text-white transition-opacity hover:opacity-90"
              >
                <Repeat2 className="w-[13px] h-[13px]" />
                {tDetails('postAgain')}
              </button>
            )}
          </div>
        </div>
      </DialogContent>

      {/* Media Preview Dialog */}
      {previewMedia && (
        <MediaPreviewDialog
          mediaUrls={previewMedia.urls}
          initialIndex={previewMedia.initialIndex}
          open={!!previewMedia}
          onOpenChange={(o) => !o && setPreviewMedia(null)}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <DeletePostConfirmationDialog
        open={showDeleteConfirmation}
        onOpenChange={setShowDeleteConfirmation}
        onConfirm={handleDelete}
        isDeleting={isDeleting}
        post={post}
      />
    </Dialog>
  )
}
