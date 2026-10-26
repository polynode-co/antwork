'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowUpRight, Check, Copy } from 'lucide-react'
import { activation } from '@/lib/analytics'
import { aiChatUrl } from '@/lib/ai-chat-url'
import type { McpClientId } from '@/lib/mcp-install'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { firstAccountPromptKey, type FirstAccountIntent } from '@/lib/connections/first-account-prompt'

/**
 * The way back to the AI, with the next step already in the chat.
 *
 * Where the client has a prefill link (`aiChatUrl`) this is that link, labelled
 * with what it will do; it copies too, so a client that drops the prefill is
 * one paste away. Elsewhere (Codex, VS Code, an unknown client) it copies.
 * See `first-account-prompt.ts` for which prompt each state gets.
 *
 * Shared by the first-account step and the Connections setup-done card, so the
 * two hand-offs a new user can meet word the same step the same way.
 */
export function AiHandoff({
  intent,
  client,
  clientId,
  platformName,
  handle,
  variant,
  surface,
  className,
}: {
  intent: FirstAccountIntent
  client: string
  clientId: McpClientId | undefined
  platformName: string
  handle: string
  variant: 'primary' | 'neutral'
  surface: 'first_account' | 'setup_complete'
  className?: string
}) {
  const t = useTranslations('firstAccount.handoff')
  const [copied, setCopied] = useState(false)
  const prompt = t(firstAccountPromptKey(intent), { platform: platformName, handle })
  const url = clientId ? aiChatUrl(clientId, prompt) : null
  const platform = intent.kind === 'first_post' ? intent.platform : undefined

  const copy = async (action: 'copy' | 'open_app') => {
    activation.aiFirstPromptCopied(clientId ?? 'other', {
      surface,
      action,
      ...(platform ? { platform } : {}),
    })
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; with a
      // link the prompt is already in the chat, without one the label stays.
      return
    }
    if (action === 'copy') {
      setCopied(true)
      setTimeout(() => setCopied(false), 2400)
    }
  }

  const buttonClass = raisedButtonClass(variant, 'md', `justify-center text-center max-w-full ${className ?? ''}`)
  if (url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => void copy('open_app')} className={buttonClass}>
        {intent.kind === 'connect'
          ? t('openConnect', { client })
          : t('openPost', { platform: platformName, client })}
        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden />
      </a>
    )
  }
  return (
    <button type="button" onClick={() => void copy('copy')} className={buttonClass}>
      {copied ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
      {copied ? t('copied', { client }) : t('copy', { client })}
    </button>
  )
}
