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
import { PageShell, PageHeader, SectionHeading } from '@/components/ui/app-page'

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
    <PageShell>
      <PageHeader title={t('title')} description={t('subtitle')} />

      <section className="flex flex-col gap-4">
        <SectionHeading
          eyebrow={t('ai.eyebrow')}
          title={t('ai.title')}
          description={t('ai.body')}
        />
        {/* No `onContinue`: on the standalone /connect-ai screen that button
            moves the user on, but here they are already where they belong. */}
        <InstallPanel mode="authenticated" hideHeader />
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeading
          eyebrow={t('socials.eyebrow')}
          title={t('socials.title')}
          description={t('socials.body')}
        />
        <SocialsTab workspaceId={workspaceId} />
      </section>
    </PageShell>
  )
}
