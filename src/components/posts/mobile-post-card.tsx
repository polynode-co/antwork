'use client'

import React from 'react'
import Image from 'next/image'
import {
  Clock,
  FileText,
  Trash2,
  Eye,
  Send,
  RotateCw,
  Copy,
  MoreVertical,
  ImageIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ScheduledPost, SocialAccount } from '@/types/database'
import {
  PostPlatformRow,
  getPlatformStatus,
  getPlatformLogo,
  getPlatformDisplayName,
  getDateDisplay,
  getPostOverallStatus,
} from './shared/table-utils'
import { canEditOrDeletePost, cn } from '@/lib/utils'

interface MobilePostCardProps {
  post: ScheduledPost
  platformAccounts: Array<{ platform: string; account: SocialAccount | null }>
  onPreviewClick: (row: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> }, e: React.MouseEvent) => void
  onEditPost: (post: ScheduledPost) => void
  onDeletePost: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  onRowClick?: (post: ScheduledPost) => void
  onPostNow?: (e: React.MouseEvent, post: ScheduledPost) => void
  onUnschedule?: (e: React.MouseEvent, post: ScheduledPost) => void
  onSchedule?: (post: ScheduledPost) => void
  isPostingNow?: boolean
  isUnscheduling?: boolean
  hideActions?: boolean
  tStatus: (key: string) => string
  t: (key: string) => string
}

const statusStyles: Record<string, { dot: string; text: string; label: string }> = {
  success: { dot: 'bg-green-500', text: 'text-green-600 dark:text-[#22C55E]', label: 'published' },
  draft: { dot: 'bg-gray-400 dark:bg-[#555555]', text: 'text-gray-500 dark:text-[#777777]', label: 'draft' },
  scheduled: { dot: 'bg-blue-500', text: 'text-blue-600 dark:text-[#3B82F6]', label: 'scheduled' },
  failed: { dot: 'bg-red-500', text: 'text-red-600 dark:text-[#EF4444]', label: 'failed' },
}

export function MobilePostCard({
  post,
  platformAccounts,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  onReusePost,
  onRowClick,
  onPostNow,
  onUnschedule,
  onSchedule,
  isPostingNow = false,
  isUnscheduling = false,
  hideActions = false,
  tStatus,
  t,
}: MobilePostCardProps) {
  const overallStatus = getPostOverallStatus(post, undefined, platformAccounts)
  const style = statusStyles[overallStatus] || statusStyles.draft
  const firstPlatform = platformAccounts.length > 0 ? platformAccounts[0] : null

  const canSchedule = (post.status === 'draft' || post.status === 'scheduled') && overallStatus !== 'failed'
  const canPreview = platformAccounts.length > 0
  const canPostNow = post.status === 'scheduled' || post.status === 'draft'
  const canMoveToDraft = post.status === 'scheduled'
  const canRetry = post.status === 'failed'
  const canReuse = !!onReusePost
  const canDelete = canEditOrDeletePost(post)
  const hasAnyAction = canSchedule || canPreview || canPostNow || canMoveToDraft || canRetry || canReuse || canDelete

  const mediaCount = post.content.mediaUrls?.length || 0

  return (
    <div
      className={cn(
        'bg-[#0F0F0F] border border-[#1a1a1a] rounded-lg p-4 transition-colors',
        onRowClick && 'cursor-pointer active:bg-[#141414]'
      )}
      onClick={onRowClick ? () => onRowClick(post) : undefined}
    >
      {/* Row 1: Status + Date */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className={cn('w-2 h-2 rounded-full flex-shrink-0', style.dot)} />
          <span className={cn('text-xs font-semibold font-jetbrains', style.text)}>
            {tStatus(style.label)}
          </span>
        </div>
        <span className="text-xs text-[#777777]">
          {getDateDisplay(post)}
        </span>
      </div>

      {/* Row 2: Content preview */}
      <div className="text-sm text-white font-medium line-clamp-2 mb-3">
        {post.content.text || (
          <span className="text-[#555555] italic font-normal">No content</span>
        )}
      </div>

      {/* Row 3: Media + Platforms + Actions */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {/* Media count */}
          {mediaCount > 0 && (
            <div className="flex items-center gap-1 text-[#777777]">
              <ImageIcon className="w-3.5 h-3.5" />
              <span className="text-xs">{mediaCount}</span>
            </div>
          )}

          {/* Platform icons */}
          <div className="flex items-center gap-1.5">
            {platformAccounts.map((pa, idx) => {
              const logoPath = getPlatformLogo(pa.platform)
              if (!logoPath) return null
              return (
                <div key={`${pa.platform}-${pa.account?.id || idx}`} className="relative">
                  <Image
                    src={logoPath}
                    alt={getPlatformDisplayName(pa.platform)}
                    width={16}
                    height={16}
                    className={`object-contain ${pa.platform === 'x' || pa.platform === 'tiktok' || pa.platform === 'threads' ? 'dark:invert' : ''}`}
                  />
                  {getPlatformStatus(post, pa.platform) === 'success' && (
                    <div className="absolute -bottom-0.5 -right-0.5 w-2 h-2 bg-green-500 rounded-full border border-[#0F0F0F]" />
                  )}
                  {getPlatformStatus(post, pa.platform) === 'failed' && (
                    <div className="absolute -bottom-0.5 -right-0.5 w-2 h-2 bg-red-500 rounded-full border border-[#0F0F0F]" />
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Action menu */}
        {!hideActions && hasAnyAction && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-11 w-11 p-0 hover:bg-[#1a1a1a] rounded-md -mr-2"
                onClick={(e) => e.stopPropagation()}
              >
                <MoreVertical className="h-4 w-4 text-[#777777]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {canSchedule && (
                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onSchedule?.(post) }}>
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
                      platformAccounts,
                    }
                    onPreviewClick(previewRow, e as unknown as React.MouseEvent)
                  }}
                >
                  <Eye className="h-4 w-4 mr-2" />
                  {t('previewPost')}
                </DropdownMenuItem>
              )}
              {canPostNow && onPostNow && (
                <DropdownMenuItem
                  onClick={(e) => onPostNow(e as unknown as React.MouseEvent, post)}
                  disabled={isPostingNow}
                >
                  <Send className="h-4 w-4 mr-2" />
                  {isPostingNow ? t('postingNow') : t('postNow')}
                </DropdownMenuItem>
              )}
              {canMoveToDraft && onUnschedule && (
                <DropdownMenuItem
                  onClick={(e) => onUnschedule(e as unknown as React.MouseEvent, post)}
                  disabled={isUnscheduling}
                >
                  <FileText className="h-4 w-4 mr-2" />
                  {isUnscheduling ? t('movingToDraft') : t('moveToDraft')}
                </DropdownMenuItem>
              )}
              {canRetry && (
                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onEditPost(post) }}>
                  <RotateCw className="h-4 w-4 mr-2" />
                  {t('retryEditPost')}
                </DropdownMenuItem>
              )}
              {canReuse && (
                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onReusePost!(post) }}>
                  <Copy className="h-4 w-4 mr-2" />
                  {t('reusePost')}
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem
                  onClick={(e) => { e.stopPropagation(); onDeletePost(post) }}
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
    </div>
  )
}
