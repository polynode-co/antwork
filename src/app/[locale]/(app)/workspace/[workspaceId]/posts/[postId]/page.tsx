'use client'

import { Suspense } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { PostDetailsPage } from '@/components/posts/details/post-details-page'
import { POST_ORIGIN_PARAM, parsePostOrigin } from '@/lib/posts/post-origin'

/**
 * One post: `PostDetailsPage`. `?platform=` opens it as an archived platform's
 * row (analytics); `?from=` names the page it was opened from (`post-origin.ts`).
 */
export default function PostPage() {
  return (
    <Suspense>
      <PostPageBody />
    </Suspense>
  )
}

function PostPageBody() {
  const { workspaceId, postId } = useParams<{ workspaceId: string; postId: string }>()
  const search = useSearchParams()
  return (
    <PostDetailsPage
      key={`${workspaceId}:${postId}`}
      workspaceId={workspaceId}
      postId={postId}
      platformOverride={search.get('platform')}
      origin={parsePostOrigin(search.get(POST_ORIGIN_PARAM))}
    />
  )
}
