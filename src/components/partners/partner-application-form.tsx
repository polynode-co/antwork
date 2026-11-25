'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, Loader2 } from 'lucide-react'
import { APPLICATION_LIMITS, type ApplicationField } from '@/lib/partners/application'

const EYEBROW = 'font-mono text-[10px] font-semibold tracking-[0.12em] text-[#8C857D] uppercase'
const FIELD =
  'w-full bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] px-[13px] py-[11px] ' +
  'font-sans text-[14px] text-ink placeholder:text-ink-muted transition-[border-color,box-shadow] ' +
  'focus:outline-none focus:border-ink focus:shadow-[0px_2px_0px_0px_theme(colors.lift)]'

const EMPTY = { name: '', email: '', link: '', audience: '', message: '' }

/**
 * The application form on /partners (#3401). It records the application and
 * notifies Iker (`/api/partners/apply`); nothing is approved automatically.
 * The same honeypot and fill time as the contact form.
 */
export function PartnerApplicationForm() {
  const t = useTranslations('partners.form')
  const locale = useLocale()
  const [form, setForm] = React.useState(EMPTY)
  const [company, setCompany] = React.useState('')
  const [status, setStatus] = React.useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = React.useState<string | null>(null)
  /** When the form mounted: the route refuses a submit that comes too soon after. */
  const mountedAt = React.useRef(0)
  React.useEffect(() => {
    mountedAt.current = Date.now()
  }, [])

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }))

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setStatus('sending')
    setError(null)
    try {
      const res = await fetch('/api/partners/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, company, locale, elapsedMs: Date.now() - mountedAt.current }),
      })
      if (res.ok) {
        setStatus('sent')
        return
      }
      if (res.status === 429) {
        setError(t('rateLimited'))
      } else {
        const field = await res
          .json()
          .then((b: { field?: string }) => b?.field)
          // error-reporting: log-only — a body that is not ours falls back to the generic message.
          .catch(() => undefined)
        setError(
          field && field in APPLICATION_LIMITS
            ? t(`errors.${field}`, { max: APPLICATION_LIMITS[field as ApplicationField].max })
            : t('error')
        )
      }
      setStatus('idle')
    } catch {
      // error-reporting: log-only — the visitor's network; the route reports its own failures.
      setError(t('error'))
      setStatus('idle')
    }
  }

  if (status === 'sent') {
    return (
      <div className="flex flex-col items-start gap-3 py-8" role="status">
        <div className="flex h-10 w-10 items-center justify-center rounded-[4px] bg-flame-tint">
          <Check className="h-5 w-5 text-flame" aria-hidden />
        </div>
        <h3 className="font-ibm-plex text-[22px] font-bold text-ink">{t('successTitle')}</h3>
        <p className="font-sans text-[15px] text-ink-soft">{t('successBody')}</p>
      </div>
    )
  }

  const field = (name: keyof typeof EMPTY, label: string, placeholder?: string, required = true) => (
    <label className="flex flex-col gap-1.5">
      <span className={EYEBROW}>{label}</span>
      {name === 'message' ? (
        <textarea
          name={name}
          value={form[name]}
          onChange={onChange}
          rows={4}
          maxLength={APPLICATION_LIMITS[name].max}
          className={FIELD}
        />
      ) : (
        <input
          name={name}
          type={name === 'email' ? 'email' : 'text'}
          value={form[name]}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          maxLength={APPLICATION_LIMITS[name].max}
          autoComplete={name === 'email' ? 'email' : name === 'name' ? 'name' : 'off'}
          className={FIELD}
        />
      )}
    </label>
  )

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {field('name', t('name'))}
        {field('email', t('email'))}
      </div>
      {field('link', t('link'), t('linkPlaceholder'))}
      {field('audience', t('audience'), t('audiencePlaceholder'))}
      {field('message', t('message'), undefined, false)}
      {/* Honeypot: off-screen, never filled by a person. */}
      <input
        type="text"
        name="company"
        value={company}
        onChange={(e) => setCompany(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        className="absolute left-[-9999px] h-0 w-0 opacity-0"
      />
      {error ? (
        <p role="alert" className="font-sans text-[13px] text-[#B42318]">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={status === 'sending'}
        className="inline-flex items-center justify-center gap-2 self-start rounded-[4px] bg-ink px-5 py-3 font-sans text-[14px] font-semibold text-paper disabled:opacity-60"
      >
        {status === 'sending' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {status === 'sending' ? t('sending') : t('submit')}
      </button>
    </form>
  )
}
