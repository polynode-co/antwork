'use client'

import React, { useState, useMemo } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { ScheduledPost, SocialAccount, PlatformError } from '@/types/database'
import {
  Calendar,
  Clock,
  Image as ImageIcon,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock as ClockIcon,
  ExternalLink,
  ChevronDown,
  Lightbulb,
  Play,
  FileText,
  Heart,
  MessageCircle,
  Repeat2,
  Eye,
  Bookmark,
  MousePointerClick,
  Users
} from 'lucide-react'
import { getPostPlatformAccounts, getPlatformStatus, getPublishedUrl, getPostOverallStatus, formatMetricNumber, isVideoUrl, isImageUrl, isPdfUrl } from '@/components/posts/shared/table-utils'
import { POST_STATUS_COLORS, type PostStatus } from '@/lib/status-constants'
import { getImageUrl } from '@/lib/image-utils'
import { getPlatformLogo, getPlatformDisplayName, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { MediaPreviewDialog } from './media-preview-dialog'
import { DeletePostConfirmationDialog } from './delete-post-confirmation-dialog'
import { canEditOrDeletePost } from '@/lib/utils'
import { Edit, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations, useLocale } from 'next-intl'
import { translatePlatformError } from '@/lib/error-translations'

interface PostDetailsModalProps {
  post: ScheduledPost | null
  socialAccounts?: SocialAccount[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onUpdate?: () => void | Promise<void>
}

// Helper function to safely convert Firestore timestamp to Date
const toDate = (timestamp: Date | string | { toDate: () => Date; seconds?: number } | { seconds: number } | null | undefined): Date => {
  if (!timestamp) return new Date()
  if (timestamp instanceof Date) return timestamp
  if (typeof timestamp === 'string') return new Date(timestamp)
  if (typeof timestamp === 'object' && 'toDate' in timestamp && typeof timestamp.toDate === 'function') return timestamp.toDate()
  if (typeof timestamp === 'object' && 'seconds' in timestamp && typeof timestamp.seconds === 'number') return new Date(timestamp.seconds * 1000)
  return new Date()
}

export function PostDetailsModal({
  post,
  socialAccounts = [],
  open,
  onOpenChange,
  onUpdate
}: PostDetailsModalProps) {
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const locale = useLocale()
  const { user } = useAuth()
  const t = useTranslations('posts.errors')
  const tDetails = useTranslations('posts.details')
  const tDelete = useTranslations('posts.delete')
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [expandedErrors, setExpandedErrors] = useState<Set<string>>(new Set())
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [selectedPlatformIndex, setSelectedPlatformIndex] = useState<number>(0)
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set())

  const toggleError = (platform: string) => {
    setExpandedErrors(prev => {
      const updated = new Set(prev)
      if (updated.has(platform)) {
        updated.delete(platform)
      } else {
        updated.add(platform)
      }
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
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          postId: post.id,
          userId: user.uid,
          deleteFromPlatforms: confirm?.deleteFromPlatforms?.length ? confirm.deleteFromPlatforms : undefined,
        })
      })

      if (response.ok) {
        toast.success(tDelete('success'))
        onOpenChange(false)
        if (onUpdate) {
          await onUpdate()
        }
      } else {
        const data = await response.json().catch(() => ({}))
        toast.error((data as { error?: string })?.error || tDelete('error'))
      }
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error(tDelete('error'))
    } finally {
      setIsDeleting(false)
      setShowDeleteConfirmation(false)
    }
  }

  // Compute platform accounts and content tabs
  const platformAccounts = useMemo(() => {
    if (!post) return []
    return getPostPlatformAccounts(post, socialAccounts)
  }, [post, socialAccounts])

  // Compute the real status from platformStatus (same logic as the posts table)
  const computedStatus = useMemo(() => {
    if (!post) return 'scheduled'
    const overall = getPostOverallStatus(post, socialAccounts, platformAccounts)
    // Map 'success' to 'published' for display
    return overall === 'success' ? 'published' : overall
  }, [post, socialAccounts, platformAccounts])

  // Get the content text for the selected platform
  const selectedContentText = useMemo(() => {
    if (!post || platformAccounts.length === 0) return post?.content.text || ''
    const selected = platformAccounts[selectedPlatformIndex] || platformAccounts[0]
    const platformKey = selected.platform.toLowerCase()
    const platformText = post.platformTexts?.[platformKey]
    return (platformText && platformText !== post.content.text) ? platformText : post.content.text
  }, [post, platformAccounts, selectedPlatformIndex])

  if (!post) return null

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[], clickedIndex: number) => {
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: Math.min(clickedIndex, mediaUrls.length - 1) })
    }
  }

  const dateLocale = locale === 'es' ? 'es-ES' : 'en-US'
  const scheduledDate = toDate(post.scheduledFor).toLocaleDateString(dateLocale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
  const scheduledTime = toDate(post.scheduledFor).toLocaleTimeString(dateLocale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  })

  const getStatusIcon = (status: string, size: string = 'h-3.5 w-3.5') => {
    const statusColors = POST_STATUS_COLORS[status as PostStatus] || POST_STATUS_COLORS.draft
    const iconClass = `${size} ${statusColors.icon}`

    switch (status) {
      case 'published':
      case 'success':
        return <CheckCircle2 className={iconClass} />
      case 'failed':
        return <XCircle className={iconClass} />
      case 'scheduled':
        return <ClockIcon className={iconClass} />
      case 'draft':
        return <AlertCircle className={iconClass} />
      default:
        return <AlertCircle className={iconClass} />
    }
  }

  const statusAccentColor = computedStatus === 'published'
    ? 'bg-[#16A34A]'
    : computedStatus === 'failed'
    ? 'bg-[#DC2626]'
    : computedStatus === 'scheduled'
    ? 'bg-[#FF6D1F]'
    : 'bg-[#999999]'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!max-w-2xl sm:!max-w-2xl w-[95vw] max-h-[90vh] overflow-y-auto bg-[#FDFCF9] border border-[#E5E2DC] p-0 gap-0 rounded-none shadow-lg [&>button[class*='absolute']]:hidden">
        {/* Status accent line */}
        <div className={cn('h-[2px] w-full', statusAccentColor)} />

        {/* Header */}
        <DialogHeader className="px-5 pt-4 pb-3 border-b border-[#E5E2DC]">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-2.5">
                <DialogTitle className="font-sans text-[16px] font-semibold text-[#1A1A1A] tracking-[-0.005em]">
                  {tDetails('title')}
                </DialogTitle>
                <span
                  className={cn(
                    'shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium border',
                    computedStatus === 'scheduled' && 'text-[#FF6D1F] border-[#F7D6C1] bg-[#FFF1E6]',
                    computedStatus === 'published' && 'text-[#16A34A] border-[#BBE3C9] bg-[#F1F8F4]',
                    computedStatus === 'failed' && 'text-[#DC2626] border-[#F5C2C2] bg-[#FCEFEF]',
                    computedStatus === 'draft' && 'text-[#777777] border-[#E5E2DC] bg-[#FAF7F1]'
                  )}
                >
                  {getStatusIcon(computedStatus, 'h-3 w-3')}
                  {tDetails(`status${computedStatus.charAt(0).toUpperCase() + computedStatus.slice(1)}` as 'statusDraft' | 'statusScheduled' | 'statusPublished' | 'statusFailed')}
                </span>
              </div>
              {/* Schedule info inline under the title */}
              <div className="flex items-center gap-3 font-sans text-[12px] text-[#777777]">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-3 w-3" />
                  {scheduledDate}
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock className="h-3 w-3" />
                  {scheduledTime}
                </span>
              </div>
            </div>
            {canEdit && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={handleEdit}
                  title={tDetails('edit')}
                  className="p-1.5 text-[#777777] hover:text-[#1A1A1A] hover:bg-[#F5F0E5] transition-colors"
                >
                  <Edit className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setShowDeleteConfirmation(true)}
                  title={tDetails('delete')}
                  className="p-1.5 text-[#777777] hover:text-[#DC2626] hover:bg-[#FCEFEF] transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </DialogHeader>

        <div className="px-5 py-4 flex flex-col gap-4">
          {/* Target Platforms */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <h3 className="font-sans text-[11px] font-semibold text-[#777777]">
                {tDetails('targetPlatforms')}
              </h3>
              <span className="font-sans text-[10px] font-medium text-[#777777] bg-[#F0EBE0] px-1.5 py-0.5 leading-none">
                {platformAccounts.length}
              </span>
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
                        isSelected
                          ? 'border-[#FF6D1F]'
                          : 'hover:border-[#D6D2CA]'
                      )}
                    >
                      {/* Profile Picture with Platform Badge */}
                      <div className="relative shrink-0">
                        <div className="w-8 h-8 rounded-full overflow-hidden bg-[#F0EBE0] flex items-center justify-center">
                          {account?.profileImageUrl && !failedImages.has(account.id) ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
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
                        {/* Platform logo badge */}
                        {platformLogo && (
                          <div className="absolute -bottom-0.5 -right-0.5 w-[16px] h-[16px] rounded-full bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={platformLogo} alt={platform} className={`w-2 h-2 object-contain ${platformLogoNeedsInvert(platform) ? '' : ''}`} />
                          </div>
                        )}
                      </div>

                      {/* Platform Info */}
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

                      {/* Status Icon */}
                      <div className="ml-auto flex items-center gap-1 pl-2">
                        {getStatusIcon(platformStatus, 'h-3.5 w-3.5')}
                        {publishedUrl && (
                          <a
                            href={publishedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 text-[#FF6D1F] hover:text-[#FF6D1F]/80 transition-colors"
                            title={tDetails('viewPublishedPost')}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {hasError && (
                          <button
                            onClick={() => toggleError(platform)}
                            className="p-1 text-[#DC2626] transition-colors"
                          >
                            <ChevronDown className={cn('h-3 w-3 transition-transform duration-200', isErrorExpanded && 'rotate-180')} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Error Details Collapsible */}
                    {hasError && errorDetails && (
                      <Collapsible open={isErrorExpanded}>
                        <CollapsibleContent>
                          <div className="mt-1.5 p-3 bg-[#FCEFEF] border border-[#F5C2C2] text-[12px]">
                            <div className="flex items-start gap-2 mb-2">
                              <AlertCircle className="h-3.5 w-3.5 text-[#DC2626] shrink-0 mt-0.5" />
                              <p className="text-[#9B1C1C]">{errorDetails.errorMessage}</p>
                            </div>
                            {errorDetails.actionableAdvice && (
                              <div className="flex items-start gap-2 pt-2 border-t border-[#F5C2C2]">
                                <Lightbulb className="h-3.5 w-3.5 text-[#D97706] shrink-0 mt-0.5" />
                                <p className="text-[#92400E]">{errorDetails.actionableAdvice}</p>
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

          {/* Performance Section - show for any post that has successful platforms */}
          {(computedStatus === 'published' || computedStatus === 'failed') && post.platformStatus && (() => {
            // Collect all platforms that published successfully
            const publishedPlatforms = Object.entries(post.platformStatus).filter(([, status]) => {
              if (status === 'success') return true
              if (typeof status === 'object' && status !== null && 'status' in status && status.status === 'success') return true
              return false
            }).map(([platform]) => platform)

            if (publishedPlatforms.length === 0) return null

            return (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <h3 className="font-sans text-[11px] font-semibold text-[#777777]">
                    {tDetails('performance')}
                  </h3>
                </div>
                <div className="flex flex-col gap-2">
                  {publishedPlatforms.map((platform) => {
                    const pm = post.platformMetrics?.[platform as keyof typeof post.platformMetrics]
                    const metrics = pm?.metrics || { likes: 0, comments: 0, shares: 0, impressions: 0 }
                    const platformLogo = getPlatformLogo(platform)

                    // Pinterest only has impressions, saves, clicks — no likes/comments/shares
                    const isPinterest = platform === 'pinterest'
                    const metricItems = [
                      ...(!isPinterest ? [
                        { icon: Heart, value: metrics.likes, label: tDetails('metricsLikes'), color: 'text-pink-500' },
                        { icon: MessageCircle, value: metrics.comments, label: tDetails('metricsComments'), color: 'text-blue-500' },
                        { icon: Repeat2, value: metrics.shares, label: tDetails('metricsShares'), color: 'text-green-500' },
                      ] : []),
                      { icon: Eye, value: metrics.impressions, label: tDetails('metricsImpressions'), color: 'text-[#777777]' },
                      ...(metrics.saves != null ? [{ icon: Bookmark, value: metrics.saves, label: tDetails('metricsSaves'), color: 'text-amber-500' }] : []),
                      ...(metrics.clicks != null ? [{ icon: MousePointerClick, value: metrics.clicks, label: tDetails('metricsClicks'), color: 'text-indigo-500' }] : []),
                      ...(metrics.reach != null ? [{ icon: Users, value: metrics.reach, label: tDetails('metricsReach'), color: 'text-teal-500' }] : []),
                      ...(metrics.bookmarks != null ? [{ icon: Bookmark, value: metrics.bookmarks, label: tDetails('metricsBookmarks'), color: 'text-purple-500' }] : []),
                    ]

                    return (
                      <div
                        key={platform}
                        className="bg-[#FAF7F1] p-3 border border-[#E5E2DC]"
                      >
                        <div className="flex items-center gap-2 mb-2">
                          {platformLogo && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={platformLogo} alt={platform} className={`w-4 h-4 object-contain ${platformLogoNeedsInvert(platform) ? 'brightness-0' : ''}`} />
                          )}
                          <span className="font-sans text-[12px] font-semibold text-[#1A1A1A]">
                            {getPlatformDisplayName(platform)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          {metricItems.map(({ icon: Icon, value, label, color }) => (
                            <div key={label} className="flex items-center gap-1">
                              <Icon className={`h-3.5 w-3.5 ${color}`} />
                              <span className="font-sans text-[12px] font-medium text-[#1A1A1A] tabular-nums">
                                {formatMetricNumber(value)}
                              </span>
                              <span className="font-sans text-[10px] text-[#777777]">
                                {label}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                  {post.metricsUpdatedAt && (
                    <p className="font-sans text-[11px] text-[#777777] mt-1">
                      {tDetails('metricsLastUpdated', {
                        time: toDate(post.metricsUpdatedAt).toLocaleString(dateLocale, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      })}
                    </p>
                  )}
                </div>
              </div>
            )
          })()}

          {/* Metrics coming soon for published posts without metrics */}
          {computedStatus === 'published' && (!post.platformMetrics || Object.keys(post.platformMetrics).length === 0) && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <h3 className="font-sans text-[11px] font-semibold text-[#777777]">
                  {tDetails('performance')}
                </h3>
              </div>
              <div className="bg-[#FAF7F1] p-4 border border-[#E5E2DC] text-center">
                <p className="font-sans text-[12px] text-[#777777]">{tDetails('metricsComingSoon')}</p>
              </div>
            </div>
          )}

          {/* Content Section */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <h3 className="font-sans text-[11px] font-semibold text-[#777777]">
                {tDetails('content')}
              </h3>
              {platformAccounts.length > 0 && (
                <span className="font-sans text-[11px] text-[#999999]">
                  — {getPlatformDisplayName(platformAccounts[selectedPlatformIndex]?.platform || '')}
                  {platformAccounts[selectedPlatformIndex]?.account && (
                    <> @{(platformAccounts[selectedPlatformIndex].account!.accountHandle || platformAccounts[selectedPlatformIndex].account!.accountName).replace(/^@/, '')}</>
                  )}
                </span>
              )}
            </div>

            <div className="bg-[#FAF7F1] p-4 border border-[#E5E2DC]">
              <p className="font-sans text-[13px] text-[#1A1A1A] leading-relaxed whitespace-pre-wrap break-words">
                {selectedContentText}
              </p>
            </div>

            {/* Hashtags & Mentions */}
            {((post.content.hashtags && post.content.hashtags.length > 0) || (post.content.mentions && post.content.mentions.length > 0)) && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {post.content.hashtags?.map((tag, idx) => (
                  <span key={idx} className="inline-flex items-center px-2 py-0.5 font-sans text-[11px] font-medium bg-[#FAF7F1] text-[#555555] border border-[#E5E2DC]">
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

          {/* Media Section */}
          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <h3 className="font-sans text-[11px] font-semibold text-[#777777]">
                  {tDetails('media', { count: post.content.mediaUrls.length })}
                </h3>
              </div>
              <div className={cn(
                'grid gap-2',
                post.content.mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'
              )}>
                {post.content.mediaUrls.map((url, idx) => {
                  const isVideo = isVideoUrl(url)
                  const isPdf = !isVideo && isPdfUrl(url)
                  const isImage = !isVideo && !isPdf && (
                    isImageUrl(url) || url.includes('generated-image') || url.includes('firebasestorage')
                  )
                  const mediaUrl = getImageUrl(url) || url

                  return (
                    <div
                      key={idx}
                      className={cn(
                        'relative overflow-hidden border border-[#E5E2DC] bg-[#F0EBE0] cursor-pointer group transition-colors hover:border-[#FF6D1F]',
                        post.content.mediaUrls!.length === 1 ? 'aspect-video max-h-[300px]' : 'aspect-square'
                      )}
                      onClick={(e) => handleMediaClick(e, post.content.mediaUrls || [], idx)}
                    >
                      {isVideo ? (
                        <div className="relative w-full h-full">
                          <video
                            src={mediaUrl}
                            className="w-full h-full object-cover"
                            muted
                            preload="metadata"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                            <div className="w-9 h-9 rounded-full bg-[#FDFCF9]/95 flex items-center justify-center">
                              <Play className="h-4 w-4 text-[#1A1A1A] ml-0.5" />
                            </div>
                          </div>
                        </div>
                      ) : isPdf ? (
                        <div className="relative w-full h-full bg-[#FDFCF9]">
                          <iframe
                            src={`${mediaUrl}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
                            className="absolute inset-0 w-full h-full pointer-events-none"
                            title={`PDF ${idx + 1}`}
                          />
                          <div className="absolute bottom-2 left-2 inline-flex items-center gap-1 bg-[#1A1A1A]/80 text-[#FDFCF9] text-[10px] font-medium px-1.5 py-0.5">
                            <FileText className="h-3 w-3" />
                            PDF
                          </div>
                        </div>
                      ) : isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={mediaUrl}
                          alt={`Media ${idx + 1}`}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            const target = e.target as HTMLImageElement
                            target.style.display = 'none'
                          }}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ImageIcon className="h-7 w-7 text-[#999999]" />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </DialogContent>

      {/* Media Preview Dialog */}
      {previewMedia && (
        <MediaPreviewDialog
          mediaUrls={previewMedia.urls}
          initialIndex={previewMedia.initialIndex}
          open={!!previewMedia}
          onOpenChange={(open) => !open && setPreviewMedia(null)}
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
