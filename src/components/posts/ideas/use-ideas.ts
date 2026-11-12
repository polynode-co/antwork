'use client'

import React from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { reportHandledError } from '@/lib/error-reporting'
import type { PublicIdea } from '@/lib/ideas/ideas'

/** A first-party call with the user's ID token (`/api/workspace/[id]/ideas…`). */
export async function ideasFetch(user: { getIdToken: () => Promise<string> }, url: string, init: RequestInit = {}) {
  const token = await user.getIdToken()
  return fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  })
}

/**
 * The workspace's ideas, open and already turned into posts: the Ideas tab,
 * its count, and its Drafted group.
 */
export function useIdeas(workspaceId: string) {
  const { user } = useAuth()
  const [ideas, setIdeas] = React.useState<PublicIdea[]>([])
  const [loaded, setLoaded] = React.useState(false)
  const reload = React.useCallback(async () => {
    if (!user) return
    try {
      const res = await ideasFetch(user, `/api/workspace/${workspaceId}/ideas?includeConverted=1`)
      if (res.ok) setIdeas(((await res.json()) as { ideas: PublicIdea[] }).ideas ?? [])
    } catch (error) {
      // Reported: the tab shows what it had until the next load.
      reportHandledError(error, 'posts_ideas.load')
    } finally {
      setLoaded(true)
    }
  }, [user, workspaceId])
  React.useEffect(() => {
    setIdeas([])
    setLoaded(false)
    void reload()
  }, [reload])
  const open = React.useMemo(() => ideas.filter((i) => !i.convertedAt), [ideas])
  return { ideas, open, loaded, reload }
}

/** Copy a prompt to the clipboard; false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // error-reporting: log-only — a browser that refuses the clipboard; the text stays on screen to select.
    return false
  }
}
