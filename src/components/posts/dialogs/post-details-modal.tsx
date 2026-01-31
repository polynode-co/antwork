'use client'

import React, { useState, useMemo } from 'react'
import Image from 'next/image'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { ScheduledPost, Campaign, SocialAccount, PlatformError } from '@/types/database'
import {
  Calendar,
  Clock,
  FileText,
  Image as ImageIcon,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock as ClockIcon,
  ExternalLink,
  ChevronDown,
  Lightbulb
} from 'lucide-react'
import { getPostPlatformAccounts, getPlatformStatus, getPublishedUrl } from '@/components/posts/shared/table-utils'
import { POST_STATUS_COLORS, type PostStatus } from '@/lib/status-constants'
import { getImageUrl } from '@/lib/image-utils'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { MediaPreviewDialog } from './media-preview-dialog'
import { DeletePostConfirmationDialog } from './delete-post-confirmation-dialog'
import { canEditOrDeletePost } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Edit, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations, useLocale } from 'next-intl'
import { translatePlatformError } from '@/lib/error-translations'

interface PostDetailsModalProps {
  post: ScheduledPost | null
  campaign?: Campaign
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
  campaign,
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
  const tStatus = useTranslations('posts.status')
  const tDelete = useTranslations('posts.delete')
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [expandedErrors, setExpandedErrors] = useState<Set<string>>(new Set())
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [activeContentTab, setActiveContentTab] = useState<string>('base')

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

  const handleDelete = async () => {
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
        body: JSON.stringify({ postId: post.id, userId: user.uid })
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

  // Build content tabs data - show ALL platforms so it's clear what each gets
  const contentTabs = useMemo(() => {
    if (!post) return []

    const tabs: Array<{ id: string; platform: string; label: string; text: string; logo?: string }> = []

    // Add a tab for each target platform
    platformAccounts.forEach(({ platform }) => {
      const platformKey = platform.toLowerCase()
      const platformText = post.platformTexts?.[platformKey]
      const hasOptimizedText = platformText && platformText !== post.content.text

      tabs.push({
        id: platformKey,
        platform: platformKey,
        label: getPlatformDisplayName(platform),
        text: hasOptimizedText ? platformText : post.content.text,
        logo: getPlatformLogo(platform) || undefined
      })
    })

    return tabs
  }, [post, platformAccounts])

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!max-w-3xl sm:!max-w-3xl w-[95vw] max-h-[90vh] overflow-y-auto mention-dropdown-scrollbar bg-white dark:bg-palette-dark border-gray-200 dark:border-palette-cream/10 p-0 gap-0">
        {/* Header */}
        <DialogHeader className="sticky top-0 z-10 px-6 py-4 border-b border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <DialogTitle className="text-lg font-semibold text-gray-900 dark:text-palette-cream truncate">
                {tDetails('title')}
              </DialogTitle>
              <Badge
                variant="outline"
                className={`${POST_STATUS_COLORS[post.status as PostStatus]?.full || POST_STATUS_COLORS.draft.full} shrink-0`}
              >
                <span className="flex items-center gap-1.5">
                  {getStatusIcon(post.status)}
                  <span className="capitalize text-xs font-medium">{tStatus(post.status as 'draft' | 'scheduled' | 'published' | 'failed')}</span>
                </span>
              </Badge>
              {campaign && (
                <Badge variant="outline" className="text-xs bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-700 shrink-0">
                  {campaign.name}
                </Badge>
              )}
            </div>
            {canEdit && (
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleEdit}
                  className="gap-1.5 h-8"
                >
                  <Edit className="h-3.5 w-3.5" />
                  {tDetails('edit')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowDeleteConfirmation(true)}
                  className="gap-1.5 h-8 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-900/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {tDetails('delete')}
                </Button>
              </div>
            )}
          </div>
        </DialogHeader>

        <div className="px-6 py-5 space-y-6">
          {/* Schedule Info - Compact */}
          <div className="flex items-center gap-6 text-sm">
            <div className="flex items-center gap-2 text-gray-600 dark:text-palette-cream/70">
              <Calendar className="h-4 w-4 text-blue-500" />
              <span className="font-medium">{scheduledDate}</span>
            </div>
            <div className="flex items-center gap-2 text-gray-600 dark:text-palette-cream/70">
              <Clock className="h-4 w-4 text-blue-500" />
              <span className="font-medium">{scheduledTime}</span>
            </div>
          </div>

          {/* Target Platforms */}
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream mb-3 flex items-center gap-2">
              {tDetails('targetPlatforms')}
              <span className="text-xs font-normal text-gray-500 dark:text-palette-cream/50">({platformAccounts.length})</span>
            </h3>
            <div className="flex flex-wrap gap-2">
              {platformAccounts.map(({ platform, account }) => {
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

                return (
                  <div key={platform} className="relative group">
                    <div
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-all ${
                        platformStatus === 'success'
                          ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-700'
                          : platformStatus === 'failed'
                          ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-700'
                          : 'bg-gray-50 dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10'
                      }`}
                    >
                      {/* Profile Picture with Platform Badge */}
                      <div className="relative shrink-0">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-200 dark:bg-palette-dark-lighter flex items-center justify-center">
                          {account?.profileImageUrl ? (
                            <Image
                              src={account.profileImageUrl}
                              alt={account.accountName || platform}
                              width={40}
                              height={40}
                              className="object-cover w-full h-full"
                            />
                          ) : (
                            <span className="text-sm font-bold text-gray-500 dark:text-palette-cream/50">
                              {(account?.accountName || platform).charAt(0).toUpperCase()}
                            </span>
                          )}
                        </div>
                        {/* Platform logo badge */}
                        {platformLogo && (
                          <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-white dark:bg-palette-dark border-2 border-white dark:border-palette-dark flex items-center justify-center shadow-sm">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={platformLogo} alt={platform} className="w-3 h-3 object-contain" />
                          </div>
                        )}
                      </div>

                      {/* Platform Info */}
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-palette-cream truncate">
                          {getPlatformDisplayName(platform)}
                        </p>
                        {account && (
                          <p className="text-xs text-gray-500 dark:text-palette-cream/50 truncate">
                            @{account.accountHandle || account.accountName}
                          </p>
                        )}
                      </div>

                      {/* Status Icon */}
                      <div className="ml-auto flex items-center gap-1">
                        {getStatusIcon(platformStatus, 'h-4 w-4')}
                        {publishedUrl && (
                          <a
                            href={publishedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 rounded transition-colors"
                            title={tDetails('viewPublishedPost')}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {hasError && (
                          <button
                            onClick={() => toggleError(platform)}
                            className="p-1 text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 rounded transition-colors"
                          >
                            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isErrorExpanded ? 'rotate-180' : ''}`} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Error Details Collapsible */}
                    {hasError && errorDetails && (
                      <Collapsible open={isErrorExpanded}>
                        <CollapsibleContent>
                          <div className="mt-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 rounded-lg text-xs">
                            <div className="flex items-start gap-2 mb-2">
                              <AlertCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                              <p className="text-red-800 dark:text-red-200">{errorDetails.errorMessage}</p>
                            </div>
                            {errorDetails.actionableAdvice && (
                              <div className="flex items-start gap-2 pt-2 border-t border-red-200 dark:border-red-700">
                                <Lightbulb className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                <p className="text-amber-800 dark:text-amber-200">{errorDetails.actionableAdvice}</p>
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

          {/* Content Section with Tabs */}
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream mb-3 flex items-center gap-2">
              <FileText className="h-4 w-4 text-green-500" />
              {tDetails('content')}
            </h3>

            {contentTabs.length > 1 ? (
              <Tabs value={activeContentTab} onValueChange={setActiveContentTab} className="w-full">
                <TabsList className="w-full justify-start h-auto p-1 bg-gray-100 dark:bg-palette-dark-lighter rounded-lg mb-3 flex-wrap gap-1">
                  {contentTabs.map((tab) => (
                    <TabsTrigger
                      key={tab.id}
                      value={tab.id}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md data-[state=active]:bg-white dark:data-[state=active]:bg-palette-dark data-[state=active]:shadow-sm"
                    >
                      {tab.logo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={tab.logo} alt={tab.label} className="w-3.5 h-3.5 object-contain" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                      {tab.label}
                    </TabsTrigger>
                  ))}
                </TabsList>

                {contentTabs.map((tab) => (
                  <TabsContent key={tab.id} value={tab.id} className="mt-0">
                    <div className="bg-gray-50 dark:bg-palette-dark-lighter rounded-lg p-4 border border-gray-200 dark:border-palette-cream/10">
                      <p className="text-sm text-gray-800 dark:text-palette-cream leading-relaxed whitespace-pre-wrap break-words">
                        {tab.text}
                      </p>
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            ) : contentTabs.length === 1 ? (
              <div className="bg-gray-50 dark:bg-palette-dark-lighter rounded-lg p-4 border border-gray-200 dark:border-palette-cream/10">
                <p className="text-sm text-gray-800 dark:text-palette-cream leading-relaxed whitespace-pre-wrap break-words">
                  {contentTabs[0].text}
                </p>
              </div>
            ) : (
              <div className="bg-gray-50 dark:bg-palette-dark-lighter rounded-lg p-4 border border-gray-200 dark:border-palette-cream/10">
                <p className="text-sm text-gray-800 dark:text-palette-cream leading-relaxed whitespace-pre-wrap break-words">
                  {post.content.text}
                </p>
              </div>
            )}

            {/* Hashtags & Mentions */}
            {((post.content.hashtags && post.content.hashtags.length > 0) || (post.content.mentions && post.content.mentions.length > 0)) && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {post.content.hashtags?.map((tag, idx) => (
                  <Badge key={idx} variant="outline" className="bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-700 text-xs">
                    #{tag}
                  </Badge>
                ))}
                {post.content.mentions?.map((mention, idx) => (
                  <Badge key={idx} variant="outline" className="bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-700 text-xs">
                    @{mention}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {/* Media Section */}
          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream mb-3 flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-amber-500" />
                {tDetails('media', { count: post.content.mediaUrls.length })}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {post.content.mediaUrls.map((url, idx) => {
                  const hasVideoExt = /\.(mp4|mov|avi|webm)$/i.test(url)
                  const hasImageExt = /\.(jpg|jpeg|png|gif|webp)$/i.test(url)
                  const isVideo = hasVideoExt || /video\//i.test(url)
                  const isImage = !isVideo && (hasImageExt || url.includes('generated-image') || url.includes('firebasestorage'))
                  const imageUrl = getImageUrl(url) || url

                  return (
                    <div
                      key={idx}
                      className="relative aspect-square rounded-lg overflow-hidden border border-gray-200 dark:border-palette-cream/10 bg-gray-100 dark:bg-palette-dark-lighter cursor-pointer hover:ring-2 hover:ring-blue-500 transition-all"
                      onClick={(e) => handleMediaClick(e, post.content.mediaUrls || [], idx)}
                    >
                      {isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imageUrl}
                          alt={`Media ${idx + 1}`}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            const target = e.target as HTMLImageElement
                            target.style.display = 'none'
                          }}
                        />
                      ) : isVideo ? (
                        <video
                          src={url}
                          className="w-full h-full object-cover"
                          muted
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ImageIcon className="h-8 w-8 text-gray-400" />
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
      />
    </Dialog>
  )
}
