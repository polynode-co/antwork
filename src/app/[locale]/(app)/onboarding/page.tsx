'use client'

import { SetupSequence } from '@/components/onboarding/setup-sequence'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * Post-signup setup sequence. `/home` routes new accounts here; finishing or
 * skipping stamps `onboardingCompletedAt` so it never shows again.
 *
 * The folder has carried a bare layout with no page since the old wizard was
 * removed in March, so this route 404'd. It renders full-bleed: the (app)
 * layout already omits its top bar for /home and /connect-ai, and this is the
 * same kind of screen.
 */
export default function OnboardingPage() {
  const { loading } = useWorkspace()
  if (loading) return <BrandedLoading />
  return <SetupSequence />
}
