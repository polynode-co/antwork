'use client'

import { useEffect, useState } from 'react'
import type { MouseEvent } from 'react'
import { useLocale } from 'next-intl'
import { ArrowRight, Check } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { HandoffFallback, useHandoff } from '@/components/ui/handoff'
import { cn } from '@/lib/utils'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { ANTWORK_MCP_URL, MCP_CLIENTS } from '@/lib/mcp-install'
import { officialListingUrl } from '@/lib/official-listings'
import { connectTarget, markSetupStarted } from '@/lib/automate-setup'
import { HERO_BUTTON_EXTRA } from '@/components/automate/hero-button'

/**
 * Any client whose install is a link: Claude and ChatGPT first, and since the
 * dot-field hero went to every /automate hub, the other deep-link clients
 * (Cursor, VS Code, Grok, Gemini, Perplexity...). A plain `deeplink` only
 * opens; a `deeplink-copy` also puts the server URL on the clipboard.
 */
export type ConnectCtaClient = string

/**
 * The connect action on a page for a link-installed client.
 *
 * With `listing`, as on the /automate pages, Claude and ChatGPT open
 * Antwork's official listing in the client's own directory
 * (`official-listings.ts`) in a new tab: the listing has its own button to
 * add Antwork, so there is nothing to copy, and the click is counted as
 * `official_listing_clicked`. ChatGPT's install entry is that listing anyway.
 *
 * Without it (`/socials/all-at-once`), Claude opens claude.ai's "Add custom
 * connector" dialog with Antwork's name and server URL filled in (#3185) and
 * the URL on the clipboard for where it opens empty, the same handoff the
 * in-app install panel does. The notes on phones below are about that link.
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
 *
 * A tap that leads nowhere is answered (#3034, `src/lib/handoff.ts`): the
 * label says "Opening…" at once, and if the page is still in front a moment
 * later a line under the button offers the same page in this tab and the link
 * to copy. ChatGPT's iOS app claims the listing's path as a universal link
 * too, so on an iPhone what a tap does there is iOS's choice, not this page's.
 */
export function ConnectCta({
  client,
  label,
  copiedLabel,
  surface,
  size = 'md',
  block = false,
  hero = false,
  page,
  look = 'button',
  listing = false,
}: {
  client: ConnectCtaClient
  label: string
  copiedLabel: string
  surface: string
  /**
   * The page's path, sent as `page` in `ai_connect_attempted`, for a button
   * outside the /automate pages, where `surface` alone does not say which page.
   */
  page?: string
  /**
   * Open the client's official listing (`official-listings.ts`) in a new tab
   * where it has one: Claude's install entry would open the custom connector
   * dialog and copy the server URL. The /automate pages set it.
   */
  listing?: boolean
  /** `link`: an underlined text link beside another button, same handoff and event. */
  look?: 'button' | 'link'
  size?: 'sm' | 'md' | 'lg'
  /** Full width, centred: the phone's sticky bar. */
  block?: boolean
  /**
   * The centred dot-field hero's button (`DotFieldHero`): larger, full width
   * on a phone, and an ink label, which is AA on flame where white is not.
   */
  hero?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const { phase, onTap } = useHandoff()
  const es = useLocale() === 'es'
  const meta = MCP_CLIENTS.find((c) => c.id === client)
  const app = client === 'chatgpt' ? 'ChatGPT' : client === 'claude-desktop' ? 'Claude' : meta?.name ?? 'Claude'
  const target = connectTarget(client, listing)
  // The official listing has its own button to add Antwork: nothing to paste.
  const toListing = target === officialListingUrl(client)
  // Only a deeplink-copy client has a URL to paste on the other side.
  const copies = !toListing && (client === 'claude-desktop' || meta?.install.kind === 'deeplink-copy')
  // On a phone ChatGPT's listing opens in this tab (#3034): there is nothing
  // on this page to come back and paste, and a same-tab link is the one
  // navigation no new-tab rule can swallow. Still a real anchor tap, so iOS
  // can hand it to the ChatGPT app. Claude keeps its new tab: its name and URL
  // to paste are on this page. Decided after mount, so the server HTML is the
  // same for everyone.
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    setPhone(typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
  }, [])
  // An app scheme (cursor://, vscode:) hands off to the desktop app, which a
  // new tab would only leave behind empty.
  const sameTab = (client === 'chatgpt' && phone) || !/^https?:/.test(target)

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    // Taps repeated while nothing happens are one attempt, not thirty.
    const counts = onTap(e)
    const where = page ? { surface, page } : { surface }
    if (counts && toListing) trackEvent(EVENTS.OFFICIAL_LISTING_CLICKED, { client, location: surface, ...(page ? { page } : {}) })
    if (!copies) {
      if (counts) trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client, method: 'deeplink', ...where })
      return
    }
    if (counts) trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client, method: 'deeplink-copy', ...where })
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
  const url = target
  // The tap is answered at once, so a slow handoff does not read as a dead button.
  const opening = phase === 'opening' && !copied ? (es ? `Abriendo ${app}…` : `Opening ${app}…`) : null
  return (
    <span className={cn('flex flex-col gap-2', block ? 'w-full' : hero ? 'w-full md:w-auto items-center' : 'self-start items-start')}>
      <a
        href={url}
        {...(sameTab ? {} : { target: '_blank' })}
        rel="noopener noreferrer"
        onClick={onClick}
        className={
          look === 'link'
            ? 'inline-flex items-center gap-1.5 text-[15px] font-semibold underline underline-offset-4 decoration-flame hover:text-flame'
            : raisedButtonClass(
                'primary',
                hero ? 'lg' : size,
                block ? 'w-full justify-center' : hero ? HERO_BUTTON_EXTRA : 'self-start'
              )
        }
      >
        {copied ? copiedLabel : opening ?? label}
        {copied ? (
          <Check aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
        ) : (
          <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
        )}
      </a>
      {phase === 'stalled' && <HandoffFallback url={url} app={app} className={block || hero ? 'text-center' : undefined} />}
    </span>
  )
}
