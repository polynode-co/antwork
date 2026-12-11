'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { withPostOrigin } from '@/lib/posts/post-origin'

/**
 * Open a published post's details from an analytics row.
 *
 * Every row here is a PUBLISHED post, and compose refuses to open one ("only
 * draft and scheduled posts can be edited"). The details page is what a
 * reader wants from an analytics row anyway: metrics, comments, timeline, the
 * link out to the platform.
 *
 * `platform` rides along as `?platform=`: posts from before the single-account
 * migration carry metrics for platforms they are no longer bound to, and a
 * LinkedIn row must open as LinkedIn, not as the post's current X account.
 */
export function usePostPreview(workspaceId: string) {
  const router = useRouter()
  const open = React.useCallback(
    (postId: string, platform: string) => {
      if (!workspaceId) return
      const query = platform ? `?platform=${encodeURIComponent(platform)}` : ''
      // `?from=analytics[:account]`: the post's breadcrumb returns to this
      // page, on the account it was showing.
      const accountId = new URLSearchParams(window.location.search).get('account')
      router.push(withPostOrigin(`/workspace/${workspaceId}/posts/${postId}${query}`, { page: 'analytics', accountId }))
    },
    [router, workspaceId],
  )
  return { open }
}
