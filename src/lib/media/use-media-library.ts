'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { reportHandledError } from '@/lib/error-reporting'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { resolveMediaKind, type MediaKind } from './media-display'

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
  /** Posts in this workspace whose `mediaUrls` include this file. */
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
}

interface MediaApiItem {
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
          })
        })
      }

      // 2. Media referenced by posts, so usage counts are real rather than
      //    whatever the document last recorded.
      const workspacePosts = scheduledPosts.filter((p) => p.workspaceId === workspaceId)
      const usage = new Map<string, { count: number; post: (typeof scheduledPosts)[0] }>()
      workspacePosts.forEach((post) => {
        post.content?.mediaUrls?.forEach((url) => {
          const existing = usage.get(url)
          if (existing) existing.count++
          else usage.set(url, { count: 1, post })
        })
      })

      // 3. Apply those counts to the uploaded files.
      uploaded.forEach((file) => {
        const hit = usage.get(file.url)
        if (hit) {
          file.usedInPosts = hit.count
          usage.delete(file.url)
        }
      })

      // 4. Whatever is left is on a post but not in the library.
      const fromPosts: LibraryMediaFile[] = []
      for (const [url, data] of Array.from(usage.entries())) {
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
