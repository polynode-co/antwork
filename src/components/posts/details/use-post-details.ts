'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { reportClientFailure } from '@/lib/client-failure'
import { revivePost, versionsOf } from './post-view'
import { answersPostGone } from './post-gone'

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
 *
 * A post deleted elsewhere (MCP, the REST API, another tab) stays in a list
 * this tab loaded before (#3680). The page learns it from its own reads: a
 * panel whose read answers `post_not_found` calls `gone()` (`usePostGone`),
 * and a tab that becomes visible again re-reads the post it shows. Either
 * way the page shows the missing screen and the list is refreshed.
 */
export function usePostDetails(workspaceId: string, postId: string) {
  const { user } = useAuth()
  const { scheduledPosts, refreshPosts, currentWorkspace, loading, postsLoading } = useWorkspace()
  const { allAccounts } = useSocialAccounts()
  const [fetched, setFetched] = useState<{ post: ScheduledPost; accounts: SocialAccount[] } | 'missing' | null>(null)
  const [nonce, setNonce] = useState(0)
  const [deletedId, setDeletedId] = useState<string | null>(null)
  const [goneId, setGoneId] = useState<string | null>(null)

  const listed = useMemo(
    () => scheduledPosts.find((p) => p.id === postId && p.workspaceId === workspaceId) ?? null,
    [scheduledPosts, postId, workspaceId],
  )
  const listReady = !loading && !postsLoading && currentWorkspace?.id === workspaceId
  const isDeleted = deletedId === postId
  const isGone = goneId === postId

  // `gone` reads these through a ref so its identity never changes: panels list
  // it in their effects without reading again. Set inside `gone` too, so two
  // panels answering 404 in the same tick refresh the list once.
  const latest = useRef({ postId, deletedId, goneId, refreshPosts })
  useEffect(() => {
    latest.current = { postId, deletedId, goneId, refreshPosts }
  }, [postId, deletedId, goneId, refreshPosts])

  /** The server says the post no longer exists: show it, and drop it from the list. */
  const gone = useCallback(() => {
    const l = latest.current
    if (l.deletedId === l.postId || l.goneId === l.postId) return
    l.goneId = l.postId
    setGoneId(l.postId)
    void l.refreshPosts()
  }, [])

  // A tab left open while the post was deleted elsewhere: re-read it on return.
  const shown = Boolean(listed || (fetched && fetched !== 'missing'))
  useEffect(() => {
    if (!shown || isDeleted || isGone || !user || typeof document === 'undefined') return
    const onVisible = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const token = await user.getIdToken()
        const res = await fetch(`/api/posts/${postId}?workspaceId=${encodeURIComponent(workspaceId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (await answersPostGone(res)) gone()
      } catch (error) {
        // error-reporting: log-only — the page keeps what it shows; its own reads still notice.
        console.warn('[post details] visibility re-read failed:', error)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [shown, isDeleted, isGone, user, postId, workspaceId, gone])

  useEffect(() => {
    if (listed || isDeleted || isGone || !listReady || !user) return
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
  }, [listed, isDeleted, isGone, listReady, user, postId, workspaceId, nonce])

  const reload = useCallback(async () => {
    await refreshPosts()
    setNonce((n) => n + 1)
  }, [refreshPosts])

  /** The post was just deleted: refresh the list without reading it again. */
  const deleted = useCallback(async () => {
    // A panel's read answering 404 meanwhile is this delete, not one elsewhere.
    latest.current.deletedId = postId
    setDeletedId(postId)
    await refreshPosts()
  }, [postId, refreshPosts])

  const state: PostDetailsState = useMemo(() => {
    // Deleted elsewhere: the listed copy is stale until the refresh drops it.
    if (isGone) return { kind: 'missing' }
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
  }, [isGone, listed, isDeleted, fetched, postId, allAccounts, scheduledPosts])

  return { state, reload, deleted, gone }
}
