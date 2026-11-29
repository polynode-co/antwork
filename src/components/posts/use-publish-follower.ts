'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { schedulePostsAt } from '@/components/posts/shared/upload-limit-offer'
import { watchPublishOutcomes, type PublishTarget } from '@/components/posts/publish-outcome-toasts'
import { accountLabel } from '@/lib/platforms/display-handle'
import { tiktokProfileUrl } from '@/lib/platforms/tiktok/post-url'
import type { ScheduledPost, SocialAccount } from '@/types/database'

/** What the outcome toast says for a stored post, from its account when the page has it. */
export function publishTargetOf(
  post: Pick<ScheduledPost, 'id' | 'platform'>,
  account?: Pick<SocialAccount, 'platform' | 'accountHandle' | 'accountId' | 'accountName'> | null,
): PublishTarget {
  const platform = post.platform || account?.platform || ''
  return {
    postId: post.id,
    platform,
    account: account ? (accountLabel(account) ?? '') : '',
    profileUrl: platform === 'tiktok' ? tiktokProfileUrl(account?.accountHandle) : null,
  }
}

/**
 * Follow a Post now until the worker reports, then read the workspace's posts
 * again (#3613).
 *
 * The send's own answer comes while the post is still `scheduled`, so the
 * list read after it is stale the moment the post goes out; without a second
 * read the Posts list and the post's page keep offering Publish now and
 * Reschedule, and pressing them is refused. The composer and the post details
 * page both send through here, so both say the outcome the same way.
 */
export function usePublishFollower(workspaceId: string) {
  const { user } = useAuth()
  const { refreshPosts } = useWorkspace()
  const router = useRouter()
  const locale = useLocale()
  const t = useTranslations('compose.toasts.outcome')

  // The failed-publish toast's Retry. Same endpoint the posts list uses.
  const retry = useCallback(
    async (postId: string) => {
      if (!user) return false
      const token = await user.getIdToken()
      const res = await fetch('/api/posts/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postId }),
      })
      return res.ok
    },
    [user],
  )
  // Its Schedule, for a failure the platform asks to wait out (`failureKind`
  // `wait`) when the earliest time is known: a retry would be refused.
  const schedule = useCallback(
    async (postId: string, at: Date) => {
      if (!user) return false
      const [result] = await schedulePostsAt({ postIds: [postId], at, getToken: () => user.getIdToken(), userId: user.uid })
      return !!result?.ok
    },
    [user],
  )

  return useCallback(
    (targets: PublishTarget[], extra?: { onLive?: (postIds: string[]) => void }) =>
      watchPublishOutcomes(targets, {
        t,
        workspaceId,
        navigate: (path) => router.push(path),
        retry,
        schedule,
        locale,
        onLive: extra?.onLive,
        onSettled: () => void refreshPosts(),
      }),
    [t, workspaceId, router, retry, schedule, locale, refreshPosts],
  )
}
