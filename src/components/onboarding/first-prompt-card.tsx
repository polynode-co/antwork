'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check, ClipboardCopy } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { activation } from '@/lib/analytics'

/**
 * What to say once the client is connected.
 *
 * Someone who connected an AI could come back to "Connected" and an empty chat
 * box with nothing telling them what to ask. The prompt asks for the social
 * account first, because there may be none yet, and keeps
 * the result a draft so the first thing Antwork does is nothing irreversible.
 */
export function FirstPromptCard({ clientId, clientName }: { clientId: string; clientName: string }) {
  const t = useTranslations('aiNative.firstPrompt')
  const [copied, setCopied] = useState(false)
  const prompt = t('prompt')

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; the
      // prompt stays on screen to select by hand.
      return
    }
    activation.aiFirstPromptCopied(clientId, { surface: 'install_panel' })
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

  return (
    <div className="flex flex-col gap-3 p-4 rounded-[4px] border-[1.5px] border-rule-strong bg-band">
      <div className="flex flex-col gap-[5px]">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.11em] text-flame">
          {t('eyebrow')}
        </span>
        <span className="font-sans text-[15px] font-semibold leading-[21px] text-ink">
          {t('title', { name: clientName })}
        </span>
      </div>
      <blockquote className="px-3.5 py-3 rounded-[3px] bg-paper border border-rule font-sans text-[13.5px] leading-[21px] text-ink select-all">
        {prompt}
      </blockquote>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className={raisedButtonClass('primary', 'md', 'self-start')}
      >
        {copied ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
        {copied ? t('copied') : t('copy')}
      </button>
    </div>
  )
}
