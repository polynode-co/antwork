'use client'

import React, { useState } from 'react'
import { reportHandledError } from '@/lib/error-reporting';
import Image from 'next/image'
import {
  FileText,
  Clock,
  Trash2,
  Eye,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Play,
  Filter,
  Check,
  RefreshCw,
  RotateCw,
  Send,
  Copy,
  MoreVertical,
  ExternalLink
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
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
import { ScheduledPost, SocialAccount, PlatformError } from '@/types/database'
import {
  PostPlatformRow,
  getPlatformStatus,
  getPlatformLogo,
  getPlatformDisplayName,
  getPublishedUrl,
  getDateDisplay,
  getCreatedDateDisplay,
  isVideoUrl,
  getPostOverallStatus,
  getAggregatedMetrics
} from '../shared/table-utils'
import { MetricsDisplay } from '../shared/metrics-display'
import { canDeletePost, cn } from '@/lib/utils'
import { MediaPreviewDialog } from '../dialogs/media-preview-dialog'
import { SchedulePostModal } from '../dialogs/schedule-post-modal'
import { MobilePostCard } from '../mobile-post-card'
import { getImageUrl } from '@/lib/image-utils'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useIsMobile } from '@/hooks/use-mobile'

interface PostsTableViewProps {
  rows: (PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> })[]
  loading?: boolean
  sortBy: 'date' | 'status' | 'platform' | 'created'
  sortOrder: 'asc' | 'desc'
  onSortChange: (column: 'date' | 'status' | 'platform' | 'created') => void
  onPreviewClick: (row: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> }, e: React.MouseEvent) => void
  onEditPost: (post: ScheduledPost) => void
  onDeletePost: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  hideCardWrapper?: boolean
  hideActions?: boolean
  onRowClick?: (post: ScheduledPost) => void
  platformFilter?: string[]
  statusFilter?: string[]
  statusTab?: 'draft' | 'scheduled' | 'published' | 'failed' | 'all'
  stats?: { drafts: number; scheduled: number; published: number; failed: number }
  onPlatformFilterChange?: (selected: string[]) => void
  onStatusTabChange?: (tab: 'draft' | 'scheduled' | 'published' | 'failed' | 'all') => void
  onRefresh?: () => void
  isRefreshing?: boolean
  // Header action buttons (e.g. Create Post)
  headerActions?: React.ReactNode
  // Footer slot (rendered inside the Card)
  footer?: React.ReactNode
}

const getStatusDisplay = (
  post: ScheduledPost,
  tStatus: (key: string) => string,
) => {
  const status = getPostOverallStatus(post)

  const chipStyles: Record<string, { bg: string; text: string; labelKey: string }> = {
    success: { bg: 'bg-green-100 dark:bg-[#22C55E20]', text: 'text-green-700 dark:text-[#22C55E]', labelKey: 'published' },
    draft: { bg: 'bg-gray-100 dark:bg-[#33333340]', text: 'text-gray-600 dark:text-[#777777]', labelKey: 'draft' },
    scheduled: { bg: 'bg-blue-100 dark:bg-[#3B82F620]', text: 'text-blue-700 dark:text-[#3B82F6]', labelKey: 'scheduled' },
    failed: { bg: 'bg-red-100 dark:bg-[#EF444420]', text: 'text-red-700 dark:text-[#EF4444]', labelKey: 'failed' },
  }

  const chip = chipStyles[status] || chipStyles.draft

  // For failed status, add tooltip with error details
  if (status === 'failed') {
    const failedPlatforms: Array<{ platform: string; error: PlatformError }> = []

    if (post.platformStatus) {
      Object.entries(post.platformStatus).forEach(([platform, platformStatus]) => {
        if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'failed') {
          failedPlatforms.push({ platform, error: platformStatus as PlatformError })
        } else if (platformStatus === 'failed') {
          failedPlatforms.push({ platform, error: { status: 'failed', errorMessage: 'Failed to publish', actionableAdvice: '' } })
        }
      })
    }

    const tooltipContent = failedPlatforms.length > 0
      ? failedPlatforms.map(({ platform, error }) => {
          const name = getPlatformDisplayName(platform)
          const msg = error.errorMessage || 'Failed to publish'
          return error.actionableAdvice ? `${name}:\n${msg}\n${error.actionableAdvice}` : `${name}: ${msg}`
        }).join('\n\n')
      : 'Failed to publish'

    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={`inline-flex items-center px-2 py-0.5 rounded font-jetbrains text-[10px] font-semibold cursor-help ${chip.bg} ${chip.text}`}>
              {tStatus(chip.labelKey)}
            </span>
          </TooltipTrigger>
          <TooltipContent side="right" className="max-w-xs bg-white dark:bg-[#141414] text-gray-900 dark:text-white border-gray-200 dark:border-[#222222]">
            <div className="whitespace-pre-line text-xs">{tooltipContent}</div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )
  }

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded font-jetbrains text-[10px] font-semibold ${chip.bg} ${chip.text}`}>
      {tStatus(chip.labelKey)}
    </span>
  )
}

const getSortIcon = (column: 'date' | 'status' | 'platform' | 'created', sortBy: 'date' | 'status' | 'platform' | 'created', sortOrder: 'asc' | 'desc') => {
  if (sortBy !== column) {
    return <ArrowUpDown className="h-4 w-4 text-gray-500 dark:text-[#555555]" />
  }
  return sortOrder === 'asc' 
    ? <ArrowUp className="h-4 w-4 text-palette-orange dark:text-palette-orange" />
    : <ArrowDown className="h-4 w-4 text-palette-orange dark:text-palette-orange" />
}

export function PostsTableView({
  rows,
  loading = false,
  sortBy,
  sortOrder,
  onSortChange,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  onReusePost,
  hideCardWrapper = false,
  hideActions = false,
  onRowClick,
  platformFilter = [],
  statusTab = 'all',
  stats = { drafts: 0, scheduled: 0, published: 0, failed: 0 },
  onPlatformFilterChange,
  onStatusTabChange,
  onRefresh,
  isRefreshing = false,
  headerActions,
  footer,
}: PostsTableViewProps) {
  const t = useTranslations('posts.table')
  const tStatus = useTranslations('posts.status')
  const tToasts = useTranslations('toasts.common')
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [isUnscheduling, setIsUnscheduling] = useState<string | null>(null)
  const [isPostingNow, setIsPostingNow] = useState<string | null>(null)
  const [postToSchedule, setPostToSchedule] = useState<ScheduledPost | null>(null)
  const { user } = useAuth()
  const isMobile = useIsMobile()

  const handleUnschedule = async (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }

    if (post.status !== 'scheduled') {
      toast.error('Only scheduled posts can be moved to draft')
      return
    }

    setIsUnscheduling(post.id)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/disapprove', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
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
        toast.error(data.error || 'Failed to move post to draft')
      }
    } catch (error) {
      reportHandledError(error, 'posts_table_view.handle_unschedule');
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

      const updateToken = await user.getIdToken()
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${updateToken}`,
        },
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
        if (onRefresh) {
          onRefresh()
        } else {
          window.location.reload()
        }
      } else {
        toast.error(data.error || tToasts('failedPostNow'))
      }
    } catch (error) {
      // error-reporting: log-only — a recoverable step; the UI falls back to the
      // path below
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

  // Mobile card view
  const mobileContent = (
    <div className="flex flex-col gap-1">
      {/* Status filter tabs */}
      <div className="flex items-center justify-between gap-2 px-1 py-3">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {([
            { value: 'all', count: stats.drafts + stats.scheduled + stats.published + stats.failed, activeBg: 'bg-[#FF6D1F]/10', activeText: 'text-[#FF6D1F]' },
            { value: 'draft', count: stats.drafts, activeBg: 'bg-[#33333340]', activeText: 'text-[#777777]' },
            { value: 'scheduled', count: stats.scheduled, activeBg: 'bg-[#3B82F6]/10', activeText: 'text-[#3B82F6]' },
            { value: 'published', count: stats.published, activeBg: 'bg-[#22C55E]/10', activeText: 'text-[#22C55E]' },
            { value: 'failed', count: stats.failed, activeBg: 'bg-[#EF4444]/10', activeText: 'text-[#EF4444]' },
          ] as const).map(({ value, count, activeBg, activeText }) => (
            <button
              key={value}
              onClick={() => onStatusTabChange?.(value)}
              className={cn(
                "px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap",
                statusTab === value
                  ? `${activeBg} ${activeText} font-semibold`
                  : "text-[#555555] hover:text-[#999999]"
              )}
            >
              {tStatus(value)} ({count})
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {onRefresh && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="h-8 w-8 p-0 hover:bg-[#141414]/50 text-[#777777]"
            >
              <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
            </Button>
          )}
          {headerActions}
        </div>
      </div>

      {/* Cards */}
      <div className="flex flex-col gap-3 px-1">
        {loading ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <div key={`skeleton-${idx}`} className="bg-[#0F0F0F] border border-[#1a1a1a] rounded-lg p-4">
              <div className="flex items-center justify-between mb-2">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-3 w-16" />
              </div>
              <Skeleton className="h-4 w-full mb-1" />
              <Skeleton className="h-4 w-3/4 mb-3" />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-4 rounded" />
                  <Skeleton className="h-4 w-4 rounded" />
                </div>
                <Skeleton className="h-8 w-8 rounded" />
              </div>
            </div>
          ))
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-2">
            <FileText className="h-12 w-12 text-white/30" />
            <p className="text-sm font-medium text-white">No posts match your filters</p>
            <p className="text-xs text-[#777777]">Try adjusting your filters</p>
          </div>
        ) : (
          rows.map((row) => (
            <MobilePostCard
              key={row.post.id}
              post={row.post}
              platformAccounts={row.platformAccounts}
              onPreviewClick={onPreviewClick}
              onEditPost={onEditPost}
              onDeletePost={onDeletePost}
              onReusePost={onReusePost}
              onRowClick={onRowClick}
              onPostNow={handlePostNow}
              onUnschedule={handleUnschedule}
              onSchedule={(post) => setPostToSchedule(post)}
              isPostingNow={isPostingNow === row.post.id}
              isUnscheduling={isUnscheduling === row.post.id}
              hideActions={hideActions}
              tStatus={tStatus}
              t={t}
            />
          ))
        )}
      </div>
    </div>
  )

  const tableContent = (
    <Table>
          <TableHeader>
            {/* Status Tabs Row */}
            <TableRow className="border-b border-gray-200 dark:border-[#1a1a1a] bg-transparent hover:bg-transparent">
              <TableHead colSpan={8} className="px-5 py-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-1">
                    {([
                      { value: 'all', count: stats.drafts + stats.scheduled + stats.published + stats.failed, activeBg: 'bg-[#FF6D1F]/10', activeText: 'text-[#FF6D1F]' },
                      { value: 'draft', count: stats.drafts, activeBg: 'bg-[#33333340]', activeText: 'text-[#777777]' },
                      { value: 'scheduled', count: stats.scheduled, activeBg: 'bg-[#3B82F6]/10', activeText: 'text-[#3B82F6]' },
                      { value: 'published', count: stats.published, activeBg: 'bg-[#22C55E]/10', activeText: 'text-[#22C55E]' },
                      { value: 'failed', count: stats.failed, activeBg: 'bg-[#EF4444]/10', activeText: 'text-[#EF4444]' },
                    ] as const).map(({ value, count, activeBg, activeText }) => (
                      <button
                        key={value}
                        onClick={() => onStatusTabChange?.(value)}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-medium transition-colors",
                          statusTab === value
                            ? `${activeBg} ${activeText} font-semibold`
                            : "text-[#555555] hover:text-[#999999]"
                        )}
                      >
                        {tStatus(value)} ({count})
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {onRefresh && (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={onRefresh}
                              disabled={isRefreshing}
                              className="h-8 w-8 p-0 hover:bg-gray-100 dark:hover:bg-[#141414]/50 text-gray-600 dark:text-[#777777] hover:text-gray-900 dark:hover:text-white"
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
                    {headerActions}
                  </div>
                </div>
              </TableHead>
            </TableRow>

            {/* Column Headers Row */}
            <TableRow className="border-b border-gray-200 dark:border-[#1a1a1a] bg-transparent hover:bg-transparent">
              <TableHead
                className="w-[90px] px-3 py-3 font-jetbrains font-semibold text-gray-500 dark:text-[#555555] text-[10px] uppercase tracking-[1px]"
              >
                <div
                  className="flex items-center gap-1.5 cursor-pointer hover:bg-gray-100 dark:hover:bg-[#141414]/50 transition-all duration-200 select-none px-1.5 py-1 rounded -mx-1.5 -my-1"
                  onClick={() => handleHeaderClick('status')}
                >
                  <span>{t('status')}</span>
                  {getSortIcon('status', sortBy, sortOrder)}
                </div>
              </TableHead>
              <TableHead
                className="w-[72px] px-3 py-3 font-jetbrains font-semibold text-gray-500 dark:text-[#555555] text-[10px] uppercase tracking-[1px]"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 cursor-pointer hover:bg-gray-100 dark:hover:bg-[#141414]/50 transition-all duration-200 select-none px-2 py-1 rounded -mx-2 -my-1" onClick={() => handleHeaderClick('platform')}>
                    <span>{t('platforms')}</span>
                    {getSortIcon('platform', sortBy, sortOrder)}
                  </div>
                  {onPlatformFilterChange && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0 hover:bg-gray-100 dark:hover:bg-[#141414]/50"
                        >
                          <Filter className={cn("h-3.5 w-3.5 text-gray-600 dark:text-[#777777]", platformFilter.length > 0 && "text-palette-orange")} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent 
                        align="end" 
                        className={cn(
                          "bg-white dark:bg-[#0A0A0A] border-gray-200 dark:border-[#222222] min-w-[200px]",
                          "shadow-lg shadow-black/20"
                        )}
                      >
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.preventDefault()
                            onPlatformFilterChange([])
                          }}
                          className={cn(
                            "cursor-pointer flex items-center justify-between px-3 py-2",
                            "hover:bg-gray-100 dark:hover:bg-[#141414]/50 transition-colors text-gray-900 dark:text-white",
                            platformFilter.length === 0 && "bg-palette-orange/10"
                          )}
                        >
                          <span className="text-sm font-medium">{t('allPlatforms')}</span>
                          {platformFilter.length === 0 && (
                            <Check className="h-4 w-4 text-palette-orange" />
                          )}
                        </DropdownMenuItem>
                        {[
                          { value: 'x', label: 'X (Twitter)' },
                          { value: 'linkedin', label: 'LinkedIn' },
                          { value: 'facebook', label: 'Facebook' },
                          { value: 'threads', label: 'Threads' },
                          { value: 'youtube', label: 'YouTube' },
                          { value: 'instagram', label: 'Instagram' },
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
                                "hover:bg-gray-100 dark:hover:bg-[#141414]/50 transition-colors text-gray-900 dark:text-white",
                                isSelected && "bg-palette-orange/10"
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
                                      className={`object-contain w-full h-full ${platform.value === 'x' || platform.value === 'tiktok' || platform.value === 'threads' ? 'dark:invert' : ''}`}
                                    />
                                  </div>
                                )}
                                <span className="text-sm font-medium">{platform.label}</span>
                              </div>
                              {isSelected && (
                                <Check className="h-4 w-4 text-palette-orange" />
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
                className="w-[140px] px-3 py-3 font-jetbrains font-semibold text-gray-500 dark:text-[#555555] text-[10px] uppercase tracking-[1px]"
              >
                <div
                  className="flex items-center gap-1.5 cursor-pointer hover:bg-gray-100 dark:hover:bg-[#141414]/50 transition-all duration-200 select-none px-1.5 py-1 rounded -mx-1.5 -my-1"
                  onClick={() => handleHeaderClick('created')}
                >
                  <span>{t('created')}</span>
                  {getSortIcon('created', sortBy, sortOrder)}
                </div>
              </TableHead>
              <TableHead
                className="w-[140px] px-3 py-3 font-jetbrains font-semibold text-gray-500 dark:text-[#555555] text-[10px] uppercase tracking-[1px]"
              >
                <div
                  className="flex items-center gap-1.5 cursor-pointer hover:bg-gray-100 dark:hover:bg-[#141414]/50 transition-all duration-200 select-none px-1.5 py-1 rounded -mx-1.5 -my-1"
                  onClick={() => handleHeaderClick('date')}
                >
                  <span>{t('publishDate')}</span>
                  {getSortIcon('date', sortBy, sortOrder)}
                </div>
              </TableHead>
              <TableHead className="px-3 py-3 font-jetbrains font-semibold text-gray-500 dark:text-[#555555] text-[10px] uppercase tracking-[1px]">{t('content')}</TableHead>
              <TableHead className="w-[80px] px-3 py-3 font-jetbrains font-semibold text-gray-500 dark:text-[#555555] text-[10px] uppercase tracking-[1px]">{t('media')}</TableHead>
              <TableHead className="w-[180px] px-3 py-3 font-jetbrains font-semibold text-gray-500 dark:text-[#555555] text-[10px] uppercase tracking-[1px]">{t('engagement')}</TableHead>
              {!hideActions && (
                <TableHead className="w-[180px] px-3 py-3 font-jetbrains font-semibold text-gray-500 dark:text-[#555555] text-[10px] uppercase tracking-[1px] text-right">{t('actions')}</TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              // Skeleton loading rows
              Array.from({ length: 5 }).map((_, idx) => (
                <TableRow key={`skeleton-${idx}`} className="border-b border-gray-200 dark:border-[#222222] hover:bg-gray-100/50 dark:hover:bg-white/[0.03]">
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
                    <Skeleton className="h-4 w-28" />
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
                    <Skeleton className="h-4 w-32" />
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
                    <FileText className="h-12 w-12 text-gray-300 dark:text-white/30" />
                    <p className="text-sm font-medium text-gray-900 dark:text-white">No posts match your filters</p>
                    <p className="text-xs text-gray-600 dark:text-[#777777]">Try adjusting your filters to find what you&apos;re looking for</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => {
                const { post, platformAccounts } = row

                // Get the first platform/account for initial preview selection
                // This will be used as the default, but all platform accounts are passed
                // so the preview dialog can handle account switching for multiple accounts
                const firstPlatform = platformAccounts.length > 0 ? platformAccounts[0] : null
                
                return (
                  <TableRow 
                    key={post.id}
                    className={cn(
                      "border-b border-gray-200 dark:border-[#1a1a1a] hover:bg-gray-50 dark:hover:bg-white/[0.02] transition-all duration-200 group",
                      onRowClick && "cursor-pointer"
                    )}
                    onClick={onRowClick ? () => onRowClick(post) : undefined}
                  >
                    <TableCell className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        {getStatusDisplay(post, tStatus)}
                        {(() => {
                          // Direct link to the live post on the platform. Single-account posts
                          // have exactly one publishedUrl; rendered next to the chip so users
                          // can jump to their post without opening the detail modal.
                          if (post.status !== 'published') return null
                          const platform = firstPlatform?.platform
                          if (!platform) return null
                          const url = getPublishedUrl(post, platform, firstPlatform?.account ?? null)
                          if (!url) return null
                          const platformName = getPlatformDisplayName(platform)
                          return (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <a
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex h-5 w-5 items-center justify-center rounded text-gray-500 dark:text-[#777777] hover:text-palette-orange hover:bg-gray-100 dark:hover:bg-[#141414]/50 transition-colors"
                                    aria-label={`View on ${platformName}`}
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                </TooltipTrigger>
                                <TooltipContent className="bg-white dark:bg-[#0A0A0A] text-gray-900 dark:text-white border-gray-200 dark:border-[#222222]">
                                  <p className="text-xs">View on {platformName}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )
                        })()}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {platformAccounts.length > 0 ? (
                          platformAccounts.map((pa, idx) => {
                            const logoPath = getPlatformLogo(pa.platform)
                            const displayName = getPlatformDisplayName(pa.platform)
                            const account = pa.account
                            const handle = account?.accountHandle || account?.accountName || displayName
                            const initials = (account?.accountName || account?.accountHandle || displayName)
                              .split(/\s+/)
                              .map(s => s[0])
                              .filter(Boolean)
                              .slice(0, 2)
                              .join('')
                              .toUpperCase()

                            return (
                              <TooltipProvider key={`${pa.platform}-${account?.id || idx}`} delayDuration={200}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="relative inline-flex h-7 w-7 items-center justify-center cursor-help">
                                      {/* Avatar — connected account's profile pic, falls back to initials. */}
                                      <div className="h-7 w-7 rounded-full bg-gray-200 dark:bg-[#222222] overflow-hidden flex items-center justify-center text-[9px] font-semibold text-gray-600 dark:text-[#999999]">
                                        {account?.profileImageUrl ? (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img
                                            src={account.profileImageUrl}
                                            alt={handle}
                                            referrerPolicy="no-referrer"
                                            className="h-full w-full object-cover"
                                          />
                                        ) : (
                                          <span>{initials || '?'}</span>
                                        )}
                                      </div>
                                      {/* Platform badge — small icon overlapping the avatar's bottom-right. */}
                                      {logoPath && (
                                        <div className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-white dark:bg-[#0A0A0A] flex items-center justify-center shadow-sm border border-gray-200 dark:border-[#222222]">
                                          <Image
                                            src={logoPath}
                                            alt={displayName}
                                            width={9}
                                            height={9}
                                            className={`object-contain ${pa.platform === 'x' || pa.platform === 'tiktok' || pa.platform === 'threads' ? 'dark:invert' : ''}`}
                                          />
                                        </div>
                                      )}
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-white dark:bg-[#0A0A0A] text-gray-900 dark:text-white text-xs border-gray-200 dark:border-[#222222]">
                                    <p className="font-medium">{account?.accountName || displayName}</p>
                                    {account?.accountHandle && (
                                      <p className="text-gray-500 dark:text-[#777777] text-[10px]">@{account.accountHandle.replace(/^@/, '')}</p>
                                    )}
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )
                          })
                        ) : (
                          <span className="text-xs text-gray-500 dark:text-[#555555] italic">—</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <div className="text-xs text-gray-600 dark:text-[#777777]">
                        {getCreatedDateDisplay(post)}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <div className="text-xs text-gray-900 dark:text-white font-medium">
                        {getDateDisplay(post)}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <div className="text-sm text-gray-900 dark:text-white font-medium line-clamp-3">
                        {post.content.text || (
                          <span className="text-gray-500 dark:text-[#555555] italic font-normal">No content</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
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
                                  className="w-10 h-10 rounded border-2 border-gray-200 dark:border-[#222222] bg-white dark:bg-[#0A0A0A] overflow-hidden relative group cursor-pointer hover:scale-105 transition-transform"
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
                                        <div className="w-4 h-4 bg-white/90 dark:bg-[#0A0A0A]/90 rounded-full flex items-center justify-center">
                                          <Play className="h-2.5 w-2.5 text-gray-900 ml-0.5 dark:text-white" fill="currentColor" />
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
                              className="text-xs text-gray-600 dark:text-[#777777] font-medium hover:text-gray-900 dark:hover:text-white cursor-pointer"
                            >
                              +{post.content.mediaUrls.length - 3}
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-sm text-gray-500 dark:text-[#555555]">—</span>
                      )}
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      {(() => {
                        const aggregated = getAggregatedMetrics(post)
                        if (!aggregated) {
                          return <span className="text-xs text-gray-900/40 dark:text-white/40">—</span>
                        }
                        return <MetricsDisplay metrics={aggregated} compact />
                      })()}
                    </TableCell>
                    {!hideActions && (() => {
                      const overallStatus = getPostOverallStatus(post);
                      const canSchedule = (post.status === 'draft' || post.status === 'scheduled') && overallStatus !== 'failed';
                      const canPreview = platformAccounts.length > 0;
                      const canPostNow = post.status === 'scheduled' || post.status === 'draft';
                      const canMoveToDraft = post.status === 'scheduled';
                      const canRetry = post.status === 'failed';
                      const canReuse = !!onReusePost;
                      const canDelete = !isMobile && canDeletePost(post);
                      const hasAnyAction = canSchedule || canPreview || canPostNow || canMoveToDraft || canRetry || canReuse || canDelete;

                      return (
                        <TableCell className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end">
                            {hasAnyAction && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0 hover:bg-gray-100 dark:hover:bg-[#141414]/50 rounded-md"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48">
                                  {canSchedule && (
                                    <DropdownMenuItem
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setPostToSchedule(post)
                                      }}
                                    >
                                      <Clock className="h-4 w-4 mr-2" />
                                      {t('schedulePost')}
                                    </DropdownMenuItem>
                                  )}
                                  {canPreview && (
                                    <DropdownMenuItem
                                      onClick={(e) => {
                                        const previewRow: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> } = {
                                          post,
                                          platform: firstPlatform?.platform || 'multiple',
                                          account: firstPlatform?.account || null,
                                          platformStatus: firstPlatform ? getPlatformStatus(post, firstPlatform.platform) : 'draft',
                                          platformAccounts: platformAccounts
                                        }
                                        onPreviewClick(previewRow, e as unknown as React.MouseEvent)
                                      }}
                                    >
                                      <Eye className="h-4 w-4 mr-2" />
                                      {t('previewPost')}
                                    </DropdownMenuItem>
                                  )}
                                  {canPostNow && (
                                    <DropdownMenuItem
                                      onClick={(e) => handlePostNow(e as unknown as React.MouseEvent, post)}
                                      disabled={isPostingNow === post.id}
                                    >
                                      <Send className="h-4 w-4 mr-2" />
                                      {isPostingNow === post.id ? t('postingNow') : t('postNow')}
                                    </DropdownMenuItem>
                                  )}
                                  {canMoveToDraft && (
                                    <DropdownMenuItem
                                      onClick={(e) => handleUnschedule(e as unknown as React.MouseEvent, post)}
                                      disabled={isUnscheduling === post.id}
                                    >
                                      <FileText className="h-4 w-4 mr-2" />
                                      {isUnscheduling === post.id ? t('movingToDraft') : t('moveToDraft')}
                                    </DropdownMenuItem>
                                  )}
                                  {canRetry && (
                                    <DropdownMenuItem
                                      onClick={(e) => handleRetry(e as unknown as React.MouseEvent, post)}
                                    >
                                      <RotateCw className="h-4 w-4 mr-2" />
                                      {t('retryEditPost')}
                                    </DropdownMenuItem>
                                  )}
                                  {canReuse && (
                                    <DropdownMenuItem
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        onReusePost!(post)
                                      }}
                                    >
                                      <Copy className="h-4 w-4 mr-2" />
                                      {t('reusePost')}
                                    </DropdownMenuItem>
                                  )}
                                  {canDelete && (
                                    <DropdownMenuItem
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        onDeletePost(post)
                                      }}
                                      className="text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
                                    >
                                      <Trash2 className="h-4 w-4 mr-2" />
                                      {t('deletePost')}
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        </TableCell>
                      )
                    })()}
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
  )

  const dialogs = (
    <>
      {previewMedia && (
        <MediaPreviewDialog
          mediaUrls={previewMedia.urls}
          initialIndex={previewMedia.initialIndex}
          open={!!previewMedia}
          onOpenChange={(open) => !open && setPreviewMedia(null)}
        />
      )}
      <SchedulePostModal
        post={postToSchedule}
        open={!!postToSchedule}
        onOpenChange={(open) => !open && setPostToSchedule(null)}
        onScheduleComplete={() => {
          if (onRefresh) {
            onRefresh()
          } else {
            window.location.reload()
          }
        }}
      />
    </>
  )

  // Mobile: render card view
  if (isMobile) {
    return (
      <>
        {mobileContent}
        {dialogs}
      </>
    )
  }

  if (hideCardWrapper) {
    return (
      <>
        {tableContent}
        {dialogs}
      </>
    )
  }

  return (
    <>
      <Card className="border-0 bg-transparent shadow-none overflow-hidden">
        <CardContent className="p-0">
          {tableContent}
        </CardContent>
        {footer}
      </Card>
      {dialogs}
    </>
  )
}

