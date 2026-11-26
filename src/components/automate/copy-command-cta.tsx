'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { HERO_BUTTON_EXTRA } from '@/components/automate/hero-button'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'

/**
 * The dot-field hero's action for a client with no link to open (Claude
 * Code): one button that copies the install command. The command itself is
 * printed under it, so it can also be selected by hand. Counts as a connect
 * attempt, like the Claude and ChatGPT buttons.
 */
export function CopyCommandCta({
  client,
  command,
  label,
  copiedLabel,
  surface,
}: {
  client: string
  command: string
  label: string
  copiedLabel: string
  surface: string
}) {
  const [copied, setCopied] = useState(false)
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timeout.current) clearTimeout(timeout.current)
  }, [])

  const onClick = async () => {
    trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client, method: 'command-copy', surface })
    try {
      await navigator.clipboard.writeText(command)
    } catch {
      // error-reporting: log-only — a blocked clipboard is the browser's
      // decision; the command is printed under the button to select by hand.
      return
    }
    setCopied(true)
    if (timeout.current) clearTimeout(timeout.current)
    timeout.current = setTimeout(() => setCopied(false), 2500)
  }

  return (
    <button type="button" onClick={onClick} className={raisedButtonClass('primary', 'lg', HERO_BUTTON_EXTRA)}>
      {copied ? copiedLabel : label}
      {copied ? (
        <Check aria-hidden="true" className="w-[17px] h-[17px]" strokeWidth={2.5} />
      ) : (
        <Copy aria-hidden="true" className="w-[17px] h-[17px]" strokeWidth={2.5} />
      )}
    </button>
  )
}
