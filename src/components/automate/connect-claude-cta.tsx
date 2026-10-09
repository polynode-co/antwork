'use client'

import { useState } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { ANTWORK_MCP_URL, MCP_CLIENTS } from '@/lib/mcp-install'

const claude = MCP_CLIENTS.find((c) => c.id === 'claude-desktop')?.install
const DEEPLINK = claude?.kind === 'deeplink-copy' ? claude.deeplinkUrl : 'https://claude.ai/customize/connectors'

/**
 * The hero action on the Claude pages: opens claude.ai's "Add custom
 * connector" dialog with the server URL already on the clipboard, the same
 * handoff the in-app install panel does.
 *
 * It sent people to /login, and the login route only lands them in the app, where they still
 * have to
 * come back and add the connector. The connector's own OAuth step signs them
 * up, so the detour bought nothing.
 *
 * On a phone it only copies the URL: the Claude app cannot add a custom
 * connector, and the dialog link can open the app rather than the browser.
 * The hero's connect card says to do it once in claude.ai in the browser.
 */
export function ConnectClaudeCta({
  label,
  copiedLabel,
  surface,
  size = 'md',
}: {
  label: string
  copiedLabel: string
  surface: string
  size?: 'sm' | 'md'
}) {
  const [copied, setCopied] = useState(false)

  const onClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const phone = window.matchMedia('(max-width: 767px), (pointer: coarse)').matches
    trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, {
      client_id: 'claude-desktop',
      method: phone ? 'copy' : 'deeplink-copy',
      surface,
    })
    if (phone) e.preventDefault()
    navigator.clipboard
      ?.writeText(ANTWORK_MCP_URL)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 4000)
      })
      // error-reporting: log-only — the clipboard is permission-gated; the
      // dialog still opens and the URL sits in the setup steps with Copy.
      .catch(() => {})
  }

  // The label itself says the URL is on the clipboard, so the reader turning
  // to the new tab knows what to paste. A line under the button would collide
  // with the free-tier note there.
  return (
    <a href={DEEPLINK} target="_blank" rel="noopener noreferrer" onClick={onClick} className={raisedButtonClass('primary', size, 'self-start')}>
      {copied ? copiedLabel : label}
      {copied ? (
        <Check aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
      ) : (
        <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
      )}
    </a>
  )
}
