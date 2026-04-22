'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Trash2 } from 'lucide-react'
import type { PlatformError, PlatformSuccess, ScheduledPost } from '@/types/database'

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

// TikTok is currently not deletable via API — offering the option would be misleading.
const DELETABLE_PLATFORMS = ['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'pinterest'] as const

const PLATFORM_LABELS: Record<string, string> = {
  linkedin: 'LinkedIn',
  x: 'X',
  facebook: 'Facebook',
  instagram: 'Instagram',
  threads: 'Threads',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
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
  const isPublished = post?.status === 'published'
  const publishedPlatforms = getPublishedPlatforms(post?.platformStatus)
  const deletablePublishedPlatforms = publishedPlatforms.filter(p => (DELETABLE_PLATFORMS as readonly string[]).includes(p))
  const nonDeletablePublishedPlatforms = publishedPlatforms.filter(p => !(DELETABLE_PLATFORMS as readonly string[]).includes(p))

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
      <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-lg font-semibold text-palette-navy dark:text-palette-cream">
            <Trash2 className="h-5 w-5 text-red-600 dark:text-red-500" />
            Delete Post
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-gray-600 dark:text-palette-cream/70 pt-2">
            {isPublished && publishedPlatforms.length > 0 ? (
              <>
                This removes the post from Antwork. It will remain live on{' '}
                {publishedPlatforms.map(p => PLATFORM_LABELS[p] || p).join(', ')} unless you also
                delete it there.
              </>
            ) : (
              <>Are you sure you want to delete this post? This action cannot be undone.</>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {isPublished && deletablePublishedPlatforms.length > 0 && (
          <div className="mt-1 space-y-2 rounded-md border border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark/40 p-3">
            <p className="text-xs font-medium text-palette-navy dark:text-palette-cream">
              Also delete from:
            </p>
            {deletablePublishedPlatforms.map(platform => (
              <label
                key={platform}
                className="flex items-center gap-2 text-sm text-palette-dark dark:text-palette-cream cursor-pointer"
              >
                <Checkbox
                  checked={selectedPlatforms.has(platform)}
                  onCheckedChange={() => togglePlatform(platform)}
                  disabled={isDeleting}
                />
                {PLATFORM_LABELS[platform] || platform}
              </label>
            ))}
            {nonDeletablePublishedPlatforms.length > 0 && (
              <p className="pt-1 text-xs text-gray-500 dark:text-palette-cream/60">
                {nonDeletablePublishedPlatforms.map(p => PLATFORM_LABELS[p] || p).join(', ')} must
                be removed from the platform&apos;s own app.
              </p>
            )}
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={isDeleting}
            className="border-gray-300 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 text-palette-dark dark:text-palette-cream"
          >
            Cancel
          </AlertDialogCancel>
          <Button
            onClick={handleConfirm}
            disabled={isDeleting}
            className="bg-red-600 text-white focus:ring-red-600"
          >
            {isDeleting ? 'Deleting...' : 'Delete Post'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
