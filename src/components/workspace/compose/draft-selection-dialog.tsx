'use client'

import React, { useMemo, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { useTranslations } from 'next-intl'
import { PostsTableView } from '@/components/posts/tables/posts-table-view'
import { PostPlatformRow, getPostPlatformAccounts, getPostOverallStatus } from '@/components/posts/shared/table-utils'

interface DraftSelectionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  drafts: ScheduledPost[]
  isLoading: boolean
  onSelectDraft: (draft: ScheduledPost) => void
  campaigns?: Campaign[]
  socialAccounts?: SocialAccount[]
}

export function DraftSelectionDialog({
  open,
  onOpenChange,
  drafts,
  isLoading,
  onSelectDraft,
  campaigns = [],
  socialAccounts = [],
}: DraftSelectionDialogProps) {
  const t = useTranslations('compose.draftSelection')
  const [sortBy, setSortBy] = useState<'date' | 'status' | 'platform' | 'created'>('date')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  // Transform drafts into PostsTableView format - same as posts page
  const draftRows = useMemo(() => {
    return drafts.map(draft => {
      const platformAccounts = getPostPlatformAccounts(draft, socialAccounts)
      const overallStatus = getPostOverallStatus(draft, socialAccounts, platformAccounts)
      
      return {
        post: draft,
        platform: 'multiple' as const,
        account: null,
        platformStatus: overallStatus,
        platformAccounts
      } as PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> }
    })
  }, [drafts, socialAccounts])

  // Sort rows
  const sortedRows = useMemo(() => {
    const sorted = [...draftRows].sort((a, b) => {
      let comparison = 0
      
      switch (sortBy) {
        case 'date':
          comparison = new Date(a.post.updatedAt).getTime() - new Date(b.post.updatedAt).getTime()
          break
        case 'created':
          comparison = new Date(a.post.createdAt).getTime() - new Date(b.post.createdAt).getTime()
          break
        case 'status':
          const statusOrder = { 'draft': 0, 'scheduled': 1, 'success': 2, 'failed': 3 }
          comparison = (statusOrder[a.platformStatus as keyof typeof statusOrder] || 0) - 
                      (statusOrder[b.platformStatus as keyof typeof statusOrder] || 0)
          break
        case 'platform':
          const aPlatforms = a.platformAccounts.map(pa => pa.platform).join(',')
          const bPlatforms = b.platformAccounts.map(pa => pa.platform).join(',')
          comparison = aPlatforms.localeCompare(bPlatforms)
          break
      }
      
      return sortOrder === 'asc' ? comparison : -comparison
    })
    
    return sorted
  }, [draftRows, sortBy, sortOrder])

  const handleSortChange = (column: 'date' | 'status' | 'platform' | 'created') => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortBy(column)
      setSortOrder('desc')
    }
  }

  const handleRowClick = (post: ScheduledPost) => {
    onSelectDraft(post)
  }

  const handlePreviewClick = () => {
    // No-op for draft selection
  }

  const handleEditPost = (post: ScheduledPost) => {
    onSelectDraft(post)
  }

  const handleDeletePost = () => {
    // No-op for draft selection
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!max-w-[95vw] w-[95vw] max-h-[90vh] overflow-hidden flex flex-col p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t('description')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-hidden flex flex-col">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="text-gray-500 dark:text-palette-cream/70">Loading drafts...</div>
            </div>
          ) : drafts.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-gray-500 dark:text-palette-cream/70">
              {t('noDraftsAvailable')}
            </div>
          ) : (
            <div className="flex-1 overflow-auto">
              <PostsTableView
                rows={sortedRows}
                campaigns={campaigns}
                loading={isLoading}
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSortChange={handleSortChange}
                onPreviewClick={handlePreviewClick}
                onEditPost={handleEditPost}
                onDeletePost={handleDeletePost}
                hideCardWrapper={true}
                hideActions={true}
                onRowClick={handleRowClick}
                statusTab="draft"
                stats={{ drafts: drafts.length, scheduled: 0, published: 0, failed: 0 }}
              />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}










































