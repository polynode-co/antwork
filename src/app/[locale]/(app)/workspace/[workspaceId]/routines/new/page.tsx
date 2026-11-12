'use client'

import { useParams } from 'next/navigation'
import { RoutineFormPage } from '@/components/routines/routine-form-page'

/** A new routine for this workspace. The page itself is `RoutineFormPage`. */
export default function NewRoutinePage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  return <RoutineFormPage key={workspaceId} workspaceId={workspaceId} />
}
