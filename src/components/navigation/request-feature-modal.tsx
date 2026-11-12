'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ArrowUpRight, Check, Lightbulb, Loader2, Send, X } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useAuth } from '@/components/auth/auth-context'
import { useIsMobile } from '@/hooks/use-mobile'
import { flatButtonClass } from '@/components/ui/flat-button'
import { BracketEyebrow, MonoCaption, TitleIcon, fieldClass, sendFeedback, sentStamp } from '@/components/support/help-bits'
import { reportHandledError } from '@/lib/error-reporting'
import { FEATURE_REQUEST_LIMITS } from '@/lib/feature-request-limits'
import { cn } from '@/lib/utils'

/**
 * "Request a feature", from the sidebar foot, the More sheet and Support. The
 * same modal as Report issue (a bottom sheet on a phone), so asking for
 * something never takes the person away from where they are. Emailed to Iker
 * with the workspace attached; nothing is stored.
 */
export function RequestFeatureModal({
  open,
  onOpenChange,
  workspaceId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId?: string | null
}) {
  const isMobile = useIsMobile()
  const t = useTranslations('requestFeaturePage')
  const [busy, setBusy] = React.useState(false)
  const close = () => {
    if (!busy) onOpenChange(false)
  }

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
        <SheetContent
          side="bottom"
          className="p-0 gap-0 max-h-[92vh] overflow-y-auto bg-paper border-t border-rule rounded-t-[16px] [&>button]:hidden"
        >
          <div className="flex justify-center pt-2.5 pb-1">
            <span className="w-10 h-[5px] rounded-full bg-rule-strong" aria-hidden />
          </div>
          <SheetDescription className="sr-only">{t('lede')}</SheetDescription>
          <RequestFeatureBody compact workspaceId={workspaceId} onClose={close} onBusy={setBusy} busy={busy} />
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent
        className={cn(
          'w-[580px] max-w-[calc(100vw-2rem)] sm:max-w-[580px] max-h-[90vh] overflow-y-auto',
          'p-0 gap-0 bg-paper border border-rule rounded-[8px] shadow-[0_24px_60px_-20px_rgba(20,20,20,0.35)]',
          '[&>button]:hidden',
        )}
      >
        <RequestFeatureBody workspaceId={workspaceId} onClose={close} onBusy={setBusy} busy={busy} />
      </DialogContent>
    </Dialog>
  )
}

/** Exported for its render test. */
export function RequestFeatureBody({
  compact = false,
  workspaceId,
  onClose,
  busy,
  onBusy,
}: {
  compact?: boolean
  workspaceId?: string | null
  onClose: () => void
  busy: boolean
  onBusy: (busy: boolean) => void
}) {
  const t = useTranslations('requestFeaturePage')
  const tr = useTranslations('sidebar.issueReport')
  const locale = useLocale()
  const { user } = useAuth()
  const email = user?.email ?? ''

  const [request, setRequest] = React.useState('')
  const [why, setWhy] = React.useState('')
  const [sent, setSent] = React.useState<{ text: string; at: Date } | null>(null)
  const canSubmit = request.trim().length >= FEATURE_REQUEST_LIMITS.request.min && !busy

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canSubmit || !user) return
    onBusy(true)
    try {
      const result = await sendFeedback(user, { kind: 'feature', request: request.trim(), why: why.trim(), workspaceId })
      if (result === 'rate_limited') {
        toast.error(t('rateLimited'))
        return
      }
      setSent({ text: request.trim(), at: new Date() })
      setRequest('')
      setWhy('')
    } catch (error) {
      reportHandledError(error, 'feedback_modal.feature.send')
      toast.error(t('failed'))
    } finally {
      onBusy(false)
    }
  }

  const Title = compact ? SheetTitle : DialogTitle
  const Description = compact ? 'p' : DialogDescription

  const header = (done: boolean) => (
    <div className={cn('flex items-start gap-3', compact ? 'px-4 pt-2 pb-3' : 'px-5 py-4 border-b border-rule')}>
      {!compact && (
        <TitleIcon done={done}>{done ? <Check className="w-4 h-4" /> : <Lightbulb className="w-4 h-4" />}</TitleIcon>
      )}
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <BracketEyebrow>{done ? t('sentEyebrow') : t('formEyebrow')}</BracketEyebrow>
        <Title className="font-ibm-plex font-light text-[22px] leading-[1.15] tracking-[-0.01em] text-ink">
          {done ? t('sentTitle') : t('title')}
        </Title>
      </div>
      <button
        type="button"
        onClick={onClose}
        disabled={busy}
        aria-label={tr('close')}
        className="w-8 h-8 shrink-0 flex items-center justify-center bg-white border border-rule rounded-[6px] text-ink-muted hover:border-ink hover:text-ink transition-colors disabled:opacity-50"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )

  const changelog = (
    <Link
      href="/changelog"
      target="_blank"
      className="inline-flex items-center gap-1 font-sans text-[12px] text-ink-muted underline underline-offset-2 hover:text-ink"
    >
      {t('shippedLately')}
      <ArrowUpRight className="w-3 h-3" aria-hidden />
    </Link>
  )

  if (sent) {
    return (
      <div>
        {header(true)}
        <div className={cn('flex flex-col gap-3.5', compact ? 'px-4 pb-4' : 'p-5')}>
          <Description className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">{t('sentBody', { email })}</Description>
          <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-rule bg-band/60">
              <MonoCaption>{tr('gotTitle')}</MonoCaption>
              <MonoCaption>{sentStamp(sent.at, locale)}</MonoCaption>
            </div>
            <p className="px-3 py-2.5 font-sans text-[13.5px] leading-[1.55] text-ink whitespace-pre-wrap break-words">
              {sent.text}
            </p>
          </div>
        </div>
        <div
          className={cn(
            'flex items-center justify-between gap-3 border-t border-rule bg-band/50',
            compact ? 'px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]' : 'px-5 py-3',
          )}
        >
          <span className="font-sans text-[12px] text-ink-muted">
            {t('anotherLead')}{' '}
            <button type="button" onClick={() => setSent(null)} className="underline underline-offset-2 hover:text-ink">
              {t('another')}
            </button>
          </span>
          <button type="button" onClick={onClose} className={flatButtonClass()}>
            {tr('done')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={submit}>
      {header(false)}
      <div className={cn('flex flex-col', compact ? 'gap-3 px-4 pb-4' : 'gap-4 p-5')}>
        <Description className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">{t('lede')}</Description>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="feature-what" className="font-sans text-[13px] font-semibold text-ink">
            {t('whatLabel')}
          </label>
          <textarea
            id="feature-what"
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            disabled={busy}
            autoFocus={!compact}
            rows={compact ? 4 : 3}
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
        {compact && (
          <div className="flex flex-col gap-1">
            {email && <p className="font-sans text-[12px] text-ink-muted">{t('replyTo', { email })}</p>}
            {changelog}
          </div>
        )}
      </div>
      {compact ? (
        <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button type="submit" disabled={!canSubmit} className={flatButtonClass('primary', 'sm', 'w-full h-11 text-[14px]')}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {t('submit')}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-rule bg-band/50">
          <div className="min-w-0 flex flex-col gap-0.5">
            {email && <span className="font-sans text-[12px] text-ink-muted truncate">{t('replyTo', { email })}</span>}
            {changelog}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={busy} className={flatButtonClass()}>
              {tr('cancel')}
            </button>
            <button type="submit" disabled={!canSubmit} className={flatButtonClass('primary')}>
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {t('submit')}
            </button>
          </div>
        </div>
      )}
    </form>
  )
}
