'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { useLocale } from 'next-intl'
import { CopyButton } from '@/components/docs/copy-button'
import { cn } from '@/lib/utils'
import { countsAsAttempt, opensInBackground, sameTabUrl, watchHandoff, type HandoffAttempt } from '@/lib/handoff'

// Why this exists, and what was found about the iPhone case: `src/lib/handoff.ts`.

export type HandoffPhase = 'idle' | 'opening' | 'stalled'

/**
 * The state of an "Open in <app>" link (`src/lib/handoff.ts`, #3034): `opening`
 * from the tap until the page leaves the foreground, `stalled` when it never
 * did. `onTap` goes on the anchor's `onClick`, never prevents the navigation,
 * and returns whether this tap is a new attempt to count.
 */
export function useHandoff(): { phase: HandoffPhase; onTap: (e: MouseEvent<HTMLElement>) => boolean } {
  const [phase, setPhase] = useState<HandoffPhase>('idle')
  const last = useRef<HandoffAttempt | null>(null)
  const cancel = useRef<(() => void) | null>(null)

  useEffect(() => () => cancel.current?.(), [])

  const onTap = useCallback((e: MouseEvent<HTMLElement>): boolean => {
    const now = Date.now()
    const counts = countsAsAttempt(last.current, now)
    last.current = { at: now, left: false }
    // A background tab leaves this page in front on purpose: nothing to watch.
    if (opensInBackground(e)) return counts
    // A watch already running keeps its deadline: someone tapping every second
    // must still reach the fallback, so a new tap never restarts the wait.
    if (cancel.current) return counts
    // Once the fallback is showing it stays; a further tap is still watched,
    // in case this one does hand off.
    setPhase((p) => (p === 'stalled' ? p : 'opening'))
    cancel.current = watchHandoff(
      { doc: document, win: window },
      {
        onLeft: () => {
          cancel.current = null
          if (last.current) last.current.left = true
          setPhase('idle')
        },
        onStalled: () => {
          cancel.current = null
          setPhase('stalled')
        },
      },
    )
    return counts
  }, [])

  return { phase, onTap }
}

const COPY = {
  en: {
    lead: (app: string) => `${app} didn't open?`,
    here: 'Open it in this tab',
    or: 'or',
    copy: 'copy the link',
    copied: 'Link copied',
  },
  es: {
    lead: (app: string) => `¿No se ha abierto ${app}?`,
    here: 'Ábrelo en esta pestaña',
    or: 'o',
    copy: 'copia el enlace',
    copied: 'Enlace copiado',
  },
} as const

/** The fallback's two actions: ink on paper, white on the sticky bar's dark state. */
const FALLBACK_LINK = 'text-ink group-data-[surface=dark]/bar:text-white'

/**
 * Shown once a handoff stalled: the same page in this tab, and the link to
 * copy. A plain same-tab anchor, so nothing the browser does with new tabs or
 * app links can stop it.
 */
export function HandoffFallback({ url, app, className }: { url: string; app: string; className?: string }) {
  const t = COPY[useLocale() === 'es' ? 'es' : 'en']
  return (
    // A span, because the /automate hero puts its action inside one. The
    // `group-data-[surface=dark]/bar` colours are for the phone's sticky bar
    // while it sits over the dark footer (`PhoneStickyBar`): ink on ink there.
    <span
      role="status"
      className={cn('block font-sans text-[12.5px] leading-[18px] text-ink-soft group-data-[surface=dark]/bar:text-white/75', className)}
    >
      {t.lead(app)}{' '}
      <a href={sameTabUrl(url)} className={cn('font-semibold underline underline-offset-2', FALLBACK_LINK)}>
        {t.here}
      </a>{' '}
      {t.or}{' '}
      <CopyButton value={url} label={t.copy} copiedLabel={t.copied} className={cn('align-baseline underline underline-offset-2', FALLBACK_LINK)} />
      .
    </span>
  )
}
