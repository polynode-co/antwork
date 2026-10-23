'use client'

import { useTranslations } from 'next-intl'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { useWorkspace } from '@/contexts/workspace-context'
import { firstPromptAccount, type FirstPromptAccount } from '@/lib/first-prompt'
import { resolveMcpClient } from '@/lib/mcp-install'
import { firstAccountIntent } from '@/lib/connections/first-account-prompt'
import { AiHandoff } from '@/components/onboarding/ai-handoff'
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs'
import { cn } from '@/lib/utils'
import type { SocialAccount } from '@/types/database'

/** "X (Twitter)" reads badly mid-sentence; the prompt wants the short name. */
export function platformName(platform: SocialAccount['platform']): string {
  const name = getPlatformSpecs(platform)?.displayName ?? platform
  return name.replace(/\s*\(.*\)$/, '')
}

/** The client used most recently is the one the user will paste into. */
export function mostRecentlyActive<C extends { lastActiveAt: string | null; createdAt: string | null }>(clients: readonly C[]): C {
  const seen = (c: C) => Date.parse(c.lastActiveAt ?? c.createdAt ?? '') || 0
  return clients.reduce((a, b) => (seen(b) > seen(a) ? b : a))
}

/**
 * The moment setup is done: an AI and an account are connected, nothing has
 * been drafted, and the next step happens in another app. This card names that
 * step with one prompt for the first account that can publish. See
 * `firstPromptAccount` for the rule and why it exists.
 *
 * Gone as soon as the workspace has any post, so nobody past the first draft
 * ever sees it.
 */
export function SetupCompletePrompt({
  accounts,
  className,
}: {
  accounts: ReadonlyArray<FirstPromptAccount>
  className?: string
}) {
  const t = useTranslations('connections.setupComplete')
  const { currentWorkspace, scheduledPosts, loading, postsLoading } = useWorkspace()

  const postsKnown = Boolean(currentWorkspace) && !loading && !postsLoading
  // The shared, refcounted poll: on Connections it is already running, and on
  // Home it only starts for a workspace that could show the card at all.
  const couldShow = postsKnown && scheduledPosts.length === 0 && accounts.length > 0
  const clients = useConnectedClientsPolling(
    'authenticated',
    couldShow,
  )

  const account = firstPromptAccount({
    aiConnected: (clients?.length ?? 0) > 0,
    accounts,
    postsKnown,
    postCount: scheduledPosts.length,
  })
  if (!account || !clients?.length) return null

  // The client used most recently is the one the user will paste into.
  const client = mostRecentlyActive(clients)
  const meta = resolveMcpClient(client)
  const clientName = meta?.name ?? client.clientName
  const platform = account.platform
  const name = platformName(platform)
  // Handle first, as the first-account step names it, so both hand-offs
  // address the same account the same way.
  const accountLabel = account.accountHandle || account.accountName || name

  return (
    <section
      aria-labelledby="setup-complete-title"
      className={cn(
        'flex flex-col gap-3.5 p-4 sm:p-5 rounded-[4px] border-[1.5px] border-ink bg-flame-tint shadow-[0_3px_0_0_theme(colors.lift)]',
        className,
      )}
    >
      <div className="flex flex-col gap-[5px]">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.11em] text-flame">
          {t('eyebrow')}
        </span>
        <h2 id="setup-complete-title" className="font-sans text-[16px] font-semibold leading-[22px] text-ink">
          {t('title', { platform: name })}
        </h2>
        <p className="font-sans text-[13.5px] leading-[20px] text-ink-soft max-w-[640px]">
          {t('body', { client: clientName, platform: name })}
        </p>
      </div>
      <AiHandoff
        intent={firstAccountIntent(platform)}
        client={clientName}
        clientId={meta?.id}
        platformName={name}
        handle={accountLabel}
        variant="primary"
        surface="setup_complete"
        className="sm:self-start"
      />
    </section>
  )
}
