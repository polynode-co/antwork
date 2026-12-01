'use client'

import React, { useEffect, useState } from 'react'
import Image from 'next/image'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Trash2 } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { canDeleteFromPlatform, youtubeStudioVideoUrl } from '@/lib/posts/platform-deletion'
import { useAuth } from '@/components/auth/auth-context'
import { YouTubeStudioDeleteNote } from './youtube-studio-delete-note'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import { formatList } from '@/components/posts/details/post-view'
import { answersPostGone, usePostGone } from '@/components/posts/details/post-gone'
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
  post?: Pick<ScheduledPost, 'id' | 'status' | 'platformStatus'> | null
  /**
   * The platforms of the post's other versions (its other accounts), which
   * this delete leaves alone. Named so nobody expects them gone too.
   */
  otherVersions?: string[]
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

/**
 * "Delete this post?", Pencil `PmfnY`. A published post stays live on the
 * network unless the network lets apps delete it, in which case it offers
 * "Also delete from X"; one that does not (Instagram, TikTok) says so instead.
 * YouTube is offered only where the server says the channel holds the scope
 * `videos.delete` needs (`GET /api/posts/[postId]/live-edit`, `youtube.delete`);
 * elsewhere it points to the video in YouTube Studio (#3669).
 */
export function DeletePostConfirmationDialog({
  open,
  onOpenChange,
  onConfirm,
  isDeleting = false,
  post,
  otherVersions = [],
}: DeletePostConfirmationDialogProps) {
  const t = useTranslations('posts.delete')
  const tCommon = useTranslations('common')
  const locale = useLocale()
  const isPublished = post?.status === 'published'
  const { user } = useAuth()
  const postGone = usePostGone()
  const publishedPlatforms = isPublished ? getPublishedPlatforms(post?.platformStatus) : []
  const postId = post?.id
  const youtubePublished = publishedPlatforms.includes('youtube')
  // Until the server answers, YouTube is not offered: a delete without the scope only fails.
  // The post the server allowed it for, so another post never inherits the answer.
  const [youtubeDeletableFor, setYoutubeDeletableFor] = useState<string | null>(null)
  const youtubeManage = !!postId && youtubeDeletableFor === postId
  useEffect(() => {
    if (!open || !youtubePublished || !postId || !user) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`/api/posts/${postId}/live-edit`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } })
        if (!res.ok) {
          // Deleted elsewhere: on the details page, it shows that instead (#3680).
          if (!cancelled && (await answersPostGone(res))) postGone()
          return
        }
        const data = (await res.json()) as { youtube?: { delete?: boolean } }
        if (!cancelled) setYoutubeDeletableFor(data.youtube?.delete === true ? postId : null)
      } catch (error) {
        // error-reporting: log-only — without the answer YouTube is not offered and the Studio note shows, the safe default
        console.warn('[delete dialog] YouTube delete check failed:', error)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, youtubePublished, postId, user, postGone])
  const deletable = publishedPlatforms.filter((p) => canDeleteFromPlatform(p, { youtubeManage }))
  const notDeletable = publishedPlatforms.filter((p) => !canDeleteFromPlatform(p, { youtubeManage }))
  const youtubeEntry = post?.platformStatus?.youtube
  const youtubeVideoId =
    typeof youtubeEntry === 'object' && youtubeEntry !== null && 'postId' in youtubeEntry && typeof youtubeEntry.postId === 'string'
      ? youtubeEntry.postId
      : null
  const youtubeStudioUrl = youtubeVideoId ? youtubeStudioVideoUrl(youtubeVideoId) : 'https://studio.youtube.com'
  const list = (platforms: string[]) => formatList(locale, platforms.map(getPlatformDisplayName))

  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<string>>(new Set())

  // Reset selection whenever the dialog is (re)opened for a different post.
  const publishedPlatformsKey = publishedPlatforms.join(',')
  useEffect(() => {
    if (open) setSelectedPlatforms(new Set())
  }, [open, post?.status, publishedPlatformsKey])

  const togglePlatform = (platform: string) => {
    setSelectedPlatforms((prev) => {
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
      <AlertDialogContent className="p-0 gap-0 bg-white border border-rule rounded-[8px] shadow-[0_12px_32px_-12px_rgba(20,18,15,0.25)] sm:max-w-[452px] overflow-hidden">
        <div className="flex flex-col gap-4 px-6 pt-6 pb-5">
          <AlertDialogTitle className="font-ibm-plex font-light text-[22px] leading-tight text-ink">{t('title')}</AlertDialogTitle>
          <AlertDialogDescription className="font-sans text-[14px] leading-[1.55] text-ink-soft">
            {publishedPlatforms.length > 0 ? t('publishedMessage', { platforms: list(publishedPlatforms) }) : t('message')}
          </AlertDialogDescription>

          {notDeletable.map((platform) => {
            const logo = getPlatformLogo(platform)
            return (
              <p key={platform} className="flex items-center gap-2.5 px-3.5 py-2.5 bg-band border border-rule rounded-[6px] font-sans text-[13px] text-ink-soft">
                {logo && (
                  <Image
                    src={logo}
                    alt=""
                    width={14}
                    height={14}
                    className="w-3.5 h-3.5 object-contain"
                  />
                )}
                {platform === 'youtube' ? (
                  <YouTubeStudioDeleteNote studioUrl={youtubeStudioUrl} />
                ) : (
                  t('notDeletableNote', { platforms: getPlatformDisplayName(platform) })
                )}
              </p>
            )
          })}

          {deletable.map((platform) => (
            <label key={platform} className="flex items-center gap-2.5 font-sans text-[13.5px] text-ink cursor-pointer">
              <Checkbox
                checked={selectedPlatforms.has(platform)}
                onCheckedChange={() => togglePlatform(platform)}
                disabled={isDeleting}
                className="rounded-[3px] border-rule-strong shadow-none data-[state=checked]:bg-ink data-[state=checked]:border-ink data-[state=checked]:text-white"
              />
              {t('alsoDeleteFromOne', { platform: getPlatformDisplayName(platform) })}
            </label>
          ))}

          {otherVersions.length > 0 && (
            <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">
              {t('otherVersionsStay', { platforms: list(otherVersions), count: otherVersions.length })}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-3.5 bg-band border-t border-rule">
          <button type="button" onClick={() => onOpenChange(false)} disabled={isDeleting} className={flatButtonClass()}>
            {tCommon('cancel')}
          </button>
          {/* Not a close-on-click action: the delete is async and the dialog
              has to stay up, disabled, until it resolves. */}
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isDeleting}
            className={flatButtonClass('neutral', 'sm', 'bg-danger border-danger text-white hover:bg-danger/90 hover:border-danger')}
          >
            <Trash2 className="w-3.5 h-3.5" />
            {isDeleting ? t('deleting') : t('confirm')}
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
