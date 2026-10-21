'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { PostPreviewModal } from '@/components/posts/dialogs/post-preview-modal'
import type { ScheduledPost, SocialAccount } from '@/types/database'

/**
 * Open a published post's details from an analytics row.
 *
 * Every row here is a PUBLISHED post, and compose refuses to open one ("only
 * draft and scheduled posts can be edited"). The details modal is what a
 * reader wants from an analytics row anyway: metrics, timeline, the link out
 * to the platform.
 */
export function usePostPreview(workspaceId: string) {
  const t = useTranslations('analytics.v2.posts')
  const { user } = useAuth()
  const [selected, setSelected] = React.useState<{
    post: ScheduledPost
    socialAccounts: SocialAccount[]
    platform: string
  } | null>(null)
  const [pendingId, setPendingId] = React.useState<string | null>(null)

  const open = React.useCallback(
    async (postId: string, platform: string) => {
      if (!user || !workspaceId) return
      setPendingId(postId)
      try {
        const token = await user.getIdToken()
        const res = await fetch(`/api/posts/${postId}?workspaceId=${encodeURIComponent(workspaceId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) throw new Error(`post ${res.status}`)
        const json = (await res.json()) as { post: ScheduledPost; socialAccounts?: SocialAccount[] }
        setSelected({ post: json.post, socialAccounts: json.socialAccounts ?? [], platform })
      } catch {
        // error-reporting: log-only — the route reports its own failures with
        // frames, and a 404 here just means the post was deleted since the
        // window was fetched.
        toast.error(t('loadFailed'))
      } finally {
        setPendingId(null)
      }
    },
    [user, workspaceId, t],
  )

  const modal = selected ? (
    <PostPreviewModal
      post={selected.post}
      socialAccounts={selected.socialAccounts}
      platform={selected.platform}
      open
      onOpenChange={(next) => !next && setSelected(null)}
    />
  ) : null

  return { open, pendingId, modal }
}
