'use client'

import { useAuth } from '@/components/auth/auth-context'
import { useSubscription } from '@/hooks/use-subscription'
import { useWorkspace } from '@/contexts/workspace-context'

/**
 * The first comment is a paid-plan feature, so on Free no first comment posts
 * whatever the account. Only the owner's own plan is known in the browser, so
 * a member reads it as open and the publish decides (`paid_plan`).
 */
export function useFirstCommentLocked(): boolean {
  const { user } = useAuth()
  const { subscription } = useSubscription()
  const { currentWorkspace } = useWorkspace()
  return subscription?.plans?.comments === false && !!user?.uid && currentWorkspace?.ownerId === user.uid
}
