'use client'

import { useEffect, useRef } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscription } from '@/hooks/use-subscription'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { doc, setDoc, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * Single-workspace MVP: skip the workspace-creation form. When a signed-in user
 * lands here without a workspace, auto-provision one with sensible defaults and
 * send them straight into the connect-AI prompt (which then chains into the
 * connect-socials step).
 */
export default function NewWorkspacePage() {
  const { user, loading: authLoading } = useAuth()
  const { workspaces, loading: workspaceLoading } = useWorkspace()
  const { subscription, loading: subscriptionLoading } = useSubscription()
  const params = useParams()
  const locale = (params.locale as string) || 'en'
  const creatingRef = useRef(false)
  const navigatedRef = useRef(false)

  useEffect(() => {
    if (navigatedRef.current) return
    if (authLoading || workspaceLoading || subscriptionLoading) return
    if (!user?.uid) return

    // Already has a workspace — bounce them into it.
    if (workspaces.length > 0) {
      navigatedRef.current = true
      const ws = workspaces[0]
      window.location.href = `/workspace/${ws.id}/connect-ai`
      return
    }

    if (creatingRef.current) return
    creatingRef.current = true

    const needsFreeTrial = !subscription || subscription.plan === 'free'

    const provisionWorkspace = async () => {
      try {
        const workspaceId = await DatabaseService.createWorkspace(user.uid, {
          name: 'My brand',
          description: '',
        })

        await setDoc(
          doc(db, 'brand_dna', workspaceId),
          {
            workspaceId,
            updatedAt: Timestamp.now(),
            contentGuidelines: { language: locale },
          },
          { merge: true }
        )

        if (needsFreeTrial) {
          try {
            const token = await user.getIdToken()
            await fetch('/api/user/activate-free-plan', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
            })
          } catch (e) {
            console.error('Free trial activation failed:', e)
          }
        }

        navigatedRef.current = true
        window.location.href = `/workspace/${workspaceId}/connect-ai`
      } catch (error) {
        console.error('Error creating workspace:', error)
        toast.error('Could not set up your workspace. Please try again.')
        creatingRef.current = false
      }
    }

    provisionWorkspace()
  }, [authLoading, workspaceLoading, subscriptionLoading, user, workspaces, subscription, locale])

  return <BrandedLoading message="Setting up your workspace" />
}
