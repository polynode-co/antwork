'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { 
  FileText,
  Clock,
  CheckCircle2,
  AlertCircle,
  Edit,
  Trash2,
  Eye,
  CheckCircle,
  XCircle,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Play,
  Filter,
  Check,
  RefreshCw,
  X,
  RotateCw,
  ExternalLink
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ScheduledPost, Campaign, SocialAccount, PlatformError } from '@/types/database'
import { 
  PostPlatformRow,
  getPlatformStatus,
  getPlatformLogo,
  getPlatformDisplayName,
  getDateDisplay,
  getCreatedDateDisplay,
  isVideoUrl,
  getPostOverallStatus,
  getPublishedUrl
} from '../shared/table-utils'
import { canEditOrDeletePost, cn } from '@/lib/utils'
import { MediaPreviewDialog } from '../dialogs/media-preview-dialog'
import { getImageUrl } from '@/lib/image-utils'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'

interface PostsTableViewProps {
  rows: (PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> })[]
  campaigns: Campaign[]
  loading?: boolean
  sortBy: 'date' | 'status' | 'platform' | 'created'
  sortOrder: 'asc' | 'desc'
  onSortChange: (column: 'date' | 'status' | 'platform' | 'created') => void
  onPreviewClick: (row: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> }, e: React.MouseEvent) => void
  onEditPost: (post: ScheduledPost) => void
  onDeletePost: (post: ScheduledPost) => void
  hideCardWrapper?: boolean
  hideActions?: boolean
  onRowClick?: (post: ScheduledPost) => void
  platformFilter?: string[]
  campaignFilter?: string[]
  statusFilter?: string[]
  statusTab?: 'draft' | 'scheduled' | 'published' | 'failed' | 'all'
  stats?: { drafts: number; scheduled: number; published: number; failed: number }
  onPlatformFilterChange?: (selected: string[]) => void
  onCampaignFilterChange?: (selected: string[]) => void
  onStatusTabChange?: (tab: 'draft' | 'scheduled' | 'published' | 'failed' | 'all') => void
  onRefresh?: () => void
  isRefreshing?: boolean
}

const getStatusIcon = (post: ScheduledPost, platformAccounts?: Array<{ platform: string; account: SocialAccount | null }>) => {
  // Pass platformAccounts to getPostOverallStatus so it checks ALL target accounts
  const status = getPostOverallStatus(post, undefined, platformAccounts)
  
  if (status === 'success') {
    return (
      <div className="flex items-center justify-center w-8 h-8 rounded-full bg-green-100 group-hover:bg-green-200 transition-colors">
        <CheckCircle2 className="h-5 w-5 text-green-600" />
      </div>
    )
  }
  
  if (status === 'failed') {
    // Collect all failed platform errors
    const failedPlatforms: Array<{ platform: string; error: PlatformError }> = []
    
    if (post.platformStatus) {
      Object.entries(post.platformStatus).forEach(([platform, platformStatus]) => {
        if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'failed') {
          failedPlatforms.push({
            platform,
            error: platformStatus as PlatformError
          })
        } else if (platformStatus === 'failed') {
          // Handle string 'failed' status - create a basic error object
          failedPlatforms.push({
            platform,
            error: {
              status: 'failed',
              errorMessage: 'Failed to publish',
              actionableAdvice: ''
            }
          })
        }
      })
    }
    
    // Build tooltip content
    let tooltipContent = ''
    if (failedPlatforms.length > 0) {
      const errorMessages = failedPlatforms.map(({ platform, error }) => {
        const platformName = getPlatformDisplayName(platform)
        const errorMsg = error.errorMessage || 'Failed to publish'
        const advice = error.actionableAdvice || ''
        
        if (advice) {
          return `${platformName}:\n${errorMsg}\n${advice}`
        }
        return `${platformName}: ${errorMsg}`
      })
      
      tooltipContent = errorMessages.join('\n\n')
    } else {
      tooltipContent = 'Failed to publish'
    }
    
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="flex items-center justify-center w-8 h-8 rounded-full bg-red-100 group-hover:bg-red-200 transition-colors cursor-help">
              <AlertCircle className="h-5 w-5 text-red-600" />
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
  
  if (status === 'draft') {
    return (
      <div className="flex items-center justify-center w-8 h-8 rounded-full bg-gray-100 group-hover:bg-gray-200 transition-colors">
        <FileText className="h-5 w-5 text-gray-600" />
      </div>
    )
  }
  
  if (status === 'scheduled') {
    return (
      <div className="flex items-center justify-center w-8 h-8 rounded-full bg-blue-100 group-hover:bg-blue-200 transition-colors">
        <Clock className="h-5 w-5 text-blue-600" />
      </div>
    )
  }
  
  return <div className="h-8 w-8" />
}

const getSortIcon = (column: 'date' | 'status' | 'platform' | 'created', sortBy: 'date' | 'status' | 'platform' | 'created', sortOrder: 'asc' | 'desc') => {
  if (sortBy !== column) {
    return <ArrowUpDown className="h-4 w-4 text-gray-400" />
  }
  return sortOrder === 'asc' 
    ? <ArrowUp className="h-4 w-4 text-palette-navy" />
    : <ArrowDown className="h-4 w-4 text-palette-navy" />
}

export function PostsTableView({
  rows,
  campaigns,
  loading = false,
  sortBy,
  sortOrder,
  onSortChange,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  hideCardWrapper = false,
  hideActions = false,
  onRowClick,
  platformFilter = [],
  campaignFilter = [],
  statusTab = 'all',
  stats = { drafts: 0, scheduled: 0, published: 0, failed: 0 },
  onPlatformFilterChange,
  onCampaignFilterChange,
  onStatusTabChange,
  onRefresh,
  isRefreshing = false
}: PostsTableViewProps) {
  const t = useTranslations('posts.table')
  const tStatus = useTranslations('posts.status')
  const tToasts = useTranslations('toasts.common')
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [isUnscheduling, setIsUnscheduling] = useState<string | null>(null)
  const { user } = useAuth()

  const handleUnschedule = async (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }

    if (post.status !== 'scheduled') {
      toast.error('Only scheduled posts can be unscheduled')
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
        if (onRefresh) {
          onRefresh()
        } else {
          window.location.reload()
        }
      } else {
        toast.error(data.error || 'Failed to unschedule post')
      }
    } catch (error) {
      console.error('Error unscheduling post:', error)
      toast.error(tToasts('failedUnschedule'))
    } finally {
      setIsUnscheduling(null)
    }
  }

  const handleRetry = (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (onEditPost) {
      onEditPost(post)
    }
  }

  const handleViewPublished = (e: React.MouseEvent, post: ScheduledPost, platformAccounts: Array<{ platform: string; account: SocialAccount | null }>) => {
    e.stopPropagation()
    // Get the first published URL from any platform
    for (const { platform, account } of platformAccounts) {
      if (account) {
        const publishedUrl = getPublishedUrl(post, platform, account)
        if (publishedUrl) {
          window.open(publishedUrl, '_blank')
          return
        }
      }
    }
    toast.error(tToasts('noPublishedUrl'))
  }

  const hasPublishedUrl = (post: ScheduledPost, platformAccounts: Array<{ platform: string; account: SocialAccount | null }>): boolean => {
    for (const { platform, account } of platformAccounts) {
      if (account) {
        const publishedUrl = getPublishedUrl(post, platform, account)
        if (publishedUrl) return true
      }
    }
    return false
  }

  const handleHeaderClick = (column: 'date' | 'status' | 'platform' | 'created') => {
    onSortChange(column)
  }

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[], clickedIndex: number) => {
    e.preventDefault()
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: Math.min(clickedIndex, mediaUrls.length - 1) })
    }
  }

  const tableContent = (
    <Table>
          <TableHeader>
            {/* Status Tabs Row */}
            <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
              <TableHead colSpan={8} className="px-5 py-3">
                <div className="flex items-center justify-between gap-4">
                  <Tabs value={statusTab} onValueChange={(value) => onStatusTabChange?.(value as 'draft' | 'scheduled' | 'published' | 'failed' | 'all')}>
                    <TabsList className="bg-transparent border-0 w-full md:w-auto h-auto p-1">
                      <TabsTrigger 
                        value="all" 
                        className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                      >
                        {tStatus('all')} ({stats.drafts + stats.scheduled + stats.published + stats.failed})
                      </TabsTrigger>
                      <TabsTrigger 
                        value="draft" 
                        className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-gray-600" />
                          <span>{tStatus('draft')} ({stats.drafts})</span>
                        </div>
                      </TabsTrigger>
                      <TabsTrigger 
                        value="scheduled" 
                        className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 text-blue-600" />
                          <span>{tStatus('scheduled')} ({stats.scheduled})</span>
                        </div>
                      </TabsTrigger>
                      <TabsTrigger 
                        value="published"
                        className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-green-600" />
                          <span>{tStatus('published')} ({stats.published})</span>
                        </div>
                      </TabsTrigger>
                      <TabsTrigger 
                        value="failed" 
                        className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <AlertCircle className="h-4 w-4 text-red-600" />
                          <span>{tStatus('failed')} ({stats.failed})</span>
                        </div>
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  {onRefresh && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={onRefresh}
                            disabled={isRefreshing}
                            className="h-8 w-8 p-0 hover:bg-gray-200/70 text-gray-600 hover:text-gray-800"
                          >
                            <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>Refresh posts</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                </div>
              </TableHead>
            </TableRow>

            {/* Column Headers Row */}
            <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
              <TableHead 
                className="w-[120px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                onClick={() => handleHeaderClick('status')}
              >
                <div className="flex items-center gap-2">
                  <span>{t('status')}</span>
                  {getSortIcon('status', sortBy, sortOrder)}
                </div>
              </TableHead>
              <TableHead 
                className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none px-2 py-1 rounded -mx-2 -my-1" onClick={() => handleHeaderClick('platform')}>
                    <span>{t('platforms')}</span>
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
                onClick={() => handleHeaderClick('created')}
              >
                <div className="flex items-center gap-2">
                  <span>{t('created')}</span>
                  {getSortIcon('created', sortBy, sortOrder)}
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
              {!hideActions && (
                <TableHead className="w-[200px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">{t('actions')}</TableHead>
              )}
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
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-6 w-6 rounded" />
                      <Skeleton className="h-6 w-6 rounded" />
                    </div>
                  </TableCell>
                  <TableCell className="px-5 py-2.5">
                    <Skeleton className="h-4 w-32" />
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
                  {!hideActions && (
                    <TableCell className="px-5 py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <Skeleton className="h-8 w-8 rounded-md" />
                        <Skeleton className="h-8 w-8 rounded-md" />
                        <Skeleton className="h-8 w-8 rounded-md" />
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              // Empty state when no rows match filters
              <TableRow>
                <TableCell colSpan={hideActions ? 7 : 8} className="px-5 py-12 text-center">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <FileText className="h-12 w-12 text-gray-300" />
                    <p className="text-sm font-medium text-gray-700">No posts match your filters</p>
                    <p className="text-xs text-gray-500">Try adjusting your filters to find what you&apos;re looking for</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => {
                const { post, platformAccounts } = row
                const campaign = campaigns.find(c => c.id === post.campaignId)
                
                // Get the first platform/account for initial preview selection
                // This will be used as the default, but all platform accounts are passed
                // so the preview dialog can handle account switching for multiple accounts
                const firstPlatform = platformAccounts.length > 0 ? platformAccounts[0] : null
                
                return (
                  <TableRow 
                    key={post.id}
                    className={cn(
                      "border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group",
                      onRowClick && "cursor-pointer"
                    )}
                    onClick={onRowClick ? () => onRowClick(post) : undefined}
                  >
                    <TableCell className="pl-2 pr-2 py-2.5">
                      <div className="flex items-center justify-center">
                        {getStatusIcon(post, platformAccounts)}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {platformAccounts.length > 0 ? (
                          platformAccounts.map((pa, idx) => {
                            const logoPath = getPlatformLogo(pa.platform)
                            const displayName = getPlatformDisplayName(pa.platform)
                            const platformStatus = getPlatformStatus(post, pa.platform)
                            const account = pa.account
                            
                            return (
                              <TooltipProvider key={`${pa.platform}-${account?.id || idx}`} delayDuration={200}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="relative inline-flex items-center justify-center cursor-help">
                                      {logoPath && (
                                        <div className="relative">
                                          <Image
                                            src={logoPath}
                                            alt={displayName}
                                            width={24}
                                            height={24}
                                            className="object-contain"
                                          />
                                          {/* Status indicator overlay - bottom right corner with spacing */}
                                          {platformStatus === 'success' && (
                                            <div className="absolute -bottom-1 -right-1 bg-white rounded-full p-0.5 shadow-sm border border-gray-200">
                                              <CheckCircle className="h-2.5 w-2.5 text-green-600" fill="currentColor" />
                                            </div>
                                          )}
                                          {platformStatus === 'failed' && (
                                            <div className="absolute -bottom-1 -right-1 bg-white rounded-full p-0.5 shadow-sm border border-gray-200">
                                              <XCircle className="h-2.5 w-2.5 text-red-600" fill="currentColor" />
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-gray-800 text-white text-xs">
                                    <p className="font-medium">{account?.accountName || displayName}</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )
                          })
                        ) : (
                          <span className="text-xs text-gray-400 italic">No platforms</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      <div className="text-sm text-gray-600">
                        {getCreatedDateDisplay(post)}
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
                                      src={getImageUrl(url) || url}
                                      alt={`Media ${idx + 1}`}
                                      width={40}
                                      height={40}
                                      className="w-full h-full object-cover pointer-events-none"
                                      unoptimized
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
                    {!hideActions && (
                      <TableCell className="px-5 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Post Preview */}
                          {platformAccounts.length > 0 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-blue-50 hover:text-blue-600 rounded-md"
                              onClick={(e) => {
                                // Always pass all platform accounts so the preview dialog can handle
                                // account switching, especially when there are multiple accounts from the same platform
                                const previewRow: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> } = {
                                  post,
                                  platform: firstPlatform?.platform || 'multiple',
                                  account: firstPlatform?.account || null,
                                  platformStatus: firstPlatform ? getPlatformStatus(post, firstPlatform.platform) : 'draft',
                                  platformAccounts: platformAccounts // Pass all platform accounts for selector
                                }
                                onPreviewClick(previewRow, e)
                              }}
                              title="Preview Post"
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                          )}

                          {/* View Published Post - for published posts */}
                          {post.status === 'published' && hasPublishedUrl(post, platformAccounts) && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-green-50 hover:text-green-600 rounded-md"
                                  onClick={(e) => handleViewPublished(e, post, platformAccounts)}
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

                          {/* Unschedule - for scheduled posts */}
                          {post.status === 'scheduled' && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-orange-50 hover:text-orange-600 rounded-md disabled:opacity-30 disabled:cursor-not-allowed"
                                  onClick={(e) => handleUnschedule(e, post)}
                                  disabled={isUnscheduling === post.id}
                                  title="Unschedule Post"
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p>{isUnscheduling === post.id ? 'Unscheduling...' : 'Unschedule Post'}</p>
                              </TooltipContent>
                            </Tooltip>
                          )}

                          {/* Retry - for failed posts */}
                          {post.status === 'failed' && (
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
                                  if (canEditOrDeletePost(post)) {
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
                    )}
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
  )

  if (hideCardWrapper) {
    return (
      <>
        {tableContent}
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

  return (
    <>
      <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
        <CardContent className="p-0">
          {tableContent}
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

