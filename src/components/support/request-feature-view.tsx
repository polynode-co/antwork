'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, ArrowUpRight, Check, Loader2, Plus, Send, Sparkles } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { BracketEyebrow, MonoCaption, TitleIcon, fieldClass, sendFeedback } from '@/components/support/help-bits'
import { reportHandledError } from '@/lib/error-reporting'
import { FEATURE_REQUEST_LIMITS } from '@/lib/feature-request-limits'
import { SUPPORT_EMAIL } from '@/lib/support/contact'
import { cn } from '@/lib/utils'

export interface ShippedItem {
  slug: string
  date: string
  title: string
}

/**
 * The Request a feature page's client side: the form, its sent state, and the
 * changelog column the server page hands in. A request is emailed to Iker with
 * the workspace attached and nothing is stored, so there is no "Your requests"
 * list (the design's proposal for one needs a requests collection).
 */
export function RequestFeatureView({ shipped }: { shipped: ShippedItem[] }) {
  const t = useTranslations('requestFeaturePage')
  const locale = useLocale()
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user } = useAuth()
  const email = user?.email ?? ''

  const [request, setRequest] = React.useState('')
  const [why, setWhy] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [sent, setSent] = React.useState<string | null>(null)
  const canSubmit = request.trim().length >= FEATURE_REQUEST_LIMITS.request.min && !busy

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canSubmit || !user) return
    setBusy(true)
    try {
      const result = await sendFeedback(user, { kind: 'feature', request: request.trim(), why: why.trim(), workspaceId })
      if (result === 'rate_limited') {
        toast.error(t('rateLimited'))
        return
      }
      setSent(request.trim())
      setRequest('')
      setWhy('')
    } catch (error) {
      reportHandledError(error, 'feedback_modal.feature.send')
      toast.error(t('failed'))
    } finally {
      setBusy(false)
    }
  }

  const shortDate = (date: string) =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
      .format(new Date(`${date}T00:00:00Z`))
      .replace('.', '')

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <header className="px-4 sm:px-6 md:px-7 pt-6 md:pt-8 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">{t('title')}</h1>
            <p className="font-sans text-[13px] text-ink-soft">{t('lede')}</p>
          </div>
          <Link href="/changelog" target="_blank" className={flatButtonClass()}>
            <Sparkles className="w-3.5 h-3.5" />
            {t('shippedLately')}
            <ArrowUpRight className="w-3.5 h-3.5 text-ink-muted" />
          </Link>
        </header>

        <div className="px-4 sm:px-6 md:px-7 py-6 grid gap-7 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
          {sent !== null ? (
            <section aria-live="polite" className="bg-white border border-rule rounded-[6px] overflow-hidden">
              <div className="flex flex-col gap-3 p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <TitleIcon done>
                    <Check className="w-4 h-4" />
                  </TitleIcon>
                  <div className="flex flex-col gap-1">
                    <BracketEyebrow>{t('sentEyebrow')}</BracketEyebrow>
                    <h2 className="font-ibm-plex font-light text-[22px] leading-[1.15] text-ink">{t('sentTitle')}</h2>
                  </div>
                </div>
                <p className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">{t('sentBody', { email })}</p>
                <p className="px-3 py-2.5 bg-band/60 border border-rule rounded-[6px] font-sans text-[13.5px] leading-[1.55] text-ink whitespace-pre-wrap break-words">
                  {sent}
                </p>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-t border-rule bg-band/50">
                <span className="font-sans text-[12.5px] text-ink-muted">{t('anotherLead')}</span>
                <button type="button" onClick={() => setSent(null)} className={flatButtonClass()}>
                  <Plus className="w-3.5 h-3.5" />
                  {t('another')}
                </button>
              </div>
            </section>
          ) : (
            <form onSubmit={submit} className="bg-white border border-rule rounded-[6px] overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-rule bg-band/60">
                <MonoCaption>{t('formEyebrow')}</MonoCaption>
                <MonoCaption className="hidden sm:inline-flex items-center gap-1">
                  <ArrowRight className="w-3 h-3" aria-hidden />
                  {SUPPORT_EMAIL}
                </MonoCaption>
              </div>
              <div className="flex flex-col gap-4 p-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="feature-what" className="font-sans text-[13px] font-semibold text-ink">
                    {t('whatLabel')}
                  </label>
                  <textarea
                    id="feature-what"
                    value={request}
                    onChange={(e) => setRequest(e.target.value)}
                    disabled={busy}
                    rows={4}
                    minLength={FEATURE_REQUEST_LIMITS.request.min}
                    maxLength={FEATURE_REQUEST_LIMITS.request.max}
                    placeholder={t('whatPlaceholder')}
                    className={cn(fieldClass, request && 'border-ink')}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="feature-why" className="font-sans text-[13px] font-semibold text-ink">
                      {t('whyLabel')}
                    </label>
                    <MonoCaption>{t('optional')}</MonoCaption>
                  </div>
                  <textarea
                    id="feature-why"
                    value={why}
                    onChange={(e) => setWhy(e.target.value)}
                    disabled={busy}
                    rows={2}
                    maxLength={FEATURE_REQUEST_LIMITS.why.max}
                    placeholder={t('whyPlaceholder')}
                    className={cn(fieldClass, why && 'border-ink')}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-rule bg-band/50">
                <span className="font-sans text-[12.5px] text-ink-muted">{email ? t('replyTo', { email }) : ''}</span>
                <button type="submit" disabled={!canSubmit} className={flatButtonClass('primary')}>
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  {t('submit')}
                </button>
              </div>
            </form>
          )}

          <aside className="flex flex-col gap-6">
            {shipped.length > 0 && (
              <section aria-labelledby="recently-shipped" className="flex flex-col gap-2.5">
                <div className="flex items-baseline gap-2.5">
                  <h2 id="recently-shipped" className="font-sans text-[14px] font-semibold text-ink">
                    {t('recentTitle')}
                  </h2>
                  <MonoCaption>{t('recentEyebrow')}</MonoCaption>
                </div>
                <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
                  <ul>
                    {shipped.map((item) => (
                      <li key={item.slug} className="border-b border-rule">
                        <Link
                          href={`/changelog#${item.slug}` as never}
                          target="_blank"
                          className="group flex items-center gap-3 px-3.5 py-2.5 hover:bg-band transition-colors"
                        >
                          <span className="w-[52px] shrink-0 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted">
                            {shortDate(item.date)}
                          </span>
                          <span className="flex-1 min-w-0 font-sans text-[13px] leading-[1.35] text-ink">{item.title}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-ink-muted group-hover:text-ink" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/changelog"
                    target="_blank"
                    className="block px-3.5 py-2.5 font-sans text-[13px] font-medium text-flame hover:underline underline-offset-2"
                  >
                    {t('fullChangelog')}
                  </Link>
                </div>
              </section>
            )}
            <section className="flex flex-col gap-2">
              <MonoCaption>{t('howTitle')}</MonoCaption>
              <p className="font-sans text-[13px] leading-[1.6] text-ink-soft">{t('howBody')}</p>
            </section>
          </aside>
        </div>
      </div>
    </PageShell>
  )
}
