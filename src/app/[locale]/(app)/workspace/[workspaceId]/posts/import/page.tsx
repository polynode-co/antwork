'use client'

import { useParams } from 'next/navigation'
import { QueueImport } from '@/components/posts/import/queue-import'

/** Import a queue from another scheduler's CSV. The page itself is `QueueImport`. */
export default function PostsImportPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  return <QueueImport key={workspaceId} workspaceId={workspaceId} />
}
