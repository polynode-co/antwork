'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { READY_COUNT_EVENT, youtubeApi } from '@/components/youtube/youtube-api'
import { reportClientFailure } from '@/lib/client-failure'

/** How many videos wait for a review, for the menu. Asked once per workspace, then kept by the YouTube page. */
export function useYouTubeReadyCount(workspaceId: string | undefined, enabled: boolean): number | undefined {
  const { user } = useAuth()
  const [known, setKnown] = useState<{ workspaceId: string; count: number } | null>(null)

  useEffect(() => {
    if (!enabled || !user || !workspaceId) return
    let live = true
    youtubeApi<{ total: number }>(user, workspaceId, '?part=count')
      .then((answer) => {
        if (live && answer.ok) setKnown({ workspaceId, count: answer.total })
      })
      .catch((error: unknown) => reportClientFailure(error, 'sidebar.youtube_count'))
    const onCount = (event: Event) => setKnown((event as CustomEvent<{ workspaceId: string; count: number }>).detail)
    window.addEventListener(READY_COUNT_EVENT, onCount)
    return () => {
      live = false
      window.removeEventListener(READY_COUNT_EVENT, onCount)
    }
  }, [enabled, user, workspaceId])

  return known?.workspaceId === workspaceId ? known?.count : undefined
}
