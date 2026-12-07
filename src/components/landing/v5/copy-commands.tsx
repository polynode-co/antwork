'use client'

import React from 'react'
import { Check, Copy } from 'lucide-react'
import { openSourceAnalytics } from '@/lib/analytics'

/**
 * The self-host terminal's Copy button: puts every command on the clipboard,
 * one per line, and counts the copy as `github_link_clicked`
 * (`landing_copy_command`).
 */
export function CopyCommands({ commands, label, copiedLabel }: { commands: string[]; label: string; copiedLabel: string }) {
  const [copied, setCopied] = React.useState(false)
  const copy = async () => {
    openSourceAnalytics.githubLinkClicked('landing_copy_command', 'repo')
    try {
      await navigator.clipboard.writeText(commands.join('\n'))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // error-reporting: log-only — a blocked clipboard leaves the commands on
      // screen to select by hand
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-[3px] border border-[#3A3934] px-2 py-1 text-[12px] font-semibold leading-none text-[#EDEAE4] transition-colors hover:border-[#8C857D]"
    >
      {copied ? <Check className="h-3 w-3 text-ok" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
      <span aria-live="polite">{copied ? copiedLabel : label}</span>
    </button>
  )
}
