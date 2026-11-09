'use client'

import { useParams } from 'next/navigation'
import { RoutinesPage } from '@/components/routines/routines-page'

/** This workspace's routines: plans the user's own AI runs on its schedule. The page itself is `RoutinesPage`. */
export default function WorkspaceRoutinesPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  return <RoutinesPage key={workspaceId} workspaceId={workspaceId} />
}
