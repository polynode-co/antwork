'use client'

import React from 'react'
import { Check } from 'lucide-react'
import { openSourceAnalytics } from '@/lib/analytics'

/**
 * The Open source section's command chip: shows the clone command (`shown`,
 * without the scheme, as the design has it) and copies the full `command` on
 * click, counting the copy as `github_link_clicked` (`landing_copy_command`).
 */
export function CopyCommandChip({
  command,
  shown,
  label,
  copiedLabel,
}: {
  command: string
  shown: string
  label: string
  copiedLabel: string
}) {
  const [copied, setCopied] = React.useState(false)
  const copy = async () => {
    openSourceAnalytics.githubLinkClicked('landing_copy_command', 'repo')
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // error-reporting: log-only — a blocked clipboard leaves the command on
      // screen to select by hand
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      title={label}
      className="inline-flex min-w-0 max-w-full items-center gap-2.5 rounded-[6px] border border-[#E5E2DC] bg-white px-[18px] py-3 text-left font-mono text-[12px] leading-[1.3] text-ink transition-colors hover:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-flame focus-visible:ring-offset-2 md:text-[13.5px]"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-ok" aria-hidden />
      ) : (
        <span aria-hidden className="select-none text-flame">$</span>
      )}
      <code className="min-w-0 break-all sm:whitespace-nowrap sm:break-normal">{shown}</code>
      <span aria-live="polite" className="sr-only">{copied ? copiedLabel : label}</span>
    </button>
  )
}
