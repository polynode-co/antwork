'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Bot } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { matchMcpClient } from '@/lib/mcp-install'

/**
 * Why the compose box is blank, said where the user is looking at it.
 *
 * The marketing promise is AI-written posts; the compose page is a plain
 * textarea. Someone arriving here on that promise can stare at the empty box
 * and look for a generate button that does not exist. Antwork does not draft, the
 * user's own AI does, over MCP. So the one thing this page has to say before
 * anything is typed is where the drafting actually happens.
 *
 * Two answers, keyed on the same refcounted poller the Connections page runs,
 * so mounting this adds no requests:
 *   - no client yet: the AI has to be connected first, and here is where
 *   - a client is listening: name it, and say drafts made there land here
 *
 * Silent while the first poll is in flight (a flash of "connect your AI" at
 * someone who already did is worse than a beat of nothing), and silent for a
 * user who has opted out of using an AI. They were never the confused one.
 */
export function AiDraftingHint({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('compose.editor.aiHint')
  const { userProfile } = useAuth()
  const optedOut = Boolean(userProfile?.aiOptOutAt)
  const clients = useConnectedClientsPolling('authenticated', !optedOut)

  // The client to name: the one used most recently. `clientName` is whatever
  // the client registered as, so it goes through the same matcher the install
  // grid uses to read "Claude" rather than "claude-ai". ISO timestamps sort as
  // strings.
  const clientName = useMemo(() => {
    if (!clients?.length) return null
    const latest = [...clients].sort((a, b) =>
      (b.lastActiveAt ?? b.createdAt ?? '').localeCompare(a.lastActiveAt ?? a.createdAt ?? '')
    )[0]
    return matchMcpClient(latest.clientName)?.name ?? latest.clientName
  }, [clients])

  if (optedOut || clients === null) return null

  const connected = clientName !== null

  return (
    <div
      data-testid="compose-ai-hint"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 bg-band border-b border-[#D8D3C9]"
    >
      <Bot className="w-3.5 h-3.5 shrink-0 text-flame" strokeWidth={2} />
      <p className="flex-1 min-w-[200px] font-sans text-[12px] leading-[18px] text-ink-soft">
        {connected ? t('connected.body', { client: clientName }) : t('notConnected.body')}
      </p>
      <Link
        href={`/workspace/${workspaceId}/connections`}
        className="whitespace-nowrap font-sans text-[12px] font-semibold text-ink underline underline-offset-2 hover:text-flame transition-colors"
      >
        {connected ? t('connected.cta') : t('notConnected.cta')}
      </Link>
    </div>
  )
}
