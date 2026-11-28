'use client'

import { useAuth } from '@/components/auth/auth-context'
import { useSubscription } from '@/hooks/use-subscription'
import { useWorkspace } from '@/contexts/workspace-context'

/**
 * How many days ahead the date pickers offer (Free 30), or `null` for any
 * time. The window is the workspace billing owner's plan, and only the
 * owner's own plan is known in the browser, so a member, or a plan not
 * loaded yet, reads as any time and the server decides (`schedule_too_far`,
 * `schedule-horizon.ts`). Before #3591 every picker stopped at 30 days, paid
 * plans included.
 */
export function useScheduleAheadDays(): number | null {
  const { user } = useAuth()
  const { subscription } = useSubscription()
  const { currentWorkspace } = useWorkspace()
  const days = subscription?.plans?.scheduleAheadDays
  if (typeof days !== 'number') return null
  return !!user?.uid && currentWorkspace?.ownerId === user.uid ? days : null
}
