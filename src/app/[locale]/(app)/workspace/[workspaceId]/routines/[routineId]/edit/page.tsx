'use client'

import { useParams } from 'next/navigation'
import { RoutineFormPage } from '@/components/routines/routine-form-page'

/** Edit one routine. The page itself is `RoutineFormPage`. */
export default function EditRoutinePage() {
  const { workspaceId, routineId } = useParams<{ workspaceId: string; routineId: string }>()
  return <RoutineFormPage key={`${workspaceId}:${routineId}`} workspaceId={workspaceId} routineId={routineId} />
}
