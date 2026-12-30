'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { reportHandledError } from '@/lib/error-reporting'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { resolveMediaKind, type MediaKind } from './media-display'
import { countMediaUsage, mediaUsageKey } from './usage-key'

/**
 * A workspace's media, as both the library page and the compose picker need it.
 *
 * The two surfaces had this same fetch inline, character for character, and it
 * is not a simple fetch: the library collection alone under-reports usage,
 * because a file can be attached to a post without ever having been uploaded
 * here. Getting that wrong in one copy and not the other is exactly the drift
 * `media-display.ts` was extracted to stop.
 */
export interface LibraryMediaFile {
  id: string
  url: string
  name: string
  type: MediaKind
  size: number
  uploadedAt: Date
  uploadedBy: string
  /**
   * Posts in this workspace whose `mediaUrls` include this file, matched on
   * its storage path (`mediaUsageKey`).
   */
  usedInPosts: number
  /** Where it came from. Only an `uploaded` file has a document to delete. */
  source: 'uploaded' | 'post'
  tags?: string[]
  /**
   * Video length in seconds, recorded at upload. Undefined for images, for
   * anything uploaded before duration capture existed, and for a `post`-sourced
   * file, which has no library doc to carry it. Undefined means unknown, and
   * the platform duration check treats unknown as "do not block".
   */
  durationSeconds?: number
  /** Library videos only (`video-details.ts`). */
  title?: string | null
  description?: string | null
  suggestedAt?: string | null
}

interface MediaApiItem {
  title?: string | null
  description?: string | null
  suggestedAt?: string | null
  id: string
  url: string
  name: string
  type: MediaKind
  size?: number
  uploadedAt: string
  uploadedBy: string
  usedInPosts?: number
  tags?: string[]
  durationSeconds?: number
}

export function useMediaLibrary(
  workspaceId: string,
  {
    enabled = true,
    scope,
    onError,
  }: {
    /** False while a modal is closed, so opening it is the only thing that reads. */
    enabled?: boolean
    /** Error-reporting scope of the calling surface. */
    scope: string
    onError?: () => void
  }
) {
  const { user } = useAuth()
  const { scheduledPosts } = useWorkspace()

  const [files, setFiles] = useState<LibraryMediaFile[]>([])
  const [loading, setLoading] = useState(true)
  // `load` reruns when the workspace's posts arrive, so two loads overlap on
  // every page open: one counted against no posts, one against all of them.
  // Only the latest may write, or the first, finishing last, shows every file
  // as unused (2026-10-29: a scheduled post's photo was then deletable).
  const latestLoad = useRef(0)

  const load = useCallback(async () => {
    if (!workspaceId || !user) return
    const thisLoad = ++latestLoad.current
    try {
      setLoading(true)

      // 1. Uploaded media, from Firestore.
      const token = await user.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/media`, {
        headers: { Authorization: `Bearer ${token}` },
      })

      const uploaded: LibraryMediaFile[] = []
      if (response.ok) {
        const { media } = (await response.json()) as { media?: MediaApiItem[] }
        media?.forEach((m) => {
          uploaded.push({
            id: m.id,
            url: m.url,
            name: m.name,
            type: m.type,
            size: m.size || 0,
            uploadedAt: new Date(m.uploadedAt),
            uploadedBy: m.uploadedBy,
            usedInPosts: m.usedInPosts || 0,
            source: 'uploaded',
            tags: m.tags || [],
            durationSeconds: m.durationSeconds,
            title: m.title,
            description: m.description,
            suggestedAt: m.suggestedAt,
          })
        })
      }

      // 2. Media referenced by the posts this tab has read. The route already
      //    counted the library files against every post; this list adds the
      //    files that are on a post but were never uploaded here. Matched on
      //    the storage path (`mediaUsageKey`), as the server matches: a post
      //    keeps the same file under a different query string.
      const workspacePosts = scheduledPosts.filter((p) => p.workspaceId === workspaceId)
      const counts = countMediaUsage(workspacePosts)
      const firstSeen = new Map<string, { url: string; post: (typeof scheduledPosts)[0] }>()
      workspacePosts.forEach((post) => {
        post.content?.mediaUrls?.forEach((url) => {
          const key = mediaUsageKey(url)
          if (key && !firstSeen.has(key)) firstSeen.set(key, { url, post })
        })
      })

      // 3. A library file counts as used when either count says so: the
      //    route's is current, this tab's may know a post the route has not
      //    seen yet (saved from this tab a moment ago).
      uploaded.forEach((file) => {
        const key = mediaUsageKey(file.url)
        file.usedInPosts = Math.max(file.usedInPosts, counts.get(key) ?? 0)
        firstSeen.delete(key)
      })

      // 4. Whatever is left is on a post but not in the library.
      const fromPosts: LibraryMediaFile[] = []
      for (const [key, { url, post }] of Array.from(firstSeen.entries())) {
        const data = { count: counts.get(key) ?? 1, post }
        try {
          const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
          const decodedPath = pathMatch ? decodeURIComponent(pathMatch[1]) : ''
          const fileName = (decodedPath.split('/').pop() || 'unknown').split('?')[0]

          fromPosts.push({
            id: url,
            url,
            name: fileName,
            type: resolveMediaKind({ name: fileName, url }),
            size: 0,
            uploadedAt: data.post.createdAt || new Date(),
            uploadedBy: data.post.ownerId || data.post.createdBy || 'unknown',
            usedInPosts: data.count,
            source: 'post',
          })
        } catch (error) {
          reportHandledError(error, `${scope}.read_post_media`)
        }
      }

      if (thisLoad !== latestLoad.current) return
      setFiles([...uploaded, ...fromPosts])
    } catch (error) {
      reportHandledError(error, `${scope}.load_files`)
      onError?.()
    } finally {
      if (thisLoad === latestLoad.current) setLoading(false)
    }
    // `onError` is a toast call the caller redefines every render; depending on
    // it would refetch the library on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, user, scheduledPosts, scope])

  useEffect(() => {
    if (enabled) void load()
  }, [enabled, load])

  return { files, loading, reload: load, setFiles }
}
