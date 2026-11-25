'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { reportClientFailure } from '@/lib/client-failure'
import { revivePost, versionsOf } from './post-view'

export type PostDetailsState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'ready'; post: ScheduledPost; accounts: SocialAccount[]; versions: ScheduledPost[] }

/**
 * The post the details page shows, and its versions on other accounts.
 *
 * Read from the workspace's posts, which every app page already holds, so
 * opening a post from the list costs nothing. A post the list does not have (a
 * deep link before the list loads, an analytics row for an old post) is read
 * once from `GET /api/posts/[postId]`, the route the analytics tables used.
 *
 * A post deleted from this page is never read again: once the refreshed list
 * drops it, the single-post read would answer 404 and flash the missing
 * screen while the page leaves for the list (#3407). `deleted()` marks it.
 */
export function usePostDetails(workspaceId: string, postId: string) {
  const { user } = useAuth()
  const { scheduledPosts, refreshPosts, currentWorkspace, loading, postsLoading } = useWorkspace()
  const { allAccounts } = useSocialAccounts()
  const [fetched, setFetched] = useState<{ post: ScheduledPost; accounts: SocialAccount[] } | 'missing' | null>(null)
  const [nonce, setNonce] = useState(0)
  const [deletedId, setDeletedId] = useState<string | null>(null)

  const listed = useMemo(
    () => scheduledPosts.find((p) => p.id === postId && p.workspaceId === workspaceId) ?? null,
    [scheduledPosts, postId, workspaceId],
  )
  const listReady = !loading && !postsLoading && currentWorkspace?.id === workspaceId
  const isDeleted = deletedId === postId

  useEffect(() => {
    if (listed || isDeleted || !listReady || !user) return
    let cancelled = false
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(`/api/posts/${postId}?workspaceId=${encodeURIComponent(workspaceId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) {
          // error-reporting: log-only — a 404 or 403 means the post was
          // deleted or is not this workspace's; the route reports real failures.
          if (!cancelled) setFetched('missing')
          return
        }
        const json = (await res.json()) as { post: ScheduledPost; socialAccounts?: SocialAccount[] }
        if (!cancelled) setFetched({ post: revivePost(json.post), accounts: json.socialAccounts ?? [] })
      } catch (error) {
        reportClientFailure(error, 'post_details.load')
        if (!cancelled) setFetched('missing')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [listed, isDeleted, listReady, user, postId, workspaceId, nonce])

  const reload = useCallback(async () => {
    await refreshPosts()
    setNonce((n) => n + 1)
  }, [refreshPosts])

  /** The post was just deleted: refresh the list without reading it again. */
  const deleted = useCallback(async () => {
    setDeletedId(postId)
    await refreshPosts()
  }, [postId, refreshPosts])

  const state: PostDetailsState = useMemo(() => {
    if (listed) {
      return { kind: 'ready', post: listed, accounts: allAccounts, versions: versionsOf(listed, scheduledPosts) }
    }
    // Deleted and gone from the list while leaving for it: a loader, never
    // the missing screen.
    if (isDeleted) return { kind: 'loading' }
    if (fetched === 'missing') return { kind: 'missing' }
    if (fetched && fetched.post.id === postId) {
      const accounts = allAccounts.length > 0 ? allAccounts : fetched.accounts
      return { kind: 'ready', post: fetched.post, accounts, versions: versionsOf(fetched.post, scheduledPosts) }
    }
    return { kind: 'loading' }
  }, [listed, isDeleted, fetched, postId, allAccounts, scheduledPosts])

  return { state, reload, deleted }
}
