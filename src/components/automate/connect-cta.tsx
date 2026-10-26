'use client'

import { useState } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { ANTWORK_MCP_URL, CHATGPT_APP_URL, MCP_CLIENTS } from '@/lib/mcp-install'
import { markSetupStarted } from '@/lib/automate-setup'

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
 * On a phone it does the same thing, and that is deliberate (2026-10-21). It
 * used to only copy the URL, because the claude.ai dialog link did not open the
 * app. claude.ai's iOS apple-app-site-association (fetched 2026-10-21) now
 * claims `/customize/connectors?modal=add-custom-connector` as a universal
 * link, so a tap opens the Claude app on the add-connector screen if it is
 * installed, else claude.ai in the browser. iOS honours a universal link only
 * on a real tap of an anchor, never on `window.location` from script or a
 * `window.open` after async work, which is why this stays an `<a href>`, the
 * clipboard write starts in the same tick, and nothing calls preventDefault.
 * Android app-link coverage for that path is unverified; its fallback is
 * claude.ai in the browser, which works. In-app browsers (ChatGPT, Instagram,
 * LinkedIn webviews) may ignore universal links, so the hero card keeps the
 * copy step and the manual Settings, Connectors path visible.
 */
export function ConnectCta({
  client,
  label,
  copiedLabel,
  surface,
  size = 'md',
  block = false,
}: {
  client: ConnectCtaClient
  label: string
  copiedLabel: string
  surface: string
  size?: 'sm' | 'md' | 'lg'
  /** Full width, centred: the phone's sticky bar. */
  block?: boolean
}) {
  const [copied, setCopied] = useState(false)

  const onClick = () => {
    if (client === 'chatgpt') {
      trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client, method: 'deeplink', surface })
      return
    }
    trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client, method: 'deeplink-copy', surface })
    // Synchronous, before the navigation: the leaf's setup card reads it when
    // the tab becomes visible again and turns into the step tracker.
    markSetupStarted(client, false)
    navigator.clipboard
      ?.writeText(ANTWORK_MCP_URL)
      .then(() => {
        markSetupStarted(client, true)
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
    <a href={dialogFor(client)} target="_blank" rel="noopener noreferrer" onClick={onClick} className={raisedButtonClass('primary', size, block ? 'w-full justify-center' : 'self-start')}>
      {copied ? copiedLabel : label}
      {copied ? (
        <Check aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
      ) : (
        <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
      )}
    </a>
  )
}
