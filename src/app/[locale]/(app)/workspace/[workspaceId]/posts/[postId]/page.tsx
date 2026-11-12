'use client'

import { Suspense } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { PostDetailsPage } from '@/components/posts/details/post-details-page'

/** One post: `PostDetailsPage`. `?platform=` opens it as an archived platform's row (analytics). */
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
    />
  )
}
