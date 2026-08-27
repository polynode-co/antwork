'use client'

import { useEffect, useRef } from 'react'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { SocialsTab } from '@/components/workspace/socials-tab'
import { InstallPanel, useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell, PageHeader } from '@/components/ui/app-page'
import { StepCard, StepPill } from '@/components/connections/step-card'
import { SetupStatus } from '@/components/connections/setup-status'
import { Check, Loader } from 'lucide-react'

/**
 * Connections — the two things a workspace has to wire up before content
 * flows: the AI that drafts posts, and the accounts they publish to. This is
 * where a brand-new account lands after signup (`workspace/new` sends anyone
 * without an `onboardingCompletedAt` stamp straight here), so it has to answer
 * "what do I do first" without a wizard on top of it.
 *
 * Both halves are the existing surfaces, not new ones: `InstallPanel` is the
 * same MCP client grid the public `/connect` page renders, and `SocialsTab` is
 * the same read-write account manager this route served when it was `/socials`. The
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

  // The same refcounted loop `InstallPanel` runs — the hook shares one poller
  // across every consumer, so reading it here costs no extra requests.
  const connectedClients = useConnectedClientsPolling('authenticated')
  const aiConnected = (connectedClients?.length ?? 0) > 0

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
      {/* The status card sits with the title rather than above the steps: it
          answers "what is still missing" before the reader commits to reading
          either step. */}
      <PageHeader
        title={t('title')}
        description={t('subtitle')}
        className="pb-0 border-b-0 items-start"
        actions={<SetupStatus aiConnected={aiConnected} accountCount={socialAccounts.length} />}
      />

      <StepCard
        step={1}
        title={t('ai.title')}
        description={t('ai.body')}
        status={
          <StepPill
            icon={aiConnected ? Check : Loader}
            label={aiConnected ? t('setup.connected') : t('ai.listening')}
            tone={aiConnected ? 'done' : 'pending'}
            spin={!aiConnected}
          />
        }
      >
        {/* No `onContinue`: this is where a new account already lands, so
            there is nowhere to move them on to. */}
        {/* `hideIdleStatus`: the step head above carries the LISTENING pill,
            and the panel was repeating it a few pixels lower. */}
        <InstallPanel mode="authenticated" hideHeader hideIdleStatus />
      </StepCard>

      <StepCard
        step={2}
        title={t('socials.title')}
        description={t('socials.body')}
        status={
          <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-[#8C857D] whitespace-nowrap">
            {t('socials.pricing')}
          </span>
        }
      >
        <SocialsTab workspaceId={workspaceId} />
      </StepCard>
    </PageShell>
  )
}
