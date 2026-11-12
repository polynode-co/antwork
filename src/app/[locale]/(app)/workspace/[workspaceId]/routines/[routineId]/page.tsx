'use client'

import { useParams } from 'next/navigation'
import { RoutineDetailPage } from '@/components/routines/routine-detail-page'

/** One routine: its runs and its plan. The page itself is `RoutineDetailPage`. */
export default function RoutinePage() {
  const { workspaceId, routineId } = useParams<{ workspaceId: string; routineId: string }>()
  return <RoutineDetailPage key={`${workspaceId}:${routineId}`} workspaceId={workspaceId} routineId={routineId} />
}
