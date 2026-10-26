'use client'

import React from 'react'
import { Check, Copy } from 'lucide-react'
import { ANTWORK_MCP_URL } from '@/lib/mcp-install'

/** The MCP address as a button: what someone wiring up their own agent needs. */
export function CopyMcpUrl({
  label,
  copiedLabel,
  dark,
  cell,
}: {
  label: string
  copiedLabel: string
  dark?: boolean
  /** Inside a footer grid cell: no box of its own, the cell is the box. */
  cell?: boolean
}) {
  const [copied, setCopied] = React.useState(false)
  const shown = ANTWORK_MCP_URL.replace(/^https:\/\//, '')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ANTWORK_MCP_URL)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // error-reporting: log-only — a blocked clipboard leaves the address on
      // screen to select by hand
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? copiedLabel : label}
      title={label}
      className={
        cell
          ? 'flex h-full w-full items-center justify-center gap-2.5 px-2.5 font-mono text-[13px] text-white'
          : dark
          ? 'inline-flex items-center gap-2.5 rounded-[4px] border border-white/20 px-4 py-[11px] font-mono text-[13px] text-white hover:border-white'
          : 'inline-flex items-center gap-2.5 rounded-[4px] border border-rule-strong bg-white px-4 py-[13px] font-mono text-[13.5px] text-ink hover:border-ink'
      }
    >
      {shown}
      {copied ? <Check className="h-3.5 w-3.5 text-ok" aria-hidden /> : <Copy className={dark || cell ? 'h-3.5 w-3.5 text-[#B8B2AA]' : 'h-3.5 w-3.5 text-ink-soft'} aria-hidden />}
    </button>
  )
}
