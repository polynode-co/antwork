'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, LifeBuoy, Send } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { reportClientFailure } from '@/lib/client-failure'
import { CONTACT_LIMITS } from '@/lib/contact-limits'
import { flatButtonClass } from '@/components/ui/flat-button'

/** `/api/contact` treats a faster submit as a bot (MIN_FILL_MS there), plus margin. */
const MIN_FILL_MS = 3_200

/**
 * Sends a signed-in person's note through `/api/contact` (type `support`),
 * with `details` appended under it. `openedAt` is when the box appeared:
 * the route answers `ok` to, and silently drops, anything sent inside its bot
 * window, so a quick Send waits it out instead. Resolves to whether it went.
 * Shared by this note and the Support page's message form.
 */
export async function sendSupportMessage({
  name,
  email,
  subject,
  note,
  details,
  openedAt,
}: {
  name: string
  email: string
  subject: string
  note: string
  details: string
  openedAt: number
}): Promise<boolean> {
  const message = [note.trim(), '---', details].filter(Boolean).join('\n\n').slice(0, CONTACT_LIMITS.message.max)
  const wait = MIN_FILL_MS - (Date.now() - openedAt)
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  const res = await fetch('/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: name.slice(0, CONTACT_LIMITS.name.max),
      email,
      subject: subject.slice(0, CONTACT_LIMITS.subject.max),
      message,
      type: 'support',
      elapsedMs: Date.now() - openedAt,
    }),
  })
  return res.ok
}

/**
 * "Contact support" on a failed post, sent from the modal itself.
 *
 * This was a `mailto:` link, and a `mailto:` does nothing at all in a browser
 * with no mail app registered, which is everyone on webmail: the link looked
 * live and went nowhere. The signed-in user's name and address are already
 * known, so the note goes through the same `/api/contact` route the public
 * contact page uses, with the post id, platform and error appended so nobody
 * has to copy them.
 */
export function SupportNote({
  name,
  email,
  subject,
  details,
  defaultOpen = false,
  inline = false,
  placeholder,
}: {
  name: string
  email: string
  subject: string
  /** Appended under the user's note: post id, platform, error. */
  details: string
  /** The workspace Support page shows the form straight away. */
  defaultOpen?: boolean
  /** The post details page: the box is on screen from the start, the note optional. */
  inline?: boolean
  placeholder?: string
}) {
  const t = useTranslations('posts.details')
  const [open, setOpen] = useState(defaultOpen || inline)
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  // The route drops anything submitted within 3s of the form appearing as a
  // bot; the clock starts when the box opens, as it does on the contact page.
  const openedAt = useRef(0)
  useEffect(() => {
    if (defaultOpen || inline) openedAt.current = Date.now()
  }, [defaultOpen, inline])

  if (state === 'sent') {
    return (
      <p className="flex items-center gap-1.5 font-sans text-[12.5px] font-semibold text-ok">
        <Check className="w-3.5 h-3.5" />
        {t('supportSent')}
      </p>
    )
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          openedAt.current = Date.now()
          setOpen(true)
        }}
        className="self-start flex items-center gap-1.5 font-sans text-[12.5px] font-semibold text-ink underline underline-offset-2 hover:text-flame"
      >
        <LifeBuoy className="w-3.5 h-3.5 text-flame" />
        {t('contactSupport')}
      </button>
    )
  }

  const send = async () => {
    setState('sending')
    try {
      const ok = await sendSupportMessage({ name, email, subject, note, details, openedAt: openedAt.current })
      setState(ok ? 'sent' : 'error')
    } catch (error) {
      // Literal scopes, not a prop: a scope is a fingerprint and must stay bounded.
      if (defaultOpen) reportClientFailure(error, 'workspace_support.message')
      else reportClientFailure(error, 'post_details.support_note')
      setState('error')
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={defaultOpen ? 5 : 3}
        autoFocus={!defaultOpen && !inline}
        maxLength={2000}
        placeholder={placeholder ?? t('supportPlaceholder')}
        className="w-full resize-none px-3 py-2.5 bg-white border border-rule rounded-[6px] font-sans text-[13px] leading-[1.45] text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink"
      />
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 [&>button]:justify-center">
        <span className="font-sans text-[12px] text-ink-muted truncate">{t('supportReplyTo', { email })}</span>
        <button
          type="button"
          onClick={send}
          disabled={state === 'sending' || (defaultOpen && !note.trim())}
          className={flatButtonClass(inline ? 'neutral' : 'primary')}
        >
          {!inline && <Send className="w-[13px] h-[13px]" />}
          {state === 'sending' ? t('supportSending') : t('supportSend')}
        </button>
      </div>
      {state === 'error' && <p className="font-sans text-[12px] text-danger">{t('supportFailed')}</p>}
    </div>
  )
}
