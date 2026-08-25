'use client'

import { useEffect, useRef } from 'react'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { SocialsTab } from '@/components/workspace/socials-tab'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * Connections — the two things a workspace has to wire up before content
 * flows: the AI that drafts posts, and the accounts they publish to. This is
 * where a brand-new account lands after signup (`workspace/new` sends anyone
 * without an `onboardingCompletedAt` stamp straight here), so it has to answer
 * "what do I do first" without a wizard on top of it.
 *
 * Both halves are the existing surfaces, not new ones: `InstallPanel` is the
 * same MCP client grid `/connect-ai` renders, and `SocialsTab` is the same
 * read-write account manager this route served when it was `/socials`. The
 * eight OAuth callbacks redirect back here with `?success=<platform>_connected`,
 * which `SocialsTab` already reads and toasts.
 */
export default function ConnectionsPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, loading } = useWorkspace()
  const { user, userProfile } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const t = useTranslations('connections')

  // Graduation. Until this stamp exists, `/home` and `workspace/new` both land
  // the user here; once it does they get the dashboard. A connected social
  // account is the condition because it is the one hard prerequisite — an AI
  // with nowhere to publish still cannot post.
  //
  // The endpoint is idempotent (it returns `alreadyRecorded` and refuses to
  // re-stamp), so the ref here is only to avoid firing the same request twice
  // within one mount while the profile refreshes.
  const stampedRef = useRef(false)
  const alreadyStamped = Boolean(userProfile?.onboardingCompletedAt)
  const hasSocial = socialAccounts.length > 0

  useEffect(() => {
    if (stampedRef.current || alreadyStamped || !hasSocial || !user) return
    stampedRef.current = true

    void (async () => {
      try {
        const token = await user.getIdToken()
        await fetch('/api/user/onboarding', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ outcome: 'completed', stepsDone: ['social'] }),
        })
      } catch {
        // error-reporting: log-only — the stamp is a routing convenience. If it
        // fails the user simply keeps landing on this page, which is harmless
        // and self-corrects on the next visit.
      }
    })()
  }, [alreadyStamped, hasSocial, user])

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full bg-[#FDFCF9]">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-[#FDFCF9] text-[#1A1A1A]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 md:px-10 py-5 md:py-6 flex flex-col gap-8">
        <header className="flex flex-col gap-1.5">
          <h1 className="font-sans font-semibold text-[#1A1A1A] text-[18px] tracking-[-0.005em]">
            {t('title')}
          </h1>
          <p className="font-sans text-[13px] text-[#777777] leading-[1.55] max-w-[720px]">
            {t('subtitle')}
          </p>
        </header>

        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
              {t('ai.title')}
            </h2>
            <p className="font-sans text-[12.5px] text-[#777777] leading-[1.55] max-w-[720px]">
              {t('ai.body')}
            </p>
          </div>
          {/* No `onContinue`: on the standalone /connect-ai screen that button
              moves the user on, but here they are already where they belong. */}
          <InstallPanel mode="authenticated" hideHeader />
        </section>

        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
              {t('socials.title')}
            </h2>
            <p className="font-sans text-[12.5px] text-[#777777] leading-[1.55] max-w-[720px]">
              {t('socials.body')}
            </p>
          </div>
          <SocialsTab workspaceId={workspaceId} hideHeader />
        </section>
      </div>
    </div>
  )
}
