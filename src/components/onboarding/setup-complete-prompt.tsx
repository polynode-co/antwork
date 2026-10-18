'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowUpRight, Check, ClipboardCopy } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { useWorkspace } from '@/contexts/workspace-context'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { activation } from '@/lib/analytics'
import { firstPromptAccount, type FirstPromptAccount } from '@/lib/first-prompt'
import { resolveMcpClient, type McpClientId } from '@/lib/mcp-install'
import { aiChatUrl } from '@/lib/ai-chat-url'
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
  const { userProfile } = useAuth()
  const { currentWorkspace, scheduledPosts, loading, postsLoading } = useWorkspace()
  const [copied, setCopied] = useState(false)

  const postsKnown = Boolean(currentWorkspace) && !loading && !postsLoading
  // The shared, refcounted poll: on Connections it is already running, and on
  // Home it only starts for a workspace that could show the card at all.
  const couldShow = postsKnown && scheduledPosts.length === 0 && accounts.length > 0
  const clients = useConnectedClientsPolling(
    'authenticated',
    couldShow && !userProfile?.aiOptOutAt,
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
  const clientId = meta?.id ?? 'other'
  const clientName = meta?.name ?? client.clientName
  const platform = account.platform
  const name = platformName(platform)
  const accountLabel = account.accountName || account.accountHandle || name
  const prompt = t('prompt', { platform: name, account: accountLabel })
  // Opens the AI with the prompt already in the chat, where the client has a link for that.
  const openUrl = aiChatUrl(clientId as McpClientId | 'other', prompt) ?? undefined

  const copy = async (action: 'copy' | 'open_app') => {
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; the
      // prompt stays on screen to select by hand.
      return
    }
    activation.aiFirstPromptCopied(clientId, { surface: 'setup_complete', platform, action })
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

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
      <blockquote className="px-3.5 py-3 rounded-[3px] bg-paper border border-rule font-sans text-[14px] leading-[22px] text-ink select-all">
        {prompt}
      </blockquote>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
        {openUrl && (
          // The primary action where the client has a link that prefills the
          // chat. One click is easier than a paste, so it leads with the link,
          // not the copy. Copies too, so a client that drops
          // the prefill still has it one paste away.
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void copy('open_app')}
            className={raisedButtonClass('primary', 'md', 'justify-center sm:self-start')}
          >
            {t('open', { client: clientName })}
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden />
          </a>
        )}
        <button
          type="button"
          onClick={() => void copy('copy')}
          className={
            openUrl
              ? 'inline-flex items-center justify-center gap-1.5 py-1 font-sans text-[13px] font-semibold text-ink underline decoration-rule underline-offset-4 hover:text-flame'
              : raisedButtonClass('primary', 'md', 'justify-center sm:self-start')
          }
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
          {copied ? t('copied') : t('copy')}
        </button>
      </div>
    </section>
  )
}
