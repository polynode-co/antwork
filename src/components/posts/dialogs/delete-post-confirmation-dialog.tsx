'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { canDeleteFromPlatform } from '@/lib/posts/platform-deletion'
import type { PlatformError, PlatformSuccess, ScheduledPost } from '@/types/database'
import { FIELD_LABEL } from '@/components/ui/text-styles'

export interface DeletePostConfirmResult {
  deleteFromPlatforms: string[]
}

interface DeletePostConfirmationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (result: DeletePostConfirmResult) => void | Promise<void>
  isDeleting?: boolean
  /**
   * The post being deleted. If provided and the post has successful platform publishes,
   * the dialog offers per-platform "Also delete from X" checkboxes.
   */
  post?: Pick<ScheduledPost, 'status' | 'platformStatus'> | null
}


const PLATFORM_LABELS: Record<string, string> = {
  linkedin: 'LinkedIn',
  x: 'X',
  facebook: 'Facebook',
  instagram: 'Instagram',
  threads: 'Threads',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
  bluesky: 'Bluesky',
  discord: 'Discord',
  mastodon: 'Mastodon',
  telegram: 'Telegram',
  google_business: 'Google Business Profile',
  slack: 'Slack',
}

function getPublishedPlatforms(status: ScheduledPost['platformStatus']): string[] {
  if (!status) return []
  const result: string[] = []
  for (const [platform, value] of Object.entries(status)) {
    const isSuccess =
      value === 'success' ||
      (typeof value === 'object' && value !== null && 'status' in value && (value as PlatformSuccess | PlatformError).status === 'success')
    if (isSuccess) result.push(platform)
  }
  return result
}

export function DeletePostConfirmationDialog({
  open,
  onOpenChange,
  onConfirm,
  isDeleting = false,
  post,
}: DeletePostConfirmationDialogProps) {
  const t = useTranslations('posts.delete')
  const tCommon = useTranslations('common')
  const isPublished = post?.status === 'published'
  const publishedPlatforms = getPublishedPlatforms(post?.platformStatus)
  const deletablePublishedPlatforms = publishedPlatforms.filter(canDeleteFromPlatform)
  const nonDeletablePublishedPlatforms = publishedPlatforms.filter(p => !canDeleteFromPlatform(p))

  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<string>>(new Set())

  // Reset selection whenever the dialog is (re)opened for a different post.
  const publishedPlatformsKey = publishedPlatforms.join(',')
  useEffect(() => {
    if (open) setSelectedPlatforms(new Set())
  }, [open, post?.status, publishedPlatformsKey])

  const togglePlatform = (platform: string) => {
    setSelectedPlatforms(prev => {
      const next = new Set(prev)
      if (next.has(platform)) next.delete(platform)
      else next.add(platform)
      return next
    })
  }

  const handleConfirm = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    await onConfirm({ deleteFromPlatforms: Array.from(selectedPlatforms) })
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2.5">
            <Trash2 className="h-[18px] w-[18px] shrink-0 text-danger" />
            {t('title')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isPublished && publishedPlatforms.length > 0
              ? t('publishedMessage', {
                  platforms: publishedPlatforms.map(p => PLATFORM_LABELS[p] || p).join(', '),
                })
              : t('message')}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {isPublished && deletablePublishedPlatforms.length > 0 && (
          <div className="flex flex-col gap-2.5 px-4 py-3 bg-band border border-rule rounded-[4px]">
            <p className={FIELD_LABEL}>
              {t('alsoDeleteFrom')}
            </p>
            {deletablePublishedPlatforms.map(platform => (
              <label
                key={platform}
                className="flex items-center gap-2.5 font-sans text-[13px] text-ink cursor-pointer"
              >
                <Checkbox
                  checked={selectedPlatforms.has(platform)}
                  onCheckedChange={() => togglePlatform(platform)}
                  disabled={isDeleting}
                  className="rounded-[2px] border-ink shadow-none data-[state=checked]:bg-flame data-[state=checked]:border-ink data-[state=checked]:text-white"
                />
                {PLATFORM_LABELS[platform] || platform}
              </label>
            ))}
          </div>
        )}

        {/* Outside the checkbox block: a post has one platform, so for a
            TikTok or Instagram post that block never renders and the note
            inside it never reached anyone. */}
        {isPublished && nonDeletablePublishedPlatforms.length > 0 && (
          <p className="font-sans text-[12px] text-ink-muted leading-[1.5]">
            {t('notDeletableNote', {
              platforms: nonDeletablePublishedPlatforms
                .map(p => PLATFORM_LABELS[p] || p)
                .join(', '),
            })}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>{tCommon('cancel')}</AlertDialogCancel>
          {/* Not the default close-on-click: the delete is async and the dialog
              has to stay up, disabled, until it resolves. */}
          <AlertDialogAction
            variant="destructive"
            onClick={handleConfirm}
            disabled={isDeleting}
          >
            {isDeleting ? t('deleting') : t('title')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
