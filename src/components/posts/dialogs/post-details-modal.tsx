'use client'

import React, { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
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
  Lightbulb,
  Target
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
  const [expandedErrors, setExpandedErrors] = useState<Set<number>>(new Set())
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  
  const toggleError = (index: number) => {
    setExpandedErrors(prev => {
      const updated = new Set(prev)
      if (updated.has(index)) {
        updated.delete(index)
      } else {
        updated.add(index)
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

  if (!post) return null

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[], clickedIndex: number) => {
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: Math.min(clickedIndex, mediaUrls.length - 1) })
    }
  }

  const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
  const dateLocale = locale === 'es' ? 'es-ES' : 'en-US'
  const scheduledDate = toDate(post.scheduledFor).toLocaleDateString(dateLocale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
  const scheduledTime = toDate(post.scheduledFor).toLocaleTimeString(dateLocale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  })
  const createdDate = post.createdAt ? toDate(post.createdAt).toLocaleDateString(dateLocale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }) : 'N/A'
  const updatedDate = post.updatedAt ? toDate(post.updatedAt).toLocaleDateString(dateLocale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }) : 'N/A'
  const publishedDate = post.publishedAt ? toDate(post.publishedAt).toLocaleDateString(dateLocale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }) : null

  const getStatusIcon = (status: string) => {
    const statusColors = POST_STATUS_COLORS[status as PostStatus] || POST_STATUS_COLORS.draft
    const iconClass = `h-3.5 w-3.5 ${statusColors.icon}`
    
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
      <DialogContent className="!max-w-4xl sm:!max-w-4xl w-[90vw] max-h-[90vh] overflow-y-auto mention-dropdown-scrollbar bg-gradient-to-br from-white to-gray-50 dark:from-palette-dark-lighter dark:to-[#1f1f1f] border-gray-300 dark:border-palette-cream/10 p-0 [&>*]:overflow-visible [&>button]:z-50">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-gray-200 dark:border-palette-cream/10 bg-gradient-to-r from-white via-gray-50/50 to-white dark:from-palette-dark-lighter dark:via-palette-dark-lighter/50 dark:to-palette-dark-lighter backdrop-blur-sm relative pr-8">
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-4">
              <DialogTitle className="text-2xl font-bold text-palette-navy dark:text-palette-cream flex items-center gap-3">
                <div className="p-2 bg-palette-navy/10 dark:bg-palette-cream/10 rounded-lg">
                  <FileText className="h-5 w-5 text-palette-navy dark:text-palette-cream" />
                </div>
                <span>{tDetails('title')}</span>
              </DialogTitle>
              {canEdit && (
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleEdit}
                    className="gap-2 border-gray-300 dark:border-palette-cream/20 hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:border-blue-300 dark:hover:border-blue-600 hover:text-blue-700 dark:hover:text-blue-400"
                  >
                    <Edit className="h-4 w-4" />
                    {tDetails('edit')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowDeleteConfirmation(true)}
                    className="gap-2 border-red-300 dark:border-red-700 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 hover:border-red-400 dark:hover:border-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                    {tDetails('delete')}
                  </Button>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge 
                variant="outline" 
                className={`${POST_STATUS_COLORS[post.status as PostStatus]?.full || POST_STATUS_COLORS.draft.full} shadow-sm px-3 py-1.5`}
              >
                <span className="flex items-center gap-2">
                  {getStatusIcon(post.status)}
                  <span className="capitalize text-xs font-bold">{tStatus(post.status as 'draft' | 'scheduled' | 'published' | 'failed')}</span>
                </span>
              </Badge>
              {campaign && (
                <Badge variant="outline" className="text-xs px-3 py-1.5 bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-700 font-semibold shadow-sm">
                  {campaign.name}
                </Badge>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="px-6 py-4 space-y-4">
          {/* Schedule & Metadata Grid */}
          <div className="grid grid-cols-2 gap-4">
            {/* Schedule Section */}
            <div className="bg-white dark:bg-palette-dark-lighter rounded-lg p-4 shadow-sm border border-gray-200 dark:border-palette-cream/10">
              <div className="flex items-center gap-2 mb-2">
                <Calendar className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-semibold text-palette-navy dark:text-palette-cream">{tDetails('schedule')}</h3>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-gray-700 dark:text-palette-cream/70 font-medium flex items-center gap-1">
                    <Calendar className="h-3 w-3 text-blue-500 dark:text-blue-400" />
                    {tDetails('date')}
                  </span>
                  <span className="text-gray-900 dark:text-palette-cream font-semibold">{scheduledDate}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-700 dark:text-palette-cream/70 font-medium flex items-center gap-1">
                    <Clock className="h-3 w-3 text-blue-500 dark:text-blue-400" />
                    {tDetails('time')}
                  </span>
                  <span className="text-gray-900 dark:text-palette-cream font-semibold">{scheduledTime}</span>
                </div>
              </div>
            </div>

            {/* Metadata Section */}
            <div className="bg-white dark:bg-palette-dark-lighter rounded-lg p-4 shadow-sm border border-gray-200 dark:border-palette-cream/10">
              <div className="flex items-center gap-2 mb-2">
                <FileText className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                <h3 className="text-sm font-semibold text-palette-navy dark:text-palette-cream">{tDetails('metadata')}</h3>
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-gray-600 dark:text-palette-cream/70">{tDetails('created')}</span>
                  <span className="text-gray-800 dark:text-palette-cream text-right">{createdDate}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-600 dark:text-palette-cream/70">{tDetails('updated')}</span>
                  <span className="text-gray-800 dark:text-palette-cream text-right">{updatedDate}</span>
                </div>
                {publishedDate && (
                  <div className="flex justify-between items-center">
                    <span className="text-gray-600 dark:text-palette-cream/70">{tDetails('published')}</span>
                    <span className="text-gray-800 dark:text-palette-cream text-right">{publishedDate}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Content Section */}
          <div className="bg-white dark:bg-palette-dark-lighter rounded-lg p-4 shadow-sm border border-gray-200 dark:border-palette-cream/10">
            <div className="flex items-center gap-2 mb-3">
              <FileText className="h-4 w-4 text-green-600 dark:text-green-400" />
              <h3 className="text-sm font-semibold text-palette-navy dark:text-palette-cream">{tDetails('content')}</h3>
            </div>
            <p className="text-gray-800 dark:text-palette-cream text-sm leading-relaxed whitespace-pre-wrap break-words overflow-wrap-anywhere">{post.content.text}</p>
            
            {(post.content.hashtags && post.content.hashtags.length > 0) || (post.content.mentions && post.content.mentions.length > 0) ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {post.content.hashtags?.map((tag, idx) => (
                  <Badge key={idx} variant="outline" className="bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-700 text-xs px-2 py-0.5">
                    #{tag}
                  </Badge>
                ))}
                {post.content.mentions?.map((mention, idx) => (
                  <Badge key={idx} variant="outline" className="bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-700 text-xs px-2 py-0.5">
                    @{mention}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>

          {/* Media Section */}
          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <ImageIcon className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-semibold text-palette-navy dark:text-palette-cream">{tDetails('media', { count: post.content.mediaUrls.length })}</h3>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {post.content.mediaUrls.map((url, idx) => {
                  // Determine if it's an image or video based on file extension or content type
                  // Firebase Storage URLs might not have extensions, so check URL pattern
                  const hasVideoExt = /\.(mp4|mov|avi|webm)$/i.test(url)
                  const hasImageExt = /\.(jpg|jpeg|png|gif|webp)$/i.test(url)
                  const isVideo = hasVideoExt || /video\//i.test(url)
                  // Default to image if no clear video extension
                  const isImage = !isVideo && (hasImageExt || url.includes('generated-image') || url.includes('firebasestorage'))
                  
                  // Always use getImageUrl for Firebase Storage URLs (it handles proxying)
                  const imageUrl = getImageUrl(url) || url

                  return (
                    <div 
                      key={idx} 
                      className="relative min-h-[200px] rounded-lg overflow-hidden border border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-[#1f1f1f] shadow-sm hover:shadow-md transition-shadow cursor-pointer flex items-center justify-center"
                      onClick={(e) => handleMediaClick(e, post.content.mediaUrls || [], idx)}
                    >
                      {isImage ? (
                        // Use regular img tag for proxied Firebase Storage URLs to avoid Next.js Image optimization issues
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imageUrl}
                          alt={`Media ${idx + 1}`}
                          className="w-full h-auto max-h-[400px] object-contain"
                          onError={(e) => {
                            const target = e.target as HTMLImageElement
                            target.style.display = 'none'
                            // Show fallback
                            const parent = target.parentElement
                            if (parent && !parent.querySelector('.fallback-message')) {
                              const fallback = document.createElement('div')
                              fallback.className = 'fallback-message w-full h-full flex items-center justify-center bg-gray-100 dark:bg-[#1f1f1f]'
                              fallback.innerHTML = '<span class="text-gray-400 dark:text-palette-cream/50 text-xs">Failed to load</span>'
                              parent.appendChild(fallback)
                            }
                          }}
                        />
                      ) : isVideo ? (
                        <video
                          src={url}
                          controls
                          className="w-full h-auto max-h-[400px] object-contain"
                        />
                      ) : (
                        <div className="w-full min-h-[200px] flex items-center justify-center bg-gray-100 dark:bg-[#1f1f1f]">
                          <span className="text-gray-400 dark:text-palette-cream/50 text-xs">Media {idx + 1}</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Platforms Section */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <Target className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-semibold text-palette-navy dark:text-palette-cream">{tDetails('platforms', { count: platformAccounts.length })}</h3>
            </div>
            <div className="space-y-3">
              {platformAccounts.length > 0 ? (
                platformAccounts.map(({ platform, account }, idx) => {
                  const platformStatus = getPlatformStatus(post, platform)
                  const statusColors = POST_STATUS_COLORS[platformStatus as PostStatus] || POST_STATUS_COLORS.draft
                  const publishedUrl = getPublishedUrl(post, platform, account)
                  const platformLogo = getPlatformLogo(platform)
                  const platformDisplayName = getPlatformDisplayName(platform)
                  
                  // Extract error details if platform failed
                  const platformStatusValue = post.platformStatus?.[platform as keyof typeof post.platformStatus]
                  let errorDetails: (Omit<PlatformError, 'actionableAdvice'> & { actionableAdvice?: string }) | null = null
                  if (platformStatus === 'failed') {
                    if (typeof platformStatusValue === 'object' && platformStatusValue !== null && 'status' in platformStatusValue && platformStatusValue.status === 'failed') {
                      errorDetails = translatePlatformError(platformStatusValue as PlatformError, t)
                    }
                  }

                  const hasError = !!errorDetails
                  const isErrorExpanded = expandedErrors.has(idx)

                  return (
                    <div key={idx} className="group">
                      <div 
                        className={`flex items-center justify-between p-4 bg-white dark:bg-palette-dark-lighter rounded-xl border-2 transition-all duration-200 ${
                          platformStatus === 'success' 
                            ? 'border-green-200 dark:border-green-700 hover:border-green-300 dark:hover:border-green-600 hover:shadow-md shadow-sm' 
                            : platformStatus === 'failed'
                            ? 'border-red-200 dark:border-red-700 hover:border-red-300 dark:hover:border-red-600 hover:shadow-md shadow-sm'
                            : 'border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 hover:shadow-md shadow-sm'
                        }`}
                      >
                        <div className="flex items-center gap-4 flex-1">
                          {/* Platform Avatar with Logo */}
                          <div className={`relative w-12 h-12 rounded-xl overflow-hidden flex items-center justify-center shadow-md ${
                            platformStatus === 'success' 
                              ? 'ring-2 ring-green-200 dark:ring-green-700 bg-green-50 dark:bg-green-900/20' 
                              : platformStatus === 'failed'
                              ? 'ring-2 ring-red-200 dark:ring-red-700 bg-red-50 dark:bg-red-900/20'
                              : 'ring-2 ring-gray-200 dark:ring-palette-cream/10 bg-gray-50 dark:bg-[#1f1f1f]'
                          }`}>
                            {account?.profileImageUrl ? (
                              // Show account profile picture if available
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={account.profileImageUrl}
                                alt={account.accountName || account.accountHandle || platformDisplayName}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  // Fallback to platform logo if profile pic fails
                                  const target = e.target as HTMLImageElement
                                  if (platformLogo) {
                                    target.src = platformLogo
                                    target.className = "w-6 h-6 object-contain"
                                  }
                                }}
                              />
                            ) : platformLogo ? (
                              // Show platform logo if no profile picture
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={platformLogo}
                                alt={platformDisplayName}
                                className="w-6 h-6 object-contain"
                              />
                            ) : (
                              <span className="text-sm font-bold text-gray-600 dark:text-palette-cream/70">
                                {platform.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-gray-900 dark:text-palette-cream truncate">{platformDisplayName}</p>
                            {account && (
                              <p className="text-xs text-gray-500 dark:text-palette-cream/70 mt-0.5 truncate">@{account.accountHandle || account.accountName}</p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <Badge 
                            variant="outline" 
                            className={`${statusColors.full} text-xs px-3 py-1.5 font-semibold shadow-sm ${
                              platformStatus === 'success' 
                                ? 'bg-green-50 dark:bg-green-900/20 border-green-300 dark:border-green-700 text-green-700 dark:text-green-300' 
                                : platformStatus === 'failed'
                                ? 'bg-red-50 dark:bg-red-900/20 border-red-300 dark:border-red-700 text-red-700 dark:text-red-300'
                                : ''
                            }`}
                          >
                            <span className="flex items-center gap-1.5">
                              {getStatusIcon(platformStatus)}
                              <span className="capitalize font-bold">{tStatus((platformStatus === 'success' ? 'published' : platformStatus) as 'draft' | 'scheduled' | 'published' | 'failed')}</span>
                            </span>
                          </Badge>
                          {publishedUrl && (
                            <a
                              href={publishedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                              title={tDetails('viewPublishedPost')}
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          )}
                          {hasError && (
                            <button
                              onClick={() => toggleError(idx)}
                              className={`p-1.5 text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-all ${
                                isErrorExpanded ? 'bg-red-50 dark:bg-red-900/20' : ''
                              }`}
                              title={isErrorExpanded ? t('hideErrorDetails') : t('showErrorDetails')}
                            >
                              <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isErrorExpanded ? 'rotate-180' : ''}`} />
                            </button>
                          )}
                        </div>
                      </div>
                      
                      {/* Error Details - Collapsible */}
                      {hasError && errorDetails && (
                        <Collapsible open={isErrorExpanded} onOpenChange={() => toggleError(idx)}>
                          <CollapsibleContent>
                            <div className="mt-2 ml-16 mr-4 p-4 bg-gradient-to-br from-red-50 to-red-100/50 dark:from-red-900/20 dark:to-red-800/10 border-2 border-red-200 dark:border-red-700 rounded-xl shadow-sm">
                              <div className="space-y-3">
                                {/* Error Message */}
                                <div className="flex items-start gap-3">
                                  <div className="p-1.5 bg-red-200 dark:bg-red-800 rounded-lg flex-shrink-0">
                                    <AlertCircle className="h-4 w-4 text-red-700 dark:text-red-300" />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-bold text-red-900 dark:text-red-200 mb-1.5 flex items-center gap-2">
                                      <span>{t('errorDetails')}</span>
                                      {errorDetails.statusCode && (
                                        <Badge variant="outline" className="bg-red-200 dark:bg-red-800 border-red-300 dark:border-red-700 text-red-800 dark:text-red-200 text-[10px] px-1.5 py-0">
                                          {errorDetails.statusCode}
                                        </Badge>
                                      )}
                                    </p>
                                    <p className="text-xs text-red-800 dark:text-red-200 leading-relaxed whitespace-pre-wrap break-words">
                                      {errorDetails.errorMessage}
                                    </p>
                                  </div>
                                </div>
                                
                                {/* Actionable Advice */}
                                {errorDetails.actionableAdvice && (
                                  <div className="pt-3 border-t border-red-300 dark:border-red-700">
                                    <div className="flex items-start gap-3">
                                      <div className="p-1.5 bg-amber-200 dark:bg-amber-800 rounded-lg flex-shrink-0">
                                        <Lightbulb className="h-4 w-4 text-amber-700 dark:text-amber-300" />
                                      </div>
                                      <div className="flex-1 min-w-0">
                                        <p className="text-xs font-bold text-amber-900 dark:text-amber-200 mb-1.5">{t('whatYouCanDo')}</p>
                                        <p className="text-xs text-amber-800 dark:text-amber-200 leading-relaxed whitespace-pre-wrap break-words">
                                          {errorDetails.actionableAdvice}
                                        </p>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          </CollapsibleContent>
                        </Collapsible>
                      )}
                    </div>
                  )
                })
              ) : (
                <div className="text-center py-8 bg-gray-50 dark:bg-[#1f1f1f] rounded-xl border-2 border-dashed border-gray-300 dark:border-palette-cream/10">
                  <p className="text-sm text-gray-500 dark:text-palette-cream/70 font-medium">{tDetails('noPlatforms')}</p>
                </div>
              )}
            </div>
          </div>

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
