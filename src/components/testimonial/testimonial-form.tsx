'use client'

import React, { useState } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { toast } from 'sonner'
import { ArrowRight, Check, Loader2, Star } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { PageShell, PageHeader } from '@/components/ui/app-page'
import { Panel, IconTile, inputClass, labelClass } from '@/components/ui/app-surface'
import { RaisedButton, raisedClass } from '@/components/ui/raised-button'
import { TESTIMONIAL_LIMITS } from '@/lib/testimonial-limits'

/**
 * Per-field rejection copy, keyed by the `field` the route names.
 *
 * The limits come from the shared module, so the number someone is told is by
 * construction the number the route enforces.
 */
const FIELD_ERRORS = {
  name: { key: 'errors.name', values: { max: TESTIMONIAL_LIMITS.name.max } },
  role: { key: 'errors.role', values: { max: TESTIMONIAL_LIMITS.role.max } },
  company: { key: 'errors.company', values: { max: TESTIMONIAL_LIMITS.company.max } },
  linkUrl: { key: 'errors.linkUrl', values: { max: TESTIMONIAL_LIMITS.linkUrl.max } },
  text: { key: 'errors.text', values: { min: TESTIMONIAL_LIMITS.text.min } },
  rating: { key: 'errors.rating', values: {} },
} as const

type FieldKey = keyof typeof FIELD_ERRORS

export function TestimonialForm() {
  const t = useTranslations('testimonialForm')
  const locale = useLocale()
  const { user, userProfile } = useAuth()
  const { currentWorkspace } = useWorkspace()

  // Prefilled, not fixed. The profile name is a sign-in artefact and is often
  // not what someone wants under their own words on a public page.
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [company, setCompany] = useState('')
  const [text, setText] = useState('')
  const [rating, setRating] = useState(5)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const defaultName = userProfile?.displayName || user?.displayName || ''
  const defaultCompany = currentWorkspace?.name || ''
  const effectiveName = name || defaultName
  const effectiveCompany = company || defaultCompany

  /**
   * Where "go to app" lands. This page carries no sidebar and no header - it is
   * reached from a link in an email, not from navigation - so without this it
   * is a dead end in both states.
   *
   * `/home` rather than a hardcoded dashboard when no workspace is resolved
   * yet: it is the app's own redirect-only route and already knows how to pick
   * one.
   */
  const appHref = currentWorkspace ? `/workspace/${currentWorkspace.id}/dashboard` : '/home'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    setIsSubmitting(true)
    try {
      const token = await user.getIdToken()
      const res = await fetch('/api/testimonials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: effectiveName,
          role,
          company: effectiveCompany,
          text,
          rating,
          locale,
        }),
      })

      if (!res.ok) {
        if (res.status === 429) {
          toast.error(t('rateLimited'))
          return
        }
        const field = await res
          .json()
          .then((b: { field?: string }) => b?.field)
          // error-reporting: log-only — the 400 body is ours and is always
          // JSON, but a proxy or an interstitial can return something else.
          .catch(() => undefined)
        const known = field && field in FIELD_ERRORS ? FIELD_ERRORS[field as FieldKey] : null
        toast.error(known ? t(known.key, known.values) : t('error'))
        return
      }

      setSubmitted(true)
      toast.success(t('success'))
    } catch {
      // error-reporting: log-only — a dropped connection or an offline tab,
      // which is the visitor's network and not a defect here.
      toast.error(t('error'))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <PageShell>
        <Panel className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <IconTile icon={Check} />
          <h1 className="font-sans text-[15px] font-semibold text-ink">{t('thanksTitle')}</h1>
          <p className="font-sans text-[13px] leading-[1.55] text-ink-muted max-w-sm">
            {t('thanksBody')}
          </p>
          <Link
            href={appHref}
            className={`mt-1 ${raisedClass('primary', 'gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold')}`}
          >
            {t('goToApp')}
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </Link>
        </Panel>
      </PageShell>
    )
  }

  return (
    <PageShell className="max-w-[720px]">
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        description={t('intro')}
        actions={
          <Link
            href={appHref}
            className="font-sans text-[13px] text-ink-muted hover:text-ink transition-colors"
          >
            {t('goToApp')}
          </Link>
        }
      />

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <Panel className="flex flex-col gap-5 p-5">
          <div className="flex flex-col gap-2">
            <label className={labelClass} htmlFor="text">
              {t('fields.text')}
            </label>
            <textarea
              id="text"
              name="text"
              required
              rows={6}
              minLength={TESTIMONIAL_LIMITS.text.min}
              maxLength={TESTIMONIAL_LIMITS.text.max}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('placeholders.text')}
              className={`${inputClass} resize-y leading-[1.6]`}
            />
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-sans text-[12px] text-ink-muted">
                {t('hints.text', { min: TESTIMONIAL_LIMITS.text.min })}
              </p>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums shrink-0">
                {text.length}/{TESTIMONIAL_LIMITS.text.max}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className={labelClass}>{t('fields.rating')}</span>
            <div className="flex gap-1" role="radiogroup" aria-label={t('fields.rating')}>
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={rating === value}
                  aria-label={t('ratingOf', { value })}
                  onClick={() => setRating(value)}
                  className="p-1 -m-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
                >
                  <Star
                    className={
                      value <= rating ? 'w-5 h-5 text-flame fill-flame' : 'w-5 h-5 text-[#D6D2CA]'
                    }
                    strokeWidth={2}
                  />
                </button>
              ))}
            </div>
          </div>
        </Panel>

        <Panel className="flex flex-col gap-5 p-5">
          <p className="font-sans text-[12.5px] leading-[1.55] text-ink-muted">
            {t('attribution.intro')}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <label className={labelClass} htmlFor="name">
                {t('fields.name')}
              </label>
              <input
                id="name"
                name="name"
                type="text"
                required
                maxLength={TESTIMONIAL_LIMITS.name.max}
                value={effectiveName}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-2">
              <label className={labelClass} htmlFor="company">
                {t('fields.company')}
              </label>
              <input
                id="company"
                name="company"
                type="text"
                maxLength={TESTIMONIAL_LIMITS.company.max}
                value={effectiveCompany}
                onChange={(e) => setCompany(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <label className={labelClass} htmlFor="role">
                {t('fields.role')}
              </label>
              <input
                id="role"
                name="role"
                type="text"
                maxLength={TESTIMONIAL_LIMITS.role.max}
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder={t('placeholders.role')}
                className={inputClass}
              />
            </div>
          </div>
        </Panel>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <p className="font-sans text-[12.5px] leading-[1.55] text-ink-muted max-w-[46ch]">
            {t('consent')}
          </p>
          <RaisedButton
            type="submit"
            variant="primary"
            disabled={isSubmitting || !user}
            className="gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold shrink-0"
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {t('submit')}
          </RaisedButton>
        </div>
      </form>
    </PageShell>
  )
}
