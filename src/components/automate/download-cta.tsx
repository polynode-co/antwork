'use client'

import { Download } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { HERO_BUTTON_EXTRA } from '@/components/automate/hero-button'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'

/**
 * The hero action for a client whose main path is a plugin file to upload
 * (Perplexity): one button that downloads it. Counts as a connect attempt,
 * like the copy and open buttons, with `method: 'plugin-download'`.
 */
export function DownloadCta({
  client,
  href,
  label,
  surface,
  block = false,
}: {
  client: string
  href: string
  label: string
  surface: string
  /** Full width, centred: the phone's sticky bar. */
  block?: boolean
}) {
  return (
    <a
      href={href}
      download
      onClick={() => trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: client, method: 'plugin-download', surface })}
      className={raisedButtonClass('primary', block ? 'md' : 'lg', block ? 'w-full justify-center' : HERO_BUTTON_EXTRA)}
    >
      {label}
      <Download aria-hidden="true" className="w-[17px] h-[17px]" strokeWidth={2.5} />
    </a>
  )
}
