'use client'

import React, { useState, useMemo } from 'react'
import { reportClientFailure } from '@/lib/client-failure';
import { reportHandledError } from '@/lib/error-reporting';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { ScheduledPost, SocialAccount, PlatformError } from '@/types/database'
import {
  Calendar,
  Clock,
  Heart,
  MessageCircle,
  Repeat2,
  Eye,
  Bookmark,
  ExternalLink,
  ChevronDown,
  Lightbulb,
  Play,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Pencil,
  Trash2,
  MousePointerClick,
  Users,
  Film,
  X,
  Send,
} from 'lucide-react'
import {
  getPostPlatformAccounts,
  getPlatformStatus,
  getPublishedUrl,
  getPostOverallStatus,
  formatMetricNumber,
} from '@/components/posts/shared/table-utils'
import { getImageUrl } from '@/lib/image-utils'
import { getPlatformLogo, getPlatformDisplayName, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { MediaPreviewDialog } from './media-preview-dialog'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { canEditOrDeletePost } from '@/lib/utils'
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
}

const toDate = (timestamp: Date | string | { toDate: () => Date; seconds?: number } | { seconds: number } | null | undefined): Date => {
  if (!timestamp) return new Date()
  if (timestamp instanceof Date) return timestamp
  if (typeof timestamp === 'string') return new Date(timestamp)
  if (typeof timestamp === 'object' && 'toDate' in timestamp && typeof timestamp.toDate === 'function') return timestamp.toDate()
  if (typeof timestamp === 'object' && 'seconds' in timestamp && typeof timestamp.seconds === 'number') return new Date(timestamp.seconds * 1000)
  return new Date()
}

export function PostPreviewModal({
  post,
  socialAccounts = [],
  open,
  onOpenChange,
  onUpdate,
}: PostPreviewModalProps) {
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const locale = useLocale()
  const { user } = useAuth()
  const t = useTranslations('posts.errors')
  const tDetails = useTranslations('posts.details')
  const tDelete = useTranslations('posts.delete')
  const [selectedPlatformIndex, setSelectedPlatformIndex] = useState<number>(0)
  const [expandedErrors, setExpandedErrors] = useState<Set<string>>(new Set())
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set())
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [isCommenting, setIsCommenting] = useState(false)

  const toggleError = (platform: string) => {
    setExpandedErrors(prev => {
      const updated = new Set(prev)
      if (updated.has(platform)) updated.delete(platform)
      else updated.add(platform)
      return updated
    })
  }

  const canEdit = post ? canEditOrDeletePost(post) : false

  const handleEdit = () => {
    if (!post || !canEdit) return
    onOpenChange(false)
    router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)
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

  const selectedContentText = useMemo(() => {
    // Single-account: each post has one text, no per-platform variants.
    return post?.content.text || ''
  }, [post])

  if (!post) return null

  // Commenting is LinkedIn-only and needs a published post URN to target.
  const linkedinStatus = post.platformStatus?.linkedin
  const linkedinPostUrn =
    linkedinStatus && typeof linkedinStatus === 'object' && 'postId' in linkedinStatus
      ? (linkedinStatus as { postId?: string }).postId
      : undefined
  const canComment =
    post.platform === 'linkedin' && computedStatus === 'published' && !!linkedinPostUrn

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[], clickedIndex: number) => {
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: Math.min(clickedIndex, mediaUrls.length - 1) })
    }
  }

  const dateLocale = locale === 'es' ? 'es-ES' : 'en-US'
  const scheduledDate = toDate(post.scheduledFor).toLocaleDateString(dateLocale, {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })
  const scheduledTime = toDate(post.scheduledFor).toLocaleTimeString(dateLocale, {
    hour: '2-digit', minute: '2-digit', hour12: true,
  })

  const getStatusIcon = (status: string, size: string = 'h-3.5 w-3.5') => {
    switch (status) {
      case 'published':
      case 'success':
        return <CheckCircle2 className={`${size} text-[#16A34A]`} />
      case 'failed':
        return <XCircle className={`${size} text-[#DC2626]`} />
      case 'scheduled':
        return <Clock className={`${size} text-[#FF6D1F]`} />
      default:
        return <AlertCircle className={`${size} text-[#777777]`} />
    }
  }

  const statusBadgeStyle = computedStatus === 'published'
    ? 'bg-[#F1F8F4] text-[#16A34A] border-[#BBE3C9]'
    : computedStatus === 'failed'
    ? 'bg-[#FCEFEF] text-[#DC2626] border-[#F5C2C2]'
    : computedStatus === 'scheduled'
    ? 'bg-[#FFF1E6] text-[#FF6D1F] border-[#F7D6C1]'
    : 'bg-[#FAF7F1] text-[#777777] border-[#E5E2DC]'

  const accentColor = computedStatus === 'published'
    ? 'bg-[#16A34A]'
    : computedStatus === 'failed'
    ? 'bg-[#DC2626]'
    : computedStatus === 'scheduled'
    ? 'bg-[#FF6D1F]'
    : 'bg-[#999999]'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-hidden flex flex-col !p-0 !gap-0 bg-[#FDFCF9] border border-[#E5E2DC] !rounded-none sm:!max-w-[620px] [&>button[class*='absolute']]:hidden"
        style={{ maxWidth: '620px', width: '95vw' }}
      >
        {/* Status accent line */}
        <div className={cn('h-[2px] w-full shrink-0', accentColor)} />

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-[#E5E2DC]">
          <DialogHeader className="!space-y-0">
            <DialogTitle className="font-sans text-[16px] font-semibold text-[#1A1A1A] tracking-[-0.005em] flex items-center gap-2.5">
              {tDetails('title')}
              <span className={cn('font-sans text-[11px] font-medium px-2 py-0.5 border', statusBadgeStyle)}>
                {tDetails(`status${computedStatus.charAt(0).toUpperCase() + computedStatus.slice(1)}` as 'statusDraft' | 'statusScheduled' | 'statusPublished' | 'statusFailed')}
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-1">
            {canEdit && (
              <>
                <button
                  onClick={handleEdit}
                  title={tDetails('edit')}
                  className="p-1.5 text-[#777777] hover:text-[#1A1A1A] hover:bg-[#F5F0E5] transition-colors"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setShowDeleteConfirmation(true)}
                  title={tDetails('delete')}
                  className="p-1.5 text-[#777777] hover:text-[#DC2626] hover:bg-[#FCEFEF] transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              onClick={() => onOpenChange(false)}
              className="p-1.5 text-[#777777] hover:text-[#1A1A1A] hover:bg-[#F5F0E5] transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Schedule bar */}
        <div className="flex items-center gap-5 px-5 py-2.5 border-b border-[#E5E2DC] bg-[#FAF7F1]">
          <span className="flex items-center gap-1.5 font-sans text-[12px] text-[#555555]">
            <Calendar className="h-3 w-3 text-[#777777]" />
            {scheduledDate}
          </span>
          <span className="flex items-center gap-1.5 font-sans text-[12px] text-[#555555]">
            <Clock className="h-3 w-3 text-[#777777]" />
            {scheduledTime}
          </span>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-auto px-5 py-4 flex flex-col gap-4">

          {/* ── TARGET PLATFORMS ── */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <h3 className="font-sans text-[11px] font-semibold text-[#777777]">{tDetails('targetPlatforms')}</h3>
              <span className="font-sans text-[10px] font-medium text-[#777777] bg-[#F0EBE0] px-1.5 py-0.5">{platformAccounts.length}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {platformAccounts.map(({ platform, account }, index) => {
                const platformStatus = getPlatformStatus(post, platform)
                const platformLogo = getPlatformLogo(platform)
                const publishedUrl = getPublishedUrl(post, platform, account)
                const platformStatusValue = post.platformStatus?.[platform as keyof typeof post.platformStatus]
                let errorDetails: (Omit<PlatformError, 'actionableAdvice'> & { actionableAdvice?: string }) | null = null
                if (platformStatus === 'failed' && typeof platformStatusValue === 'object' && platformStatusValue !== null && 'status' in platformStatusValue && platformStatusValue.status === 'failed') {
                  errorDetails = translatePlatformError(platformStatusValue as PlatformError, t)
                }
                const hasError = !!errorDetails
                const isErrorExpanded = expandedErrors.has(platform)
                const isSelected = selectedPlatformIndex === index

                return (
                  <div key={`${platform}-${account?.id || index}`} className="relative">
                    <div
                      onClick={() => setSelectedPlatformIndex(index)}
                      className={cn(
                        'flex items-center gap-2.5 pl-2 pr-3 py-2 border transition-colors cursor-pointer',
                        platformStatus === 'success'
                          ? 'bg-[#F1F8F4] border-[#BBE3C9]'
                          : platformStatus === 'failed'
                          ? 'bg-[#FCEFEF] border-[#F5C2C2]'
                          : 'bg-[#FAF7F1] border-[#E5E2DC]',
                        isSelected && 'border-[#FF6D1F]'
                      )}
                    >
                      {/* Avatar with platform badge */}
                      <div className="relative shrink-0">
                        <div className="w-8 h-8 rounded-full overflow-hidden bg-[#F0EBE0] flex items-center justify-center">
                          {account?.profileImageUrl && !failedImages.has(account.id) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={account.profileImageUrl}
                              alt={account.accountName || platform}
                              className="object-cover w-full h-full"
                              referrerPolicy="no-referrer"
                              onError={() => { setFailedImages(prev => new Set(prev).add(account.id)) }}
                            />
                          ) : (
                            <span className="font-sans text-[11px] font-semibold text-[#777777]">
                              {(account?.accountName || platform).charAt(0).toUpperCase()}
                            </span>
                          )}
                        </div>
                        {platformLogo && (
                          <div className="absolute -bottom-0.5 -right-0.5 w-[16px] h-[16px] rounded-full bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={platformLogo} alt={platform} className={`w-2 h-2 object-contain ${platformLogoNeedsInvert(platform) ? 'brightness-0' : ''}`} />
                          </div>
                        )}
                      </div>

                      {/* Info */}
                      <div className="min-w-0">
                        <p className="font-sans text-[12px] font-semibold text-[#1A1A1A] truncate leading-tight">
                          {getPlatformDisplayName(platform)}
                        </p>
                        {account && (
                          <p className="font-sans text-[11px] text-[#777777] truncate leading-tight mt-0.5">
                            @{(account.accountHandle || account.accountName).replace(/^@/, '')}
                          </p>
                        )}
                      </div>

                      {/* Status / Links */}
                      <div className="ml-auto flex items-center gap-1.5 pl-2">
                        {getStatusIcon(platformStatus)}
                        {publishedUrl && (
                          <a
                            href={publishedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#FF6D1F] hover:text-[#FF6D1F]/80 transition-colors"
                            title={tDetails('viewPublishedPost')}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {hasError && (
                          <button
                            onClick={(e) => { e.stopPropagation(); toggleError(platform) }}
                            className="text-[#DC2626] transition-colors"
                          >
                            <ChevronDown className={cn('h-3 w-3 transition-transform duration-200', isErrorExpanded && 'rotate-180')} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Error details */}
                    {hasError && errorDetails && (
                      <Collapsible open={isErrorExpanded}>
                        <CollapsibleContent>
                          <div className="mt-1.5 p-3 bg-[#FCEFEF] border border-[#F5C2C2] text-[12px] space-y-2">
                            <div className="flex items-start gap-2">
                              <AlertCircle className="h-3.5 w-3.5 text-[#DC2626] shrink-0 mt-0.5" />
                              <p className="text-[#9B1C1C] leading-relaxed">{errorDetails.errorMessage}</p>
                            </div>
                            {errorDetails.actionableAdvice && (
                              <div className="flex items-start gap-2 pt-2 border-t border-[#F5C2C2]">
                                <Lightbulb className="h-3.5 w-3.5 text-[#D97706] shrink-0 mt-0.5" />
                                <p className="text-[#92400E] leading-relaxed">{errorDetails.actionableAdvice}</p>
                              </div>
                            )}
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* ── PERFORMANCE ── */}
          {(computedStatus === 'published' || computedStatus === 'failed') && post.platformStatus && (() => {
            const publishedPlatforms = Object.entries(post.platformStatus).filter(([, status]) => {
              if (status === 'success') return true
              if (typeof status === 'object' && status !== null && 'status' in status && status.status === 'success') return true
              return false
            }).map(([platform]) => platform)

            if (publishedPlatforms.length === 0) return null

            return (
              <div className="flex flex-col gap-2">
                <h3 className="font-sans text-[11px] font-semibold text-[#777777]">{tDetails('performance')}</h3>
                <div className="flex flex-col gap-2">
                  {publishedPlatforms.map((platform) => {
                    const pm = post.platformMetrics?.[platform as keyof typeof post.platformMetrics]
                    const metrics = pm?.metrics || { likes: 0, comments: 0, shares: 0, impressions: 0 }
                    const platformLogo = getPlatformLogo(platform)
                    const isPinterest = platform === 'pinterest'
                    const metricItems = [
                      ...(!isPinterest ? [
                        { icon: Heart, value: metrics.likes, label: tDetails('metricsLikes'), color: 'text-[#EC4899]' },
                        { icon: MessageCircle, value: metrics.comments, label: tDetails('metricsComments'), color: 'text-[#3B82F6]' },
                        { icon: Repeat2, value: metrics.shares, label: tDetails('metricsShares'), color: 'text-[#16A34A]' },
                      ] : []),
                      { icon: Eye, value: metrics.impressions, label: tDetails('metricsImpressions'), color: 'text-[#777777]' },
                      ...(metrics.saves != null ? [{ icon: Bookmark, value: metrics.saves, label: tDetails('metricsSaves'), color: 'text-[#D97706]' }] : []),
                      ...(metrics.clicks != null ? [{ icon: MousePointerClick, value: metrics.clicks, label: tDetails('metricsClicks'), color: 'text-[#6366F1]' }] : []),
                      ...(metrics.reach != null ? [{ icon: Users, value: metrics.reach, label: tDetails('metricsReach'), color: 'text-[#14B8A6]' }] : []),
                      ...(metrics.bookmarks != null ? [{ icon: Bookmark, value: metrics.bookmarks, label: tDetails('metricsBookmarks'), color: 'text-[#A855F7]' }] : []),
                    ]

                    return (
                      <div key={platform} className="bg-[#FAF7F1] p-3 border border-[#E5E2DC]">
                        <div className="flex items-center gap-2 mb-2">
                          {platformLogo && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={platformLogo} alt={platform} className={`w-3.5 h-3.5 object-contain ${platformLogoNeedsInvert(platform) ? 'brightness-0' : ''}`} />
                          )}
                          <span className="font-sans text-[12px] font-semibold text-[#1A1A1A]">{getPlatformDisplayName(platform)}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          {metricItems.map(({ icon: Icon, value, label, color }) => (
                            <div key={label} className="flex items-center gap-1">
                              <Icon className={`h-3.5 w-3.5 ${color}`} />
                              <span className="font-sans text-[12px] font-medium text-[#1A1A1A] tabular-nums">{formatMetricNumber(value)}</span>
                              <span className="font-sans text-[10px] text-[#777777]">{label}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                  {post.metricsUpdatedAt && (
                    <p className="font-sans text-[10px] text-[#999999]">
                      {tDetails('metricsLastUpdated', {
                        time: toDate(post.metricsUpdatedAt).toLocaleString(dateLocale, {
                          month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
                        })
                      })}
                    </p>
                  )}
                </div>
              </div>
            )
          })()}

          {/* Metrics coming soon */}
          {computedStatus === 'published' && (!post.platformMetrics || Object.keys(post.platformMetrics).length === 0) && (
            <div className="flex flex-col gap-2">
              <h3 className="font-sans text-[11px] font-semibold text-[#777777]">{tDetails('performance')}</h3>
              <div className="bg-[#FAF7F1] p-4 border border-[#E5E2DC] text-center">
                <p className="font-sans text-[12px] text-[#777777]">{tDetails('metricsComingSoon')}</p>
              </div>
            </div>
          )}

          {/* ── ADD COMMENT (LinkedIn, published) ── */}
          {canComment && (
            <div className="flex flex-col gap-2">
              <h3 className="font-sans text-[11px] font-semibold text-[#777777]">{tDetails('commentSectionTitle')}</h3>
              <div className="bg-[#FAF7F1] p-3 border border-[#E5E2DC] flex flex-col gap-2">
                <textarea
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={tDetails('commentPlaceholder')}
                  rows={3}
                  disabled={isCommenting}
                  className="w-full resize-none bg-[#FDFCF9] border border-[#E5E2DC] p-2.5 font-sans text-[13px] text-[#1A1A1A] placeholder:text-[#999999] focus:outline-none focus:border-[#FF6D1F] disabled:opacity-60"
                />
                <div className="flex items-center justify-between gap-3">
                  <p className="font-sans text-[10px] text-[#999999]">{tDetails('commentHint')}</p>
                  <button
                    onClick={handleComment}
                    disabled={isCommenting || !commentText.trim()}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 font-sans text-[12px] font-medium bg-[#FF6D1F] text-white hover:bg-[#FF6D1F]/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    <Send className="h-3 w-3" />
                    {isCommenting ? tDetails('commenting') : tDetails('commentSubmit')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── CONTENT ── */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <h3 className="font-sans text-[11px] font-semibold text-[#777777]">{tDetails('content')}</h3>
              {platformAccounts.length > 0 && (
                <span className="font-sans text-[11px] text-[#999999]">
                  — {getPlatformDisplayName(platformAccounts[selectedPlatformIndex]?.platform || '')}
                  {platformAccounts[selectedPlatformIndex]?.account && (
                    <> @{(platformAccounts[selectedPlatformIndex].account!.accountHandle || platformAccounts[selectedPlatformIndex].account!.accountName).replace(/^@/, '')}</>
                  )}
                </span>
              )}
            </div>

            {/* Platform content tabs */}
            {platformAccounts.length > 1 && (
              <div className="flex gap-1.5 flex-wrap">
                {platformAccounts.map(({ platform }, index) => (
                  <button
                    key={platform}
                    onClick={() => setSelectedPlatformIndex(index)}
                    className={cn(
                      'font-sans text-[11px] font-medium px-2.5 py-1 border transition-colors',
                      selectedPlatformIndex === index
                        ? 'bg-[#FFF1E6] text-[#FF6D1F] border-[#F7D6C1]'
                        : 'text-[#555555] bg-[#FDFCF9] border-[#E5E2DC] hover:border-[#D6D2CA]'
                    )}
                  >
                    {getPlatformDisplayName(platform)}
                  </button>
                ))}
              </div>
            )}

            <div className="bg-[#FAF7F1] p-4 border border-[#E5E2DC] flex flex-col gap-3">
              <p className="font-sans text-[13px] text-[#1A1A1A] leading-relaxed whitespace-pre-wrap break-words">
                {selectedContentText}
              </p>

              {/* Hashtags & Mentions */}
              {((post.content.hashtags && post.content.hashtags.length > 0) || (post.content.mentions && post.content.mentions.length > 0)) && (
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#E5E2DC]">
                  {post.content.hashtags?.map((tag, idx) => (
                    <span key={idx} className="inline-flex items-center px-2 py-0.5 font-sans text-[11px] font-medium bg-[#FDFCF9] text-[#555555] border border-[#E5E2DC]">
                      #{tag}
                    </span>
                  ))}
                  {post.content.mentions?.map((mention, idx) => (
                    <span key={idx} className="inline-flex items-center px-2 py-0.5 font-sans text-[11px] font-medium bg-[#FFF1E6] text-[#FF6D1F] border border-[#F7D6C1]">
                      @{mention}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ── MEDIA ── */}
          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <h3 className="font-sans text-[11px] font-semibold text-[#777777]">{tDetails('media', { count: post.content.mediaUrls.length })}</h3>
                <span className="font-sans text-[10px] font-medium text-[#777777] bg-[#F0EBE0] px-1.5 py-0.5">{post.content.mediaUrls.length}</span>
              </div>
              <div className={cn(
                'grid gap-2',
                post.content.mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'
              )}>
                {post.content.mediaUrls.map((url, idx) => {
                  const hasVideoExt = /\.(mp4|mov|avi|webm)$/i.test(url)
                  const hasImageExt = /\.(jpg|jpeg|png|gif|webp)$/i.test(url)
                  const isVideo = hasVideoExt || /video\//i.test(url)
                  const isImage = !isVideo && (hasImageExt || url.includes('generated-image') || url.includes('firebasestorage'))
                  const imageUrl = getImageUrl(url) || url

                  return (
                    <div
                      key={idx}
                      className={cn(
                        'relative overflow-hidden border border-[#E5E2DC] bg-[#F0EBE0] cursor-pointer group transition-colors hover:border-[#FF6D1F]',
                        post.content.mediaUrls!.length === 1 ? 'aspect-video max-h-[260px]' : 'aspect-square'
                      )}
                      onClick={(e) => handleMediaClick(e, post.content.mediaUrls || [], idx)}
                    >
                      {isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imageUrl}
                          alt={`Media ${idx + 1}`}
                          className="w-full h-full object-cover"
                          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                        />
                      ) : isVideo ? (
                        <div className="relative w-full h-full">
                          <video src={imageUrl} className="w-full h-full object-cover" muted preload="metadata" />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                            <div className="w-9 h-9 rounded-full bg-[#FDFCF9]/95 flex items-center justify-center">
                              <Play className="h-4 w-4 text-[#1A1A1A] ml-0.5" />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-1">
                          <Film className="h-6 w-6 text-[#999999]" />
                          <span className="font-sans text-[10px] text-[#777777]">media</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── FOOTER ── */}
        <div className="flex items-center gap-3 px-5 py-2.5 border-t border-[#E5E2DC] bg-[#FAF7F1] font-sans text-[10px]">
          <span className="text-[#777777]">
            Created <span className="text-[#555555] tabular-nums">{toDate(post.createdAt).toLocaleString(dateLocale, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </span>
          <span className="text-[#D6D2CA]">·</span>
          <span className="text-[#777777]">
            Updated <span className="text-[#555555] tabular-nums">{toDate(post.updatedAt).toLocaleString(dateLocale, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </span>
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
