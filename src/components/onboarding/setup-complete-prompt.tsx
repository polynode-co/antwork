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
import { matchMcpClient, type McpClientId } from '@/lib/mcp-install'
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs'
import { cn } from '@/lib/utils'
import type { SocialAccount } from '@/types/database'

/**
 * Where the client's chat opens, for the two whose web app has one. Every
 * other client is a desktop app or an editor, with no URL to send anyone to,
 * so the card offers only the copy.
 */
const OPEN_URL: Partial<Record<McpClientId, string>> = {
  'claude-desktop': 'https://claude.ai/new',
  chatgpt: 'https://chatgpt.com/',
}

/** "X (Twitter)" reads badly mid-sentence; the prompt wants the short name. */
function platformName(platform: SocialAccount['platform']): string {
  const name = getPlatformSpecs(platform)?.displayName ?? platform
  return name.replace(/\s*\(.*\)$/, '')
}

function mostRecentlyActive<C extends { lastActiveAt: string | null; createdAt: string | null }>(clients: readonly C[]): C {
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
  const meta = matchMcpClient(client.clientName)
  const clientId = meta?.id ?? 'other'
  const clientName = meta?.name ?? client.clientName
  const platform = account.platform
  const openUrl = meta ? OPEN_URL[meta.id] : undefined
  const name = platformName(platform)
  const accountLabel = account.accountName || account.accountHandle || name
  const prompt = t('prompt', { platform: name, account: accountLabel })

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
        <button
          type="button"
          onClick={() => void copy('copy')}
          className={raisedButtonClass('primary', 'md', 'justify-center sm:self-start')}
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
          {copied ? t('copied') : t('copy')}
        </button>
        {openUrl && (
          // Copies too: the reader is leaving to paste it, so the link that
          // takes them there should carry it.
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void copy('open_app')}
            className="inline-flex items-center justify-center gap-1.5 py-1 font-sans text-[13px] font-semibold text-ink underline decoration-rule underline-offset-4 hover:text-flame"
          >
            {t('open', { client: clientName })}
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden />
          </a>
        )}
      </div>
    </section>
  )
}
