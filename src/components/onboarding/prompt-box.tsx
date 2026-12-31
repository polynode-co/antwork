'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { copyOnTap } from './copy-on-tap'

/** A prompt to paste into the AI. The box and the button under it both copy it. */
export function PromptBox({
  prompt,
  copyLabel,
  copiedLabel,
  onCopy,
}: {
  prompt: string
  copyLabel: string
  copiedLabel: string
  onCopy: () => void
}) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      onCopy()
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; the
      // prompt stays on screen to select by hand.
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <p
        data-copy-prompt
        title={copyLabel}
        onClick={copyOnTap(copy)}
        className="cursor-pointer whitespace-pre-wrap rounded-[6px] border-[1.5px] border-ink bg-white px-4 py-3.5 font-sans text-[15px] leading-[1.5] text-ink"
      >
        {prompt}
      </p>
      <button
        type="button"
        onClick={() => void copy()}
        className="inline-flex items-center gap-2 self-start font-sans text-[14px] font-semibold text-flame hover:text-ink"
      >
        {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        {copied ? copiedLabel : copyLabel}
      </button>
    </div>
  )
}
