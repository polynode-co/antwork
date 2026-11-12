'use client'

import { useParams } from 'next/navigation'
import { IdeaDetail } from '@/components/posts/ideas/idea-detail'

/**
 * One idea (Posts → Ideas → an idea), or `new` to write one. Replaces the
 * idea dialog and the account picker that opened under a list row.
 */
export default function IdeaPage() {
  const { workspaceId, ideaId } = useParams<{ workspaceId: string; ideaId: string }>()
  return <IdeaDetail key={`${workspaceId}:${ideaId}`} workspaceId={workspaceId} ideaId={ideaId} />
}
