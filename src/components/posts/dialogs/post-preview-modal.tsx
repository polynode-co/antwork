'use client'

import React, { useState, useMemo } from 'react'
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
        const data = await response.json().catch(() => ({}))
        toast.error((data as { error?: string })?.error || tDelete('error'))
      }
    } catch {
      toast.error(tDelete('error'))
    } finally {
      setIsDeleting(false)
      setShowDeleteConfirmation(false)
    }
  }

  const platformAccounts = useMemo(() => {
    if (!post) return []
    return getPostPlatformAccounts(post, socialAccounts)
  }, [post, socialAccounts])

  const computedStatus = useMemo(() => {
    if (!post) return 'scheduled'
    const overall = getPostOverallStatus(post, socialAccounts, platformAccounts)
    return overall === 'success' ? 'published' : overall
  }, [post, socialAccounts, platformAccounts])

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
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })
  const scheduledTime = toDate(post.scheduledFor).toLocaleTimeString(dateLocale, {
    hour: '2-digit', minute: '2-digit', hour12: true,
  })

  const getStatusIcon = (status: string, size: string = 'h-3.5 w-3.5') => {
    switch (status) {
      case 'published':
      case 'success':
        return <CheckCircle2 className={`${size} text-[#22C55E]`} />
      case 'failed':
        return <XCircle className={`${size} text-[#EF4444]`} />
      case 'scheduled':
        return <Clock className={`${size} text-[#3B82F6]`} />
      default:
        return <AlertCircle className={`${size} text-[#777]`} />
    }
  }

  const statusBadgeStyle = computedStatus === 'published'
    ? 'bg-[#22C55E]/10 text-[#22C55E] border-[#22C55E]/20'
    : computedStatus === 'failed'
    ? 'bg-[#EF4444]/10 text-[#EF4444] border-[#EF4444]/20'
    : computedStatus === 'scheduled'
    ? 'bg-[#3B82F6]/10 text-[#3B82F6] border-[#3B82F6]/20'
    : 'bg-[#777]/10 text-[#777] border-[#777]/20'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-hidden flex flex-col !p-0 !gap-0 bg-[#0A0A0A] border-[#222] sm:!max-w-[620px] [&>button[class*='absolute']]:hidden"
        style={{ maxWidth: '620px', width: '95vw' }}
      >
        {/* Accent gradient top */}
        <div className="h-1.5 w-full bg-gradient-to-b from-[#FF6D1F] to-transparent" />

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#222]">
          <DialogHeader className="!space-y-0">
            <DialogTitle className="text-[17px] font-semibold text-white flex items-center gap-2.5">
              {tDetails('title')}
              <span className={cn('text-[11px] font-medium px-2.5 py-0.5 rounded border', statusBadgeStyle)}>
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
                  className="p-2 rounded-md border border-[#333] text-[#777] hover:text-white hover:border-[#555] transition-colors"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setShowDeleteConfirmation(true)}
                  title={tDetails('delete')}
                  className="p-2 rounded-md border border-[#333] text-[#777] hover:text-[#EF4444] hover:border-[#EF4444]/30 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              onClick={() => onOpenChange(false)}
              className="p-2 rounded-md text-[#555] hover:text-white transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Schedule bar */}
        <div className="flex items-center gap-5 px-6 py-3 border-b border-[#222]">
          <span className="flex items-center gap-1.5 text-xs text-[#999]">
            <Calendar className="h-3.5 w-3.5 text-[#555]" />
            {scheduledDate}
          </span>
          <span className="flex items-center gap-1.5 text-xs text-[#999]">
            <Clock className="h-3.5 w-3.5 text-[#555]" />
            {scheduledTime}
          </span>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">

          {/* ── TARGET PLATFORMS ── */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[11px] font-medium uppercase tracking-wider text-[#666]">{tDetails('targetPlatforms')}</h3>
              <span className="text-[10px] font-medium text-[#555] bg-[#1a1a1a] rounded-full px-1.5 py-0.5">{platformAccounts.length}</span>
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
                        'flex items-center gap-2.5 pl-2.5 pr-3 py-2 rounded-[10px] border transition-all cursor-pointer',
                        platformStatus === 'success'
                          ? 'bg-[#141414] border-[#22C55E]/15'
                          : platformStatus === 'failed'
                          ? 'bg-[#141414] border-[#EF4444]/15'
                          : 'bg-[#141414] border-[#222]',
                        isSelected && 'ring-1 ring-[#FF6D1F]/40 border-[#FF6D1F]/30'
                      )}
                    >
                      {/* Avatar with platform badge */}
                      <div className="relative shrink-0">
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-[#2a2a2a] flex items-center justify-center">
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
                            <span className="text-xs font-bold text-[#666]">
                              {(account?.accountName || platform).charAt(0).toUpperCase()}
                            </span>
                          )}
                        </div>
                        {platformLogo && (
                          <div className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-[#0A0A0A] border-2 border-[#0A0A0A] flex items-center justify-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={platformLogo} alt={platform} className={`w-2.5 h-2.5 object-contain ${platformLogoNeedsInvert(platform) ? 'dark:invert' : ''}`} />
                          </div>
                        )}
                      </div>

                      {/* Info */}
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-white truncate leading-tight">
                          {getPlatformDisplayName(platform)}
                        </p>
                        {account && (
                          <p className="text-[11px] text-[#555] truncate leading-tight mt-0.5">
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
                            className="text-[#3B82F6] hover:text-[#60A5FA] transition-colors"
                            title={tDetails('viewPublishedPost')}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {hasError && (
                          <button
                            onClick={(e) => { e.stopPropagation(); toggleError(platform) }}
                            className="text-[#EF4444] transition-colors"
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
                          <div className="mt-1.5 p-3 bg-[#EF4444]/5 border border-[#EF4444]/10 rounded-lg text-xs space-y-2">
                            <div className="flex items-start gap-2">
                              <AlertCircle className="h-3.5 w-3.5 text-[#EF4444] shrink-0 mt-0.5" />
                              <p className="text-[#EF9999] leading-relaxed">{errorDetails.errorMessage}</p>
                            </div>
                            {errorDetails.actionableAdvice && (
                              <div className="flex items-start gap-2 pt-2 border-t border-[#EF4444]/10">
                                <Lightbulb className="h-3.5 w-3.5 text-[#F59E0B] shrink-0 mt-0.5" />
                                <p className="text-[#D4A76A] leading-relaxed">{errorDetails.actionableAdvice}</p>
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
              <div className="space-y-2.5">
                <h3 className="text-[11px] font-medium uppercase tracking-wider text-[#666]">{tDetails('performance')}</h3>
                <div className="space-y-2">
                  {publishedPlatforms.map((platform) => {
                    const pm = post.platformMetrics?.[platform as keyof typeof post.platformMetrics]
                    const metrics = pm?.metrics || { likes: 0, comments: 0, shares: 0, impressions: 0 }
                    const platformLogo = getPlatformLogo(platform)
                    const isPinterest = platform === 'pinterest'
                    const metricItems = [
                      ...(!isPinterest ? [
                        { icon: Heart, value: metrics.likes, label: tDetails('metricsLikes'), color: 'text-[#EC4899]' },
                        { icon: MessageCircle, value: metrics.comments, label: tDetails('metricsComments'), color: 'text-[#3B82F6]' },
                        { icon: Repeat2, value: metrics.shares, label: tDetails('metricsShares'), color: 'text-[#22C55E]' },
                      ] : []),
                      { icon: Eye, value: metrics.impressions, label: tDetails('metricsImpressions'), color: 'text-[#777]' },
                      ...(metrics.saves != null ? [{ icon: Bookmark, value: metrics.saves, label: tDetails('metricsSaves'), color: 'text-[#F59E0B]' }] : []),
                      ...(metrics.clicks != null ? [{ icon: MousePointerClick, value: metrics.clicks, label: tDetails('metricsClicks'), color: 'text-[#6366F1]' }] : []),
                      ...(metrics.reach != null ? [{ icon: Users, value: metrics.reach, label: tDetails('metricsReach'), color: 'text-[#14B8A6]' }] : []),
                      ...(metrics.bookmarks != null ? [{ icon: Bookmark, value: metrics.bookmarks, label: tDetails('metricsBookmarks'), color: 'text-[#A855F7]' }] : []),
                    ]

                    return (
                      <div key={platform} className="bg-[#141414] rounded-[10px] p-3 border border-[#222]">
                        <div className="flex items-center gap-2 mb-2">
                          {platformLogo && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={platformLogo} alt={platform} className={`w-3.5 h-3.5 object-contain ${platformLogoNeedsInvert(platform) ? 'dark:invert' : ''}`} />
                          )}
                          <span className="text-xs font-semibold text-[#aaa]">{getPlatformDisplayName(platform)}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          {metricItems.map(({ icon: Icon, value, label, color }) => (
                            <div key={label} className="flex items-center gap-1">
                              <Icon className={`h-3.5 w-3.5 ${color}`} />
                              <span className="text-xs font-medium text-white tabular-nums">{formatMetricNumber(value)}</span>
                              <span className="text-[10px] text-[#555]">{label}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                  {post.metricsUpdatedAt && (
                    <p className="text-[10px] text-[#444]">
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
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-medium uppercase tracking-wider text-[#666]">{tDetails('performance')}</h3>
              <div className="bg-[#141414] rounded-[10px] p-4 border border-[#222] text-center">
                <p className="text-xs text-[#555]">{tDetails('metricsComingSoon')}</p>
              </div>
            </div>
          )}

          {/* ── CONTENT ── */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[11px] font-medium uppercase tracking-wider text-[#666]">{tDetails('content')}</h3>
              {platformAccounts.length > 0 && (
                <span className="text-[11px] text-[#444]">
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
                      'text-[11px] font-medium px-3 py-1 rounded-md border transition-all',
                      selectedPlatformIndex === index
                        ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] border-[#FF6D1F]/20'
                        : 'text-[#777] border-[#333] hover:border-[#555]'
                    )}
                  >
                    {getPlatformDisplayName(platform)}
                  </button>
                ))}
              </div>
            )}

            <div className="bg-[#141414] rounded-[10px] p-4 border border-[#222] space-y-3">
              <p className="text-[13px] text-[#ccc] leading-relaxed whitespace-pre-wrap break-words">
                {selectedContentText}
              </p>

              {/* Hashtags & Mentions */}
              {((post.content.hashtags && post.content.hashtags.length > 0) || (post.content.mentions && post.content.mentions.length > 0)) && (
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#222]">
                  {post.content.hashtags?.map((tag, idx) => (
                    <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-[#3B82F6]/8 text-[#60A5FA] border border-[#3B82F6]/15">
                      #{tag}
                    </span>
                  ))}
                  {post.content.mentions?.map((mention, idx) => (
                    <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-[#A855F7]/8 text-[#C084FC] border border-[#A855F7]/15">
                      @{mention}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ── MEDIA ── */}
          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <h3 className="text-[11px] font-medium uppercase tracking-wider text-[#666]">{tDetails('media', { count: post.content.mediaUrls.length })}</h3>
                <span className="text-[10px] font-medium text-[#555] bg-[#1a1a1a] rounded-full px-1.5 py-0.5">{post.content.mediaUrls.length}</span>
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
                        'relative rounded-[10px] overflow-hidden border border-[#222] bg-[#141414] cursor-pointer group transition-all hover:border-[#333]',
                        post.content.mediaUrls!.length === 1 ? 'aspect-video max-h-[260px]' : 'aspect-square'
                      )}
                      onClick={(e) => handleMediaClick(e, post.content.mediaUrls || [], idx)}
                    >
                      {isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imageUrl}
                          alt={`Media ${idx + 1}`}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                        />
                      ) : isVideo ? (
                        <div className="relative w-full h-full">
                          <video src={imageUrl} className="w-full h-full object-cover" muted preload="metadata" />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                            <div className="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center">
                              <Play className="h-4 w-4 text-white ml-0.5" />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-1">
                          <Film className="h-7 w-7 text-[#333]" />
                          <span className="text-[10px] text-[#555] font-mono">media</span>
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
        <div className="flex items-center gap-4 px-6 py-3 border-t border-[#222] text-[10px]">
          <span className="text-[#444]">
            Created <span className="text-[#666] font-mono">{toDate(post.createdAt).toLocaleString(dateLocale, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </span>
          <span className="text-[#333]">·</span>
          <span className="text-[#444]">
            Updated <span className="text-[#666] font-mono">{toDate(post.updatedAt).toLocaleString(dateLocale, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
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
