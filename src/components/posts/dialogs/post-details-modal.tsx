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
    ? 'from-green-500/80 to-emerald-500/80'
    : computedStatus === 'failed'
    ? 'from-red-500/80 to-rose-500/80'
    : computedStatus === 'scheduled'
    ? 'from-blue-500/80 to-indigo-500/80'
    : 'from-gray-400/80 to-gray-500/80'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!max-w-2xl sm:!max-w-2xl w-[95vw] max-h-[90vh] overflow-y-auto terminal-scrollbar bg-white dark:bg-[#1a1a1a] border-gray-200 dark:border-white/[0.08] p-0 gap-0 rounded-2xl shadow-2xl [&>button[class*='absolute']]:hidden">
        {/* Accent top bar */}
        <div className={cn('h-1 w-full bg-gradient-to-r rounded-t-2xl', statusAccentColor)} />

        {/* Header */}
        <DialogHeader className="px-6 pt-5 pb-4">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2.5 min-w-0">
              <div className="flex items-center gap-2.5">
                <DialogTitle className="text-xl font-bold text-gray-900 dark:text-white tracking-tight">
                  {tDetails('title')}
                </DialogTitle>
                <span
                  className={cn(
                    'shrink-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium border',
                    computedStatus === 'scheduled' && 'text-blue-600 dark:text-blue-400 border-blue-200/60 dark:border-blue-500/20',
                    computedStatus === 'published' && 'text-green-600 dark:text-green-400 border-green-200/60 dark:border-green-500/20',
                    computedStatus === 'failed' && 'text-red-600 dark:text-red-400 border-red-200/60 dark:border-red-500/20',
                    computedStatus === 'draft' && 'text-gray-600 dark:text-gray-400 border-gray-200/60 dark:border-gray-500/20'
                  )}
                >
                  {getStatusIcon(computedStatus)}
                  {tDetails(`status${computedStatus.charAt(0).toUpperCase() + computedStatus.slice(1)}` as 'statusDraft' | 'statusScheduled' | 'statusPublished' | 'statusFailed')}
                </span>
              </div>
              {/* Schedule info inline under the title */}
              <div className="flex items-center gap-4 text-[13px] text-gray-500 dark:text-white/50">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  {scheduledDate}
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  {scheduledTime}
                </span>
              </div>
            </div>
            {canEdit && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={handleEdit}
                  title={tDetails('edit')}
                  className="p-2 rounded-lg text-gray-500 dark:text-white/40 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] transition-colors"
                >
                  <Edit className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setShowDeleteConfirmation(true)}
                  title={tDetails('delete')}
                  className="p-2 rounded-lg text-gray-500 dark:text-white/40 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </DialogHeader>

        <div className="h-px bg-gray-100 dark:bg-white/[0.06] mx-6" />

        <div className="px-6 py-5 space-y-5">
          {/* Target Platforms */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-white/40">
                {tDetails('targetPlatforms')}
              </h3>
              <span className="text-[11px] font-medium text-gray-400 dark:text-white/30 bg-gray-100 dark:bg-white/[0.06] rounded-full px-1.5 py-0.5 leading-none">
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
                        'flex items-center gap-2.5 pl-2 pr-3 py-2 rounded-xl border transition-all duration-200 cursor-pointer',
                        platformStatus === 'success'
                          ? 'bg-green-50/80 dark:bg-green-500/[0.08] border-green-200/80 dark:border-green-500/20'
                          : platformStatus === 'failed'
                          ? 'bg-red-50/80 dark:bg-red-500/[0.08] border-red-200/80 dark:border-red-500/20'
                          : 'bg-gray-50/80 dark:bg-white/[0.03] border-gray-200/80 dark:border-white/[0.08]',
                        isSelected
                          ? 'ring-2 ring-palette-orange/50 dark:ring-palette-orange/40 border-palette-orange/30 dark:border-palette-orange/30'
                          : 'hover:border-gray-300 dark:hover:border-white/[0.15]'
                      )}
                    >
                      {/* Profile Picture with Platform Badge */}
                      <div className="relative shrink-0">
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-gradient-to-br from-gray-200 to-gray-300 dark:from-white/10 dark:to-white/5 flex items-center justify-center">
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
                            <span className="text-xs font-bold text-gray-500 dark:text-white/40">
                              {(account?.accountName || platform).charAt(0).toUpperCase()}
                            </span>
                          )}
                        </div>
                        {/* Platform logo badge */}
                        {platformLogo && (
                          <div className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-white dark:bg-[#1a1a1a] border-[1.5px] border-white dark:border-[#1a1a1a] flex items-center justify-center shadow-sm">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={platformLogo} alt={platform} className={`w-2.5 h-2.5 object-contain ${platformLogoNeedsInvert(platform) ? 'dark:invert' : ''}`} />
                          </div>
                        )}
                      </div>

                      {/* Platform Info */}
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-gray-900 dark:text-white truncate leading-tight">
                          {getPlatformDisplayName(platform)}
                        </p>
                        {account && (
                          <p className="text-[11px] text-gray-500 dark:text-white/40 truncate leading-tight mt-0.5">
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
                            className="p-1 text-blue-500 dark:text-blue-400 hover:text-blue-600 dark:hover:text-blue-300 rounded-md transition-colors"
                            title={tDetails('viewPublishedPost')}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {hasError && (
                          <button
                            onClick={() => toggleError(platform)}
                            className="p-1 text-red-500 dark:text-red-400 rounded-md transition-colors"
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
                          <div className="mt-1.5 p-3 bg-red-50/80 dark:bg-red-500/[0.06] border border-red-200/60 dark:border-red-500/15 rounded-xl text-xs">
                            <div className="flex items-start gap-2 mb-2">
                              <AlertCircle className="h-3.5 w-3.5 text-red-500 dark:text-red-400 shrink-0 mt-0.5" />
                              <p className="text-red-700 dark:text-red-200/80">{errorDetails.errorMessage}</p>
                            </div>
                            {errorDetails.actionableAdvice && (
                              <div className="flex items-start gap-2 pt-2 border-t border-red-200/40 dark:border-red-500/10">
                                <Lightbulb className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
                                <p className="text-amber-700 dark:text-amber-200/80">{errorDetails.actionableAdvice}</p>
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
                <div className="flex items-center gap-2 mb-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-white/40">
                    {tDetails('performance')}
                  </h3>
                </div>
                <div className="space-y-2">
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
                      { icon: Eye, value: metrics.impressions, label: tDetails('metricsImpressions'), color: 'text-gray-500 dark:text-gray-400' },
                      ...(metrics.saves != null ? [{ icon: Bookmark, value: metrics.saves, label: tDetails('metricsSaves'), color: 'text-amber-500' }] : []),
                      ...(metrics.clicks != null ? [{ icon: MousePointerClick, value: metrics.clicks, label: tDetails('metricsClicks'), color: 'text-indigo-500' }] : []),
                      ...(metrics.reach != null ? [{ icon: Users, value: metrics.reach, label: tDetails('metricsReach'), color: 'text-teal-500' }] : []),
                      ...(metrics.bookmarks != null ? [{ icon: Bookmark, value: metrics.bookmarks, label: tDetails('metricsBookmarks'), color: 'text-purple-500' }] : []),
                    ]

                    return (
                      <div
                        key={platform}
                        className="bg-gray-50/80 dark:bg-white/[0.03] rounded-xl p-3 border border-gray-200/60 dark:border-white/[0.06]"
                      >
                        <div className="flex items-center gap-2 mb-2">
                          {platformLogo && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={platformLogo} alt={platform} className={`w-4 h-4 object-contain ${platformLogoNeedsInvert(platform) ? 'dark:invert' : ''}`} />
                          )}
                          <span className="text-xs font-semibold text-gray-700 dark:text-white/70">
                            {getPlatformDisplayName(platform)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          {metricItems.map(({ icon: Icon, value, label, color }) => (
                            <div key={label} className="flex items-center gap-1">
                              <Icon className={`h-3.5 w-3.5 ${color}`} />
                              <span className="text-xs font-medium text-gray-900 dark:text-white tabular-nums">
                                {formatMetricNumber(value)}
                              </span>
                              <span className="text-[10px] text-gray-400 dark:text-white/30">
                                {label}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                  {post.metricsUpdatedAt && (
                    <p className="text-[11px] text-gray-400 dark:text-white/30 mt-1">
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
              <div className="flex items-center gap-2 mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-white/40">
                  {tDetails('performance')}
                </h3>
              </div>
              <div className="bg-gray-50/80 dark:bg-white/[0.03] rounded-xl p-4 border border-gray-200/60 dark:border-white/[0.06] text-center">
                <p className="text-xs text-gray-400 dark:text-white/30">{tDetails('metricsComingSoon')}</p>
              </div>
            </div>
          )}

          {/* Content Section */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-white/40">
                {tDetails('content')}
              </h3>
              {platformAccounts.length > 0 && (
                <span className="text-[11px] text-gray-400 dark:text-white/30">
                  — {getPlatformDisplayName(platformAccounts[selectedPlatformIndex]?.platform || '')}
                  {platformAccounts[selectedPlatformIndex]?.account && (
                    <> @{(platformAccounts[selectedPlatformIndex].account!.accountHandle || platformAccounts[selectedPlatformIndex].account!.accountName).replace(/^@/, '')}</>
                  )}
                </span>
              )}
            </div>

            <div className="bg-gray-50/80 dark:bg-white/[0.03] rounded-xl p-4 border border-gray-200/60 dark:border-white/[0.06]">
              <p className="text-sm text-gray-800 dark:text-white/80 leading-relaxed whitespace-pre-wrap break-words">
                {selectedContentText}
              </p>
            </div>

            {/* Hashtags & Mentions */}
            {((post.content.hashtags && post.content.hashtags.length > 0) || (post.content.mentions && post.content.mentions.length > 0)) && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {post.content.hashtags?.map((tag, idx) => (
                  <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-blue-50 dark:bg-blue-500/[0.08] text-blue-600 dark:text-blue-300 border border-blue-200/50 dark:border-blue-500/15">
                    #{tag}
                  </span>
                ))}
                {post.content.mentions?.map((mention, idx) => (
                  <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-purple-50 dark:bg-purple-500/[0.08] text-purple-600 dark:text-purple-300 border border-purple-200/50 dark:border-purple-500/15">
                    @{mention}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Media Section */}
          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-white/40">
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
                        'relative rounded-xl overflow-hidden border border-gray-200/60 dark:border-white/[0.06] bg-gray-100 dark:bg-white/[0.03] cursor-pointer group transition-all duration-200 hover:border-gray-300 dark:hover:border-white/[0.12]',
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
                            <div className="w-10 h-10 rounded-full bg-white/90 dark:bg-white/80 flex items-center justify-center shadow-lg">
                              <Play className="h-4 w-4 text-gray-900 ml-0.5" />
                            </div>
                          </div>
                        </div>
                      ) : isPdf ? (
                        <div className="relative w-full h-full bg-white">
                          <iframe
                            src={`${mediaUrl}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
                            className="absolute inset-0 w-full h-full pointer-events-none"
                            title={`PDF ${idx + 1}`}
                          />
                          <div className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md bg-black/60 text-white text-[10px] font-medium px-1.5 py-0.5">
                            <FileText className="h-3 w-3" />
                            PDF
                          </div>
                        </div>
                      ) : isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={mediaUrl}
                          alt={`Media ${idx + 1}`}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          onError={(e) => {
                            const target = e.target as HTMLImageElement
                            target.style.display = 'none'
                          }}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ImageIcon className="h-8 w-8 text-gray-300 dark:text-white/20" />
                        </div>
                      )}
                      {/* Subtle hover overlay */}
                      {isImage && (
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/5 dark:group-hover:bg-white/5 transition-colors duration-200" />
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
