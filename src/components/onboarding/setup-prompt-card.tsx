'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, ChevronDown, ClipboardCopy } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { ANTWORK_MCP_URL } from '@/lib/mcp-install'
import { buildSetupPrompt } from '@/lib/mcp-setup-prompt'
import { activation } from '@/lib/analytics'
import { copyOnTap } from './copy-on-tap'

/**
 * "Your AI isn't in the grid" — answered by handing the job to the AI.
 *
 * The eight cards above this are per-client instructions we wrote and have to
 * maintain; every client we have not written one for used to get a URL and the
 * word "compatible". This is the other half: a prompt the user pastes into
 * whatever they are running, which knows its own config format, its own reload
 * command and whether it takes plugins.
 *
 * The prompt is shown, not just copied. It asks an agent to install software
 * and sign the user in, and nobody should paste that into their terminal
 * sight-unseen.
 */
export function SetupPromptCard({ className }: { className?: string }) {
  const t = useTranslations('aiNative.setupPrompt')
  const locale = useLocale()
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(false)

  const prompt = buildSetupPrompt(locale)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated and
      // unavailable on insecure origins. Open the preview instead of claiming
      // a copy that did not happen; the text is selectable there.
      setOpen(true)
      return
    }
    // Same funnel step as the per-client install actions, so `method` names
    // this path: it is the only one where the handoff is to an agent rather
    // than to a settings screen, and it is the only one where the client id is
    // genuinely unknown.
    activation.aiConnectAttempted('other', 'setup-prompt')
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

  return (
    <div
      className={`flex flex-col gap-3.5 p-4 rounded-[4px] border-[1.5px] border-rule-strong bg-band ${className ?? ''}`}
    >
      <div className="flex flex-col gap-[5px]">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.11em] text-flame">
          {t('eyebrow')}
        </span>
        <h3 className="font-sans text-[15px] font-semibold leading-[21px] text-ink">
          {t('title')}
        </h3>
        <p className="font-sans text-[13px] leading-[21px] text-ink-soft">
          {t.rich('body', {
            url: () => (
              <code className="font-mono text-[11.5px] px-1.5 py-0.5 bg-paper border border-rule">
                {ANTWORK_MCP_URL}
              </code>
            ),
          })}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={() => void handleCopy()}
          // Neutral, not primary: the orange button read as the main way to
          // connect, and a ChatGPT user took it on 2026-10-10. The grid is.
          className={raisedButtonClass('neutral', 'md', 'self-start')}
        >
          {copied ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <ClipboardCopy className="w-3.5 h-3.5" />
          )}
          {copied ? t('copied') : t('copy')}
        </button>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="antwork-setup-prompt"
          className="inline-flex items-center gap-1 font-sans text-[12.5px] font-semibold text-ink-soft hover:text-flame transition-colors"
        >
          {open ? t('hide') : t('preview')}
          <ChevronDown
            aria-hidden="true"
            className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {open && (
        <pre
          id="antwork-setup-prompt"
          data-copy-prompt
          title={t('copy')}
          onClick={copyOnTap(handleCopy)}
          className="cursor-pointer max-h-[320px] overflow-auto px-4 py-3.5 rounded-[4px] bg-ink font-mono text-[11.5px] leading-[19px] text-paper whitespace-pre-wrap break-words"
        >
          {prompt}
        </pre>
      )}
    </div>
  )
}
