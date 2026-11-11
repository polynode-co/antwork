'use client'

import React, { useMemo, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useTranslations } from 'next-intl'
import { PostsTable, type PostRow } from '@/components/posts/tables/posts-table'
import { buildSections } from '@/components/posts/shared/post-sections'
import { getPostPlatformAccounts, getPostOverallStatus } from '@/components/posts/shared/table-utils'

interface DraftSelectionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * The posts to choose from. Compose passes drafts; the media library passes
   * drafts *and* scheduled posts, because a post you have already scheduled is
   * the common thing to attach a freshly-made image to.
   */
  drafts: ScheduledPost[]
  isLoading: boolean
  onSelectDraft: (draft: ScheduledPost) => void
  socialAccounts?: SocialAccount[]
  /** Override the compose-specific copy when the picker is used elsewhere. */
  title?: string
  description?: string
  emptyLabel?: string
}

export function DraftSelectionDialog({
  open,
  onOpenChange,
  drafts,
  isLoading,
  onSelectDraft,
  socialAccounts = [],
  title,
  description,
  emptyLabel,
}: DraftSelectionDialogProps) {
  const t = useTranslations('compose.draftSelection')
  // One clock for the render, matching the posts page — see PostsTable.
  const [now] = useState(() => new Date())

  const sections = useMemo(() => {
    const built: PostRow[] = drafts.map((draft) => {
      const platformAccounts = getPostPlatformAccounts(draft, socialAccounts)
      return {
        post: draft,
        platform: platformAccounts[0]?.platform ?? draft.platform ?? '',
        account: platformAccounts[0]?.account ?? null,
        platformStatus: getPostOverallStatus(draft),
        platformAccounts,
      }
    })
    return buildSections(built, now)
  }, [drafts, socialAccounts, now])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!max-w-[95vw] w-[95vw] max-h-[90vh] overflow-hidden flex flex-col p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle>{title ?? t('title')}</DialogTitle>
          <DialogDescription>{description ?? t('description')}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-auto px-6 pb-6">
          {!isLoading && drafts.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-ink-muted">
              {emptyLabel ?? t('noDraftsAvailable')}
            </div>
          ) : (
            // No actions: every row here is a picker, and a kebab full of
            // schedule/delete would compete with the one thing you came to do.
            <PostsTable sections={sections} now={now} loading={isLoading} hideActions onRowClick={onSelectDraft} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
