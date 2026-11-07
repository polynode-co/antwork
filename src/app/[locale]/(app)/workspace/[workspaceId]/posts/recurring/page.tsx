'use client'

import { useParams } from 'next/navigation'
import { RecurringList } from '@/components/posts/recurrence/recurring-list'

/** The workspace's repeating and evergreen posts. The page itself is `RecurringList`. */
export default function PostsRecurringPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  return <RecurringList key={workspaceId} workspaceId={workspaceId} />
}
