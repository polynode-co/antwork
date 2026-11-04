'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { activation, marketingAnalytics } from '@/lib/analytics'
import { useAuth } from '@/components/auth/auth-context'
import { cn } from '@/lib/utils'

/**
 * The one-line setup prompt with a copy action, in two sizes: `inline` is the
 * quiet line under the landing hero, `bar` the prompt at the top of `/setup`.
 * A copy counts twice, on purpose: `start_cta_clicked` (placement
 * `hero_setup_prompt` / `setup_page_prompt`) to compare it with the Start
 * buttons, and `ai_connect_attempted` with client `other`, like the long setup
 * prompt on /docs/mcp, for the connect funnel.
 */
export function CopySetupPrompt({
  prompt,
  variant,
  copyLabel,
  copiedLabel,
}: {
  prompt: string
  variant: 'inline' | 'bar'
  copyLabel: string
  copiedLabel: string
}) {
  const [copied, setCopied] = useState(false)
  const { user, loading } = useAuth()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; the
      // prompt stays on screen and selectable, so nothing is lost.
      return
    }
    marketingAnalytics.startCtaClicked(variant === 'inline' ? 'hero_setup_prompt' : 'setup_page_prompt', !loading && !!user)
    activation.aiConnectAttempted('other', variant === 'inline' ? 'setup-prompt-hero' : 'setup-prompt-page')
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

  if (variant === 'inline') {
    return (
      <span className="relative inline-flex max-w-full">
        <button
          type="button"
          onClick={() => void copy()}
          className="group inline-flex max-w-full items-center gap-2.5 rounded-[4px] border-[1.5px] border-ink bg-white py-1 pl-3 pr-1 text-left shadow-[0_2px_0_0_#1A1A1A] hover:translate-y-[1px] hover:shadow-[0_1px_0_0_#1A1A1A]"
        >
          <span className="truncate font-mono text-[13px] text-ink">{prompt}</span>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[3px] bg-[#1C1B19] px-2.5 py-1.5 text-[12.5px] font-semibold text-white group-hover:bg-black">
            {copied ? <Check className="h-[13px] w-[13px]" aria-hidden /> : <Copy className="h-[13px] w-[13px]" aria-hidden />}
            {copied ? copiedLabel.split(',')[0] : copyLabel}
          </span>
        </button>
        <span aria-live="polite" className={cn('pointer-events-none absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap text-[12.5px] text-flame transition-opacity', copied ? 'opacity-100' : 'opacity-0')}>
          {copiedLabel}
        </span>
      </span>
    )
  }

  return (
    <div className="flex w-full flex-col items-stretch gap-2 rounded-[4px] border-[1.5px] border-ink bg-white p-2 sm:flex-row sm:items-center sm:pl-[18px]">
      <div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5 sm:px-0">
        <span className="font-mono text-[16px] text-flame" aria-hidden>❯</span>
        <span className="min-w-0 break-words font-mono text-[14px] text-ink sm:text-[16px]">{prompt}</span>
      </div>
      <button
        type="button"
        onClick={() => void copy()}
        className={cn(
          'inline-flex items-center justify-center gap-2 rounded-[3px] bg-[#1C1B19] px-4 py-[11px] text-[14px] font-semibold text-white hover:bg-black'
        )}
      >
        {copied ? <Check className="h-[15px] w-[15px]" aria-hidden /> : <Copy className="h-[15px] w-[15px]" aria-hidden />}
        {copied ? copiedLabel : copyLabel}
      </button>
    </div>
  )
}
