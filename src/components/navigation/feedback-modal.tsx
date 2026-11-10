'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Bug, Check, Lightbulb, Loader2, Send, X } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useAuth } from '@/components/auth/auth-context'
import { reportHandledError } from '@/lib/error-reporting'
import { FEATURE_REQUEST_LIMITS } from '@/lib/feature-request-limits'
import { cn } from '@/lib/utils'

export type FeedbackKind = 'feature' | 'issue'

/**
 * "Request feature" and "Report issue", opened from the sidebar foot (antwork.pen
 * "Feature request · sidebar + modal"; the issue form is the same modal with its
 * own copy). Either is emailed to Iker with the user as reply-to; nothing is
 * stored. A sent state replaces the form so the user sees it arrived.
 */
export function FeedbackModal({
  kind,
  open,
  onOpenChange,
  workspaceId,
}: {
  kind: FeedbackKind
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId?: string | null
}) {
  const ts = useTranslations('sidebar')
  const ns = kind === 'issue' ? 'issueReport' : 'featureRequest'
  const t = (key: string, values?: Record<string, string>) => ts(`${ns}.${key}`, values)
  const Icon = kind === 'issue' ? Bug : Lightbulb
  const { user } = useAuth()
  const [request, setRequest] = React.useState('')
  const [why, setWhy] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  const [sent, setSent] = React.useState(false)

  React.useEffect(() => {
    if (!open) return
    setSent(false)
  }, [open])

  const canSubmit = request.trim().length >= FEATURE_REQUEST_LIMITS.request.min && !submitting

  const close = () => {
    if (submitting) return
    onOpenChange(false)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canSubmit || !user) return
    setSubmitting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/user/feature-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ kind, request: request.trim(), why: why.trim(), workspaceId, page: window.location.pathname }),
      })
      if (response.status === 429) {
        toast.error(t('rateLimited'))
        return
      }
      if (!response.ok) throw new Error(`${kind} feedback failed: ${response.status}`)
      setRequest('')
      setWhy('')
      setSent(true)
    } catch (error) {
      reportHandledError(error, `feedback_modal.${kind}.send`)
      toast.error(t('failed'))
    } finally {
      setSubmitting(false)
    }
  }

  const header = (title: string, done: boolean) => (
    <div className="flex items-start gap-3.5 px-6 py-[19px] border-b-[1.5px] border-ink">
      <div
        className={cn(
          'w-10 h-10 shrink-0 flex items-center justify-center rounded-[4px] border-[1.5px] border-ink',
          done ? 'bg-emerald-50 text-emerald-700' : 'bg-flame-tint text-flame'
        )}
      >
        {done ? <Check className="w-[18px] h-[18px]" /> : <Icon className="w-[18px] h-[18px]" />}
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-[5px]">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#8C857D]">
          {t('eyebrow')}
        </span>
        <DialogTitle className="font-sans text-[21px] font-bold leading-tight text-ink">{title}</DialogTitle>
      </div>
      <button
        type="button"
        onClick={close}
        disabled={submitting}
        aria-label={t('close')}
        className="w-8 h-8 shrink-0 flex items-center justify-center bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] text-[#8C857D] hover:border-ink hover:text-ink transition-colors disabled:opacity-50"
      >
        <X className="w-[15px] h-[15px]" />
      </button>
    </div>
  )

  const secondaryButton =
    'px-[17px] py-[11px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50'
  const field =
    'w-full px-[13px] py-[11px] bg-paper border-[1.5px] rounded-[4px] font-sans text-[14px] leading-normal text-ink placeholder:text-ink-faint caret-flame resize-none focus:outline-none focus:border-ink disabled:opacity-50'

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent
        className={cn(
          'w-[520px] max-w-[calc(100vw-2rem)] sm:max-w-[520px] max-h-[90vh] overflow-y-auto',
          'p-0 gap-0 bg-paper border-[1.5px] border-ink rounded-[4px]',
          'shadow-[0_6px_0_0_theme(colors.lift)]',
          '[&>button]:hidden'
        )}
      >
        {sent ? (
          <div>
            {header(t('sentTitle'), true)}
            <DialogDescription className="p-6 font-sans text-[14px] leading-normal text-ink-soft">
              {t('sentBody')}
            </DialogDescription>
            <div className="flex justify-end px-6 py-4 bg-band border-t-[1.5px] border-ink">
              <button type="button" onClick={close} className={secondaryButton}>
                {t('done')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {header(t('title'), false)}
            <div className="flex flex-col gap-[18px] p-6">
              <DialogDescription className="font-sans text-[14px] leading-normal text-ink-soft">
                {t('intro')}
              </DialogDescription>
              <div className="flex flex-col gap-[7px]">
                <label htmlFor="feedback-what" className="font-sans text-[13px] font-semibold text-ink">
                  {t('whatLabel')}
                </label>
                <textarea
                  id="feedback-what"
                  value={request}
                  onChange={(e) => setRequest(e.target.value)}
                  disabled={submitting}
                  autoFocus
                  rows={4}
                  minLength={FEATURE_REQUEST_LIMITS.request.min}
                  maxLength={FEATURE_REQUEST_LIMITS.request.max}
                  placeholder={t('whatPlaceholder')}
                  className={cn(field, request ? 'border-ink' : 'border-[#D8D3C9]')}
                />
              </div>
              <div className="flex flex-col gap-[7px]">
                <div className="flex items-center justify-between">
                  <label htmlFor="feedback-why" className="font-sans text-[13px] font-semibold text-ink">
                    {t('whyLabel')}
                  </label>
                  <span className="font-sans text-[12px] text-ink-muted">{t('optional')}</span>
                </div>
                <textarea
                  id="feedback-why"
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                  disabled={submitting}
                  rows={2}
                  maxLength={FEATURE_REQUEST_LIMITS.why.max}
                  placeholder={t('whyPlaceholder')}
                  className={cn(field, why ? 'border-ink' : 'border-[#D8D3C9]')}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 bg-band border-t-[1.5px] border-ink">
              <span className="font-sans text-[12px] text-ink-muted truncate">
                {user?.email ? t('replyTo', { email: user.email }) : ''}
              </span>
              <div className="flex items-center gap-2.5">
                <button type="button" onClick={close} disabled={submitting} className={secondaryButton}>
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="flex items-center gap-2 px-[18px] py-[11px] bg-flame border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold text-white transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {t('submit')}
                </button>
              </div>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
