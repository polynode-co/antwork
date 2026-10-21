'use client'

import { useState } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { ANTWORK_MCP_URL, CHATGPT_APP_URL, MCP_CLIENTS } from '@/lib/mcp-install'

export type ConnectCtaClient = 'claude-desktop' | 'chatgpt'

/** Each app's connect target, from the same entry the in-app install panel uses. */
function dialogFor(client: ConnectCtaClient): string {
  const install = MCP_CLIENTS.find((c) => c.id === client)?.install
  if (install?.kind === 'deeplink-copy') return install.deeplinkUrl
  if (install?.kind === 'deeplink') return install.url
  return client === 'chatgpt' ? CHATGPT_APP_URL : 'https://claude.ai/customize/connectors'
}

/**
 * The hero action on the Claude and ChatGPT pages. For Claude it opens
 * claude.ai's "Add custom connector" dialog with the server URL already on the
 * clipboard, the same handoff the in-app install panel does. For ChatGPT it
 * opens the official app's directory listing, which has its own Connect
 * button, so there is nothing to copy.
 *
 * It sent people to /login, and the login route only lands them in the app, where they still
 * have to
 * come back and add the connector. The connector's own OAuth step signs them
 * up, so the detour bought nothing.
 *
 * On a phone it only copies the URL. The Claude app can add a custom
 * connector (Settings, Connectors), but the claude.ai dialog link does not open
 * that screen, so the clipboard is the handoff and the hero's connect card says
 * where to paste it. ChatGPT's listing opens on a phone too.
 */
export function ConnectCta({
  client,
  label,
  copiedLabel,
  surface,
  size = 'md',
}: {
  client: ConnectCtaClient
  label: string
  copiedLabel: string
  surface: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const [copied, setCopied] = useState(false)

  const onClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (client === 'chatgpt') {
      trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client, method: 'deeplink', surface })
      return
    }
    const phone = window.matchMedia('(max-width: 767px), (pointer: coarse)').matches
    trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, {
      client_id: client,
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
    <a href={dialogFor(client)} target="_blank" rel="noopener noreferrer" onClick={onClick} className={raisedButtonClass('primary', size, 'self-start')}>
      {copied ? copiedLabel : label}
      {copied ? (
        <Check aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
      ) : (
        <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
      )}
    </a>
  )
}
