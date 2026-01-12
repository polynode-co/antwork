'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { 
  FileText,
  Clock,
  CheckCircle2,
  Edit,
  Trash2,
  Eye,
  X,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Play,
  Filter,
  Check,
  RotateCw,
  ExternalLink,
  Send
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ScheduledPost, Campaign, SocialAccount, PlatformError } from '@/types/database'
import { 
  PostPlatformRow,
  getPlatformLogo,
  getPlatformDisplayName,
  getDateDisplay,
  isVideoUrl,
  getPostPlatformAccounts,
  getPublishedUrl
} from '../shared/table-utils'
import { canEditOrDeletePost, cn } from '@/lib/utils'
import { MediaPreviewDialog } from '../dialogs/media-preview-dialog'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { translatePlatformError } from '@/lib/error-translations'

interface PublicationsTableProps {
  rows: PostPlatformRow[]
  campaigns: Campaign[]
  socialAccounts?: SocialAccount[]
  loading?: boolean
  sortBy: 'date' | 'status' | 'platform' | 'created'
  sortOrder: 'asc' | 'desc'
  onSortChange: (column: 'date' | 'status' | 'platform' | 'created') => void
  onPreviewClick: (row: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> }, e: React.MouseEvent) => void
  onEditPost?: (post: ScheduledPost) => void
  onDeletePost: (post: ScheduledPost) => void
  postPlatformCounts: Map<string, number>
  postColorMap: Map<string, string>
  platformFilter?: string[]
  campaignFilter?: string[]
  onPlatformFilterChange?: (selected: string[]) => void
  onCampaignFilterChange?: (selected: string[]) => void
}

const getSortIcon = (column: 'date' | 'status' | 'platform', sortBy: 'date' | 'status' | 'platform' | 'created', sortOrder: 'asc' | 'desc') => {
  if (sortBy !== column) {
    return <ArrowUpDown className="h-4 w-4 text-gray-400" />
  }
  return sortOrder === 'asc' 
    ? <ArrowUp className="h-4 w-4 text-palette-navy" />
    : <ArrowDown className="h-4 w-4 text-palette-navy" />
}

export function PublicationsTable({
  rows,
  campaigns,
  socialAccounts = [],
  loading = false,
  sortBy,
  sortOrder,
  onSortChange,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  postPlatformCounts,
  postColorMap,
  platformFilter = [],
  campaignFilter = [],
  onPlatformFilterChange,
  onCampaignFilterChange
}: PublicationsTableProps) {
  const t = useTranslations('posts.table')
  const tToasts = useTranslations('toasts.common')
  const tErrors = useTranslations('posts.errors')
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [isUnscheduling, setIsUnscheduling] = useState<string | null>(null)
  const [isPostingNow, setIsPostingNow] = useState<string | null>(null)
  const { user } = useAuth()

  const getStatusIcon = (row: PostPlatformRow) => {
    const { post, platformStatus, platform } = row
    
    if (platformStatus === 'success') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-green-100 group-hover:bg-green-200 transition-colors">
          <CheckCircle2 className="h-5 w-5 text-green-600" />
        </div>
      )
    }
    
    if (platformStatus === 'failed') {
      // Extract error details from platformStatus
      const platformStatusObj = post.platformStatus?.[platform as keyof typeof post.platformStatus]
      let errorMessage = tErrors('failedToPublish')
      let actionableAdvice = ''
      
      if (typeof platformStatusObj === 'object' && platformStatusObj !== null && 'status' in platformStatusObj && platformStatusObj.status === 'failed') {
        const errorDetails = translatePlatformError(platformStatusObj as PlatformError, tErrors)
        errorMessage = errorDetails.errorMessage || tErrors('failedToPublish')
        actionableAdvice = errorDetails.actionableAdvice || ''
      } else if (platformStatusObj === 'failed') {
        // Handle string 'failed' status - use default message
        errorMessage = tErrors('failedToPublish')
        actionableAdvice = ''
      }
      
      const tooltipContent = actionableAdvice 
        ? `${errorMessage}\n\n${actionableAdvice}`
        : errorMessage
      
      return (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center justify-center w-8 h-8 rounded-full bg-red-100 group-hover:bg-red-200 transition-colors cursor-help">
                <X className="h-5 w-5 text-red-600" />
              </div>
            </TooltipTrigger>
            <TooltipContent 
              side="right" 
              className="max-w-xs bg-gray-900 text-white border-gray-700"
            >
              <div className="whitespace-pre-line text-xs">
                {tooltipContent}
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )
    }
    
    if (platformStatus === 'draft') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-gray-100 group-hover:bg-gray-200 transition-colors">
          <FileText className="h-5 w-5 text-gray-600" />
        </div>
      )
    }
    
    if (platformStatus === 'scheduled') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-blue-100 group-hover:bg-blue-200 transition-colors">
          <Clock className="h-5 w-5 text-blue-600" />
        </div>
      )
    }
    
    // For pending - show nothing or a neutral icon
    return <div className="h-8 w-8" />
  }

  const handleUnschedule = async (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }

    if (post.status !== 'scheduled') {
      toast.error(tToasts('onlyScheduledCanUnscheduled'))
      return
    }

    setIsUnscheduling(post.id)
    try {
      const response = await fetch('/api/posts/disapprove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postIds: [post.id], userId: user.uid })
      })

      const data = await response.json()
      if (response.ok && data.success) {
        toast.success(tToasts('postUnscheduled'))
        window.location.reload()
      } else {
        toast.error(data.error || 'Failed to move post to draft')
      }
    } catch (error) {
      console.error('Error unscheduling post:', error)
      toast.error(tToasts('failedUnschedule'))
    } finally {
      setIsUnscheduling(null)
    }
  }

  const handlePostNow = async (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }

    if (post.status !== 'scheduled' && post.status !== 'draft') {
      toast.error('Only scheduled or draft posts can be posted now')
      return
    }

    setIsPostingNow(post.id)
    try {
      // Set scheduled time to 1 minute from now
      const scheduledDateTime = new Date()
      scheduledDateTime.setMinutes(scheduledDateTime.getMinutes() + 1)

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          scheduledFor: scheduledDateTime.toISOString(),
          status: post.status === 'draft' ? 'scheduled' : undefined,
          userId: user.uid
        })
      })

      const data = await response.json()
      if (response.ok && data.success) {
        toast.success(tToasts('postScheduledForNow'))
        window.location.reload()
      } else {
        toast.error(data.error || tToasts('failedPostNow'))
      }
    } catch (error) {
      console.error('Error posting now:', error)
      toast.error(tToasts('failedPostNow'))
    } finally {
      setIsPostingNow(null)
    }
  }

  const handleRetry = (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (onEditPost) {
      onEditPost(post)
    }
  }

  const handleViewPublished = (e: React.MouseEvent, post: ScheduledPost, platform: string, account: SocialAccount | null) => {
    e.stopPropagation()
    if (account) {
      const publishedUrl = getPublishedUrl(post, platform, account)
      if (publishedUrl) {
        window.open(publishedUrl, '_blank')
        return
      }
    }
    toast.error(tToasts('noPublishedUrl'))
  }

  const handleHeaderClick = (column: 'date' | 'status' | 'platform') => {
    onSortChange(column)
  }

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[], clickedIndex: number) => {
    e.preventDefault()
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: Math.min(clickedIndex, mediaUrls.length - 1) })
    }
  }

  return (
    <>
      <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
        <CardContent className="p-0">
          <Table>
          <TableHeader>
            <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
              <TableHead 
                className="w-[60px] pl-2 pr-2 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                onClick={() => handleHeaderClick('status')}
              >
                <div className="flex items-center justify-center gap-2">
                  <span>{t('status')}</span>
                  {getSortIcon('status', sortBy, sortOrder)}
                </div>
              </TableHead>
              <TableHead 
                className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none px-2 py-1 rounded -mx-2 -my-1" onClick={() => handleHeaderClick('platform')}>
                    <span>{t('platformAccount')}</span>
                    {getSortIcon('platform', sortBy, sortOrder)}
                  </div>
                  {onPlatformFilterChange && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0 hover:bg-gray-200"
                        >
                          <Filter className={cn("h-3.5 w-3.5", platformFilter.length > 0 && "text-palette-navy")} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent 
                        align="end" 
                        className={cn(
                          "bg-white border-gray-300 min-w-[200px]",
                          "shadow-lg shadow-palette-navy/5"
                        )}
                      >
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.preventDefault()
                            onPlatformFilterChange([])
                          }}
                          className={cn(
                            "cursor-pointer flex items-center justify-between px-3 py-2",
                            "hover:bg-white/50 transition-colors",
                            platformFilter.length === 0 && "bg-palette-gold/10"
                          )}
                        >
                          <span className="text-sm font-medium">{t('allPlatforms')}</span>
                          {platformFilter.length === 0 && (
                            <Check className="h-4 w-4 text-palette-navy" />
                          )}
                        </DropdownMenuItem>
                        {[
                          { value: 'x', label: 'X (Twitter)' },
                          { value: 'linkedin', label: 'LinkedIn' },
                          { value: 'facebook', label: 'Facebook' },
                          { value: 'threads', label: 'Threads' },
                          { value: 'youtube', label: 'YouTube' },
                          { value: 'instagram', label: 'Instagram' },
                          { value: 'reddit', label: 'Reddit' },
                          { value: 'tiktok', label: 'TikTok' },
                          { value: 'pinterest', label: 'Pinterest' },
                        ].map((platform) => {
                          const isSelected = platformFilter.includes(platform.value)
                          const logoPath = getPlatformLogo(platform.value)
                          return (
                            <DropdownMenuItem
                              key={platform.value}
                              onClick={(e) => {
                                e.preventDefault()
                                if (isSelected) {
                                  onPlatformFilterChange(platformFilter.filter(p => p !== platform.value))
                                } else {
                                  onPlatformFilterChange([...platformFilter, platform.value])
                                }
                              }}
                              className={cn(
                                "cursor-pointer flex items-center justify-between px-3 py-2",
                                "hover:bg-white/50 transition-colors",
                                isSelected && "bg-palette-gold/10"
                              )}
                            >
                              <div className="flex items-center gap-2">
                                {logoPath && (
                                  <div className="w-4 h-4 flex items-center justify-center flex-shrink-0">
                                    <Image
                                      src={logoPath}
                                      alt={platform.label}
                                      width={16}
                                      height={16}
                                      className="object-contain w-full h-full"
                                    />
                                  </div>
                                )}
                                <span className="text-sm font-medium">{platform.label}</span>
                              </div>
                              {isSelected && (
                                <Check className="h-4 w-4 text-palette-navy" />
                              )}
                            </DropdownMenuItem>
                          )
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </TableHead>
              <TableHead 
                className="w-[180px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                onClick={() => handleHeaderClick('date')}
              >
                <div className="flex items-center gap-2">
                  <span>Date</span>
                  {getSortIcon('date', sortBy, sortOrder)}
                </div>
              </TableHead>
              <TableHead className="w-[250px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">{t('content')}</TableHead>
              <TableHead className="w-[120px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">{t('media')}</TableHead>
              <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">
                <div className="flex items-center justify-between">
                  <span>{t('campaign')}</span>
                  {onCampaignFilterChange && campaigns.length > 0 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0 hover:bg-gray-200"
                        >
                          <Filter className={cn("h-3.5 w-3.5", campaignFilter.length > 0 && "text-palette-navy")} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent 
                        align="end" 
                        className={cn(
                          "bg-white border-gray-300 min-w-[200px]",
                          "shadow-lg shadow-palette-navy/5"
                        )}
                      >
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.preventDefault()
                            onCampaignFilterChange([])
                          }}
                          className={cn(
                            "cursor-pointer flex items-center justify-between px-3 py-2",
                            "hover:bg-white/50 transition-colors",
                            campaignFilter.length === 0 && "bg-palette-gold/10"
                          )}
                        >
                          <span className="text-sm font-medium">{t('allCampaigns')}</span>
                          {campaignFilter.length === 0 && (
                            <Check className="h-4 w-4 text-palette-navy" />
                          )}
                        </DropdownMenuItem>
                        {campaigns.map((campaign) => {
                          const isSelected = campaignFilter.includes(campaign.id)
                          return (
                            <DropdownMenuItem
                              key={campaign.id}
                              onClick={(e) => {
                                e.preventDefault()
                                if (isSelected) {
                                  onCampaignFilterChange(campaignFilter.filter(c => c !== campaign.id))
                                } else {
                                  onCampaignFilterChange([...campaignFilter, campaign.id])
                                }
                              }}
                              className={cn(
                                "cursor-pointer flex items-center justify-between px-3 py-2",
                                "hover:bg-white/50 transition-colors",
                                isSelected && "bg-palette-gold/10"
                              )}
                            >
                              <span className="text-sm font-medium truncate">{campaign.name}</span>
                              {isSelected && (
                                <Check className="h-4 w-4 text-palette-navy" />
                              )}
                            </DropdownMenuItem>
                          )
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </TableHead>
              <TableHead className="w-[200px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">{t('actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              // Skeleton loading rows
              Array.from({ length: 5 }).map((_, idx) => (
                <TableRow key={`skeleton-${idx}`} className="border-b border-gray-100">
                  <TableCell className="pl-2 pr-2 py-2.5">
                    <div className="flex items-center justify-center">
                      <Skeleton className="h-8 w-8 rounded-full" />
                    </div>
                  </TableCell>
                  <TableCell className="px-5 py-2.5">
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-8 w-8 rounded-lg" />
                      <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-4 w-20" />
                        <Skeleton className="h-3 w-16" />
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="px-5 py-2.5">
                    <Skeleton className="h-4 w-32" />
                  </TableCell>
                  <TableCell className="px-5 py-2.5">
                    <Skeleton className="h-4 w-48" />
                  </TableCell>
                  <TableCell className="px-5 py-2.5">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-10 w-10 rounded" />
                      <Skeleton className="h-10 w-10 rounded" />
                    </div>
                  </TableCell>
                  <TableCell className="px-5 py-2.5">
                    <Skeleton className="h-6 w-24 rounded-full" />
                  </TableCell>
                  <TableCell className="px-5 py-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <Skeleton className="h-8 w-8 rounded-md" />
                      <Skeleton className="h-8 w-8 rounded-md" />
                      <Skeleton className="h-8 w-8 rounded-md" />
                    </div>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              rows.map((row) => {
                const { post, platform, account } = row
                const campaign = campaigns.find(c => c.id === post.campaignId)
                
                // Build className - add colored left border for publications from same post
                let rowClassName = 'border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 dark:hover:bg-[#222222] transition-all duration-200 group'
                
                // Add colored left border if post has multiple platforms
                const platformCount = postPlatformCounts.get(post.id) || 1
                const hasMultiplePlatforms = platformCount > 1
                
                if (hasMultiplePlatforms) {
                  const postColor = postColorMap.get(post.id) || 'border-l-gray-400'
                  rowClassName += ` border-l-4 ${postColor}`
                }
                
                const rowKey = `${post.id}-${platform}-${account?.id || 'no-account'}`
                
                return (
                  <TableRow 
                    key={rowKey}
                    className={rowClassName}
                  >
                    <TableCell className="pl-2 pr-2 py-2.5">
                      <div className="flex items-center justify-center">
                        {getStatusIcon(row)}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      <div className="flex items-center gap-3">
                        {(() => {
                          const logoPath = getPlatformLogo(platform)
                          const displayName = getPlatformDisplayName(platform)
                          return (
                            <>
                              {logoPath && (
                                <div className="flex-shrink-0 w-8 h-8 rounded-lg bg-gray-50 flex items-center justify-center border border-gray-200 group-hover:border-gray-300 transition-colors">
                                  <Image
                                    src={logoPath}
                                    alt={displayName}
                                    width={18}
                                    height={18}
                                    className="object-contain"
                                  />
                                </div>
                              )}
                              <div className="flex flex-col min-w-0">
                                <span className="text-sm font-semibold text-gray-900 truncate">{displayName}</span>
                                {account && (
                                  <span className="text-xs text-gray-500 truncate">{account.accountName}</span>
                                )}
                              </div>
                            </>
                          )
                        })()}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      <div className="text-sm text-gray-700 font-medium">
                        {getDateDisplay(post)}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      <div className="text-sm text-gray-700 line-clamp-2 max-w-[250px]">
                        {post.content.text || (
                          <span className="text-gray-400 italic">No content</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      {post.content.mediaUrls && post.content.mediaUrls.length > 0 ? (
                        <div className="flex items-center gap-2">
                          <div className="flex -space-x-2">
                            {post.content.mediaUrls.slice(0, 3).map((url, idx) => {
                              const isVideo = isVideoUrl(url)
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    handleMediaClick(e, post.content.mediaUrls!, idx)
                                  }}
                                  className="w-10 h-10 rounded border-2 border-white bg-gray-100 overflow-hidden relative group cursor-pointer hover:scale-105 transition-transform"
                                >
                                  {isVideo ? (
                                    <>
                                      <video
                                        src={url}
                                        className="w-full h-full object-cover pointer-events-none"
                                        preload="metadata"
                                        muted
                                        playsInline
                                        onError={(e) => {
                                          const target = e.target as HTMLVideoElement
                                          target.style.display = 'none'
                                        }}
                                      />
                                      <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors pointer-events-none">
                                        <div className="w-4 h-4 bg-white/90 rounded-full flex items-center justify-center">
                                          <Play className="h-2.5 w-2.5 text-gray-900 ml-0.5" fill="currentColor" />
                                        </div>
                                      </div>
                                    </>
                                  ) : (
                                    <Image
                                      src={url}
                                      alt={`Media ${idx + 1}`}
                                      width={40}
                                      height={40}
                                      className="w-full h-full object-cover pointer-events-none"
                                      onError={(e) => {
                                        const target = e.target as HTMLImageElement
                                        target.style.display = 'none'
                                      }}
                                    />
                                  )}
                                </button>
                              )
                            })}
                          </div>
                          {post.content.mediaUrls.length > 3 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                handleMediaClick(e, post.content.mediaUrls!, 3)
                              }}
                              className="text-xs text-gray-500 font-medium hover:text-gray-700 cursor-pointer"
                            >
                              +{post.content.mediaUrls.length - 3}
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-sm text-gray-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      {campaign ? (
                        <Badge variant="outline" className="text-xs px-2.5 py-1 bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100/70 transition-colors font-medium">
                          {campaign.name}
                        </Badge>
                      ) : (
                        <span className="text-sm text-gray-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="px-5 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Post Preview */}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-blue-50 hover:text-blue-600 rounded-md"
                          onClick={(e) => {
                            // Get all platform accounts for this post to enable account selector
                            const platformAccounts = getPostPlatformAccounts(row.post, socialAccounts)
                            const previewRow: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> } = {
                              ...row,
                              platformAccounts: platformAccounts.length > 1 ? platformAccounts : undefined
                            }
                            onPreviewClick(previewRow, e)
                          }}
                          title="Preview Post"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>

                        {/* View Published Post - for published posts */}
                        {row.platformStatus === 'success' && account && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-green-50 hover:text-green-600 rounded-md"
                                onClick={(e) => handleViewPublished(e, post, row.platform, account)}
                                title="View Published Post"
                              >
                                <ExternalLink className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>View Published Post</p>
                            </TooltipContent>
                          </Tooltip>
                        )}

                        {/* Post Now - for scheduled and draft posts */}
                        {(post.status === 'scheduled' || post.status === 'draft') && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-green-50 hover:text-green-600 rounded-md disabled:opacity-30 disabled:cursor-not-allowed"
                                onClick={(e) => handlePostNow(e, post)}
                                disabled={isPostingNow === post.id}
                                title="Post Now"
                              >
                                <Send className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>{isPostingNow === post.id ? 'Posting Now...' : 'Post Now'}</p>
                            </TooltipContent>
                          </Tooltip>
                        )}

                        {/* Move to Draft - for scheduled posts */}
                        {post.status === 'scheduled' && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-orange-50 hover:text-orange-600 rounded-md disabled:opacity-30 disabled:cursor-not-allowed"
                                onClick={(e) => handleUnschedule(e, post)}
                                disabled={isUnscheduling === post.id}
                                title="Move to Draft"
                              >
                                <FileText className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>{isUnscheduling === post.id ? 'Moving to Draft...' : 'Move to Draft'}</p>
                            </TooltipContent>
                          </Tooltip>
                        )}

                        {/* Retry - for failed posts */}
                        {post.status === 'failed' && onEditPost && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-blue-50 hover:text-blue-600 rounded-md"
                                onClick={(e) => handleRetry(e, post)}
                                title="Retry/Edit Post"
                              >
                                <RotateCw className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>Retry/Edit Post</p>
                            </TooltipContent>
                          </Tooltip>
                        )}

                        {/* Edit Post */}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-purple-50 hover:text-purple-600 rounded-md disabled:opacity-30 disabled:cursor-not-allowed"
                              onClick={(e) => {
                                e.stopPropagation()
                                if (canEditOrDeletePost(post) && onEditPost) {
                                  onEditPost(post)
                                }
                              }}
                              disabled={!canEditOrDeletePost(post)}
                              title={canEditOrDeletePost(post) ? "Edit Post" : "Cannot edit published posts"}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>{canEditOrDeletePost(post) ? "Edit Post" : "Cannot edit published posts"}</p>
                          </TooltipContent>
                        </Tooltip>

                        {/* Delete Post */}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-50 hover:text-red-600 rounded-md disabled:opacity-30 disabled:cursor-not-allowed"
                              onClick={(e) => {
                                e.stopPropagation()
                                if (canEditOrDeletePost(post)) {
                                  onDeletePost(post)
                                }
                              }}
                              disabled={!canEditOrDeletePost(post)}
                              title={canEditOrDeletePost(post) ? "Delete Post" : "Cannot delete published posts"}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>{canEditOrDeletePost(post) ? "Delete Post" : "Cannot delete published posts"}</p>
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
    
    {/* Media Preview Dialog - rendered outside Card to avoid overflow issues */}
    {previewMedia && (
      <MediaPreviewDialog
        mediaUrls={previewMedia.urls}
        initialIndex={previewMedia.initialIndex}
        open={!!previewMedia}
        onOpenChange={(open) => !open && setPreviewMedia(null)}
      />
    )}
    </>
  )
}

