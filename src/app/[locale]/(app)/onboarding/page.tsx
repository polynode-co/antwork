'use client'

import { useEffect } from 'react'
import { useRouter } from '@/i18n/routing'
import { SetupSequence } from '@/components/onboarding/setup-sequence'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * Post-signup setup sequence. `/workspace/new` routes brand-new accounts here
 * after provisioning, and `/home` routes anyone else who has not been through
 * it. Finishing or skipping stamps `onboardingCompletedAt` so it never shows
 * again.
 *
 * Selects a workspace itself rather than assuming one is active. `/home` was
 * the only screen that ever called `setCurrentWorkspace`, and new accounts now
 * reach this page without passing through it, so `currentWorkspace` arrives
 * null. The sequence then rendered with an empty workspace id, which failed
 * silently and in two different ways: `connectSocial` returns early on a falsy
 * id, so the platform buttons did nothing at all, and the composer link
 * resolved to `/workspace//compose`, a 404.
 *
 * Rendering is gated on a resolved workspace for the same reason — the
 * sequence should never see an empty id.
 */
export default function OnboardingPage() {
  const router = useRouter()
  const { currentWorkspace, workspaces, setCurrentWorkspace, loading } = useWorkspace()

  useEffect(() => {
    if (loading || currentWorkspace) return
    if (workspaces.length > 0) {
      setCurrentWorkspace(workspaces[0])
      return
    }
    // No workspace to run the sequence against. Provisioning owns that, and it
    // routes back here once it has one.
    router.replace('/workspace/new')
  }, [loading, currentWorkspace, workspaces, setCurrentWorkspace, router])

  if (loading || !currentWorkspace) return <BrandedLoading />
  return <SetupSequence />
}
