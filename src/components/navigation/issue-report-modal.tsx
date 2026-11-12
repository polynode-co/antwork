'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ArrowUpRight, BookOpen, Bug, Check, Loader2, Paperclip, Send, X } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useIsMobile } from '@/hooks/use-mobile'
import { flatButtonClass } from '@/components/ui/flat-button'
import {
  BracketEyebrow,
  ContextChip,
  MonoCaption,
  PlatformMark,
  TitleIcon,
  fieldClass,
  pageSegment,
  platformName,
  sendFeedback,
  sentStamp,
} from '@/components/support/help-bits'
import { reportHandledError } from '@/lib/error-reporting'
import { FEATURE_REQUEST_LIMITS } from '@/lib/feature-request-limits'
import { accountDisplayName, brokenAccounts } from '@/lib/support/broken-accounts'
import { cn } from '@/lib/utils'
import type { SocialAccount } from '@/types/database'

/**
 * "Report issue", from the sidebar foot, the More sheet and Support (antwork.pen
 * WrKQk; jODOl once sent; veltD, a bottom sheet, on a phone). Emailed to Iker
 * with the person as reply-to and the page they were on; nothing is stored.
 *
 * An account that needs reconnecting is an "it didn't post" the person can fix
 * themselves, so when one does the form says so first, with the fix, before anyone types.
 * Request a feature is its own modal (`request-feature-modal.tsx`), so ideas
 * do not queue behind bugs.
 */
export function IssueReportModal({
  open,
  onOpenChange,
  workspaceId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId?: string | null
}) {
  const isMobile = useIsMobile()
  const t = useTranslations('sidebar.issueReport')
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
          <SheetDescription className="sr-only">{t('intro')}</SheetDescription>
          <IssueReportBody compact workspaceId={workspaceId} onClose={close} onBusy={setBusy} busy={busy} />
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
        <IssueReportBody workspaceId={workspaceId} onClose={close} onBusy={setBusy} busy={busy} />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted only while open, so its account read happens only then. Exported for its render test. */
export function IssueReportBody({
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
  const t = useTranslations('sidebar.issueReport')
  const locale = useLocale()
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const { allAccounts } = useSocialAccounts()
  const broken = brokenAccounts(allAccounts)
  const base = `/workspace/${workspaceId ?? currentWorkspace?.id ?? ''}`

  const [request, setRequest] = React.useState('')
  const [why, setWhy] = React.useState('')
  const [sent, setSent] = React.useState<{ text: string; at: Date } | null>(null)
  const [path] = React.useState(() => (typeof window === 'undefined' ? '' : window.location.pathname))
  const page = pageSegment(path)
  const workspaceName = currentWorkspace?.name ?? ''
  const email = user?.email ?? ''

  const canSubmit = request.trim().length >= FEATURE_REQUEST_LIMITS.request.min && !busy

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canSubmit || !user) return
    onBusy(true)
    try {
      const result = await sendFeedback(user, { kind: 'issue', request: request.trim(), why: why.trim(), workspaceId })
      if (result === 'rate_limited') {
        toast.error(t('rateLimited'))
        return
      }
      setSent({ text: request.trim(), at: new Date() })
      setRequest('')
      setWhy('')
    } catch (error) {
      reportHandledError(error, 'feedback_modal.issue.send')
      toast.error(t('failed'))
    } finally {
      onBusy(false)
    }
  }

  const Title = compact ? SheetTitle : DialogTitle
  const Description = compact ? 'p' : DialogDescription

  const header = (done: boolean) => (
    <div className={cn('flex items-start gap-3', compact ? 'px-4 pt-2 pb-3' : 'px-5 py-4 border-b border-rule')}>
      {!compact && <TitleIcon done={done}>{done ? <Check className="w-4 h-4" /> : <Bug className="w-4 h-4" />}</TitleIcon>}
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <BracketEyebrow>{done ? t('sentEyebrow') : t('eyebrow')}</BracketEyebrow>
        <Title className="font-ibm-plex font-light text-[22px] leading-[1.15] tracking-[-0.01em] text-ink">
          {done ? t('sentTitle') : t('title')}
        </Title>
      </div>
      <button
        type="button"
        onClick={onClose}
        disabled={busy}
        aria-label={t('close')}
        className="w-8 h-8 shrink-0 flex items-center justify-center bg-white border border-rule rounded-[6px] text-ink-muted hover:border-ink hover:text-ink transition-colors disabled:opacity-50"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )

  if (sent) {
    return (
      <div>
        {header(true)}
        <div className={cn('flex flex-col gap-3.5', compact ? 'px-4 pb-4' : 'p-5')}>
          <Description className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">
            {t('sentBody', { email })}
          </Description>
          <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-rule bg-band/60">
              <MonoCaption>{t('gotTitle')}</MonoCaption>
              <MonoCaption>{sentStamp(sent.at, locale)}</MonoCaption>
            </div>
            <p className="px-3 py-2.5 font-sans text-[13.5px] leading-[1.55] text-ink whitespace-pre-wrap break-words">
              {sent.text}
            </p>
            <div className="flex items-center gap-2 px-3 py-2 border-t border-rule">
              <Paperclip className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden />
              <span className="font-mono text-[11px] text-ink-soft truncate">
                {[page && t('pageLabel', { page }), workspaceName].filter(Boolean).join(' · ')}
              </span>
            </div>
          </div>
          <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
            <div className="px-3 py-2 border-b border-rule bg-band/60">
              <MonoCaption>{t('waitTitle')}</MonoCaption>
            </div>
            {broken.length > 0 && (
              <div className="flex items-center gap-2.5 px-3 py-2 border-b border-rule">
                <PlatformMark platform={broken[0].platform} />
                <span className="flex-1 min-w-0 font-sans text-[13px] text-ink">{broken.length === 1
                    ? t('waitReconnectOne', { platform: platformName(broken[0].platform), name: accountDisplayName(broken[0]) })
                    : t('waitReconnectMany', { count: broken.length })}</span>
                <Link href={`${base}/connections` as never} onClick={onClose} className={flatButtonClass('neutral', 'xs')}>
                  {t('reconnect')}
                </Link>
              </div>
            )}
            <Link
              href="/docs/mcp/troubleshooting"
              target="_blank"
              className="group flex items-center gap-2.5 px-3 py-2.5 hover:bg-band transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden />
              <span className="flex-1 min-w-0 font-sans text-[13px] text-ink">{t('waitDocs')}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-ink-muted group-hover:text-ink" aria-hidden />
            </Link>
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
            {t('done')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={submit}>
      {header(false)}
      <div className={cn('flex flex-col', compact ? 'gap-3 px-4 pb-4' : 'gap-4 p-5')}>
        {!compact && (
          <Description className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">{t('intro')}</Description>
        )}
        {!compact && broken.length > 0 && <ReconnectHint broken={broken} href={`${base}/connections`} onGo={onClose} />}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="issue-what" className={cn('font-sans text-[13px] font-semibold text-ink', compact && 'sr-only')}>
            {t('whatLabel')}
          </label>
          <textarea
            id="issue-what"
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
        {compact ? (
          <input
            aria-label={t('whyLabel')}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            disabled={busy}
            maxLength={FEATURE_REQUEST_LIMITS.why.max}
            placeholder={t('whyInline')}
            className={cn(fieldClass, 'h-11', why && 'border-ink')}
          />
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="issue-why" className="font-sans text-[13px] font-semibold text-ink">
                {t('whyLabel')}
              </label>
              <MonoCaption>{t('optional')}</MonoCaption>
            </div>
            <textarea
              id="issue-why"
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              disabled={busy}
              rows={2}
              maxLength={FEATURE_REQUEST_LIMITS.why.max}
              placeholder={t('whyPlaceholder')}
              className={cn(fieldClass, why && 'border-ink')}
            />
          </div>
        )}
        {compact ? (
          <div className="flex flex-col gap-1.5">
            <MonoCaption>{t('attachedTitle')}</MonoCaption>
            <div className="flex flex-wrap gap-1.5">
              {page && <ContextChip>{t('pageLabel', { page })}</ContextChip>}
              {workspaceName && <ContextChip>{workspaceName}</ContextChip>}
            </div>
          </div>
        ) : (
          <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
            <div className="px-3 py-2 border-b border-rule bg-band/60">
              <MonoCaption>{t('attachedTitle')}</MonoCaption>
            </div>
            <dl>
              {[
                { key: t('attachedPage'), value: path },
                { key: t('attachedWorkspace'), value: workspaceName },
              ]
                .filter((r) => r.value)
                .map((r) => (
                  <div key={r.key} className="flex items-center gap-3 px-3 py-2 border-b border-rule last:border-b-0">
                    <dt className="w-[120px] shrink-0">
                      <MonoCaption>{r.key}</MonoCaption>
                    </dt>
                    <dd className="flex-1 min-w-0 font-mono text-[12px] text-ink truncate">{r.value}</dd>
                  </div>
                ))}
            </dl>
          </div>
        )}
        {compact && email && <p className="font-sans text-[12px] text-ink-muted">{t('replyTo', { email })}</p>}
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
          <span className="font-sans text-[12px] text-ink-muted truncate">{email ? t('replyTo', { email }) : ''}</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={busy} className={flatButtonClass()}>
              {t('cancel')}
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

function ReconnectHint({ broken, href, onGo }: { broken: SocialAccount[]; href: string; onGo: () => void }) {
  const t = useTranslations('sidebar.issueReport')
  return (
    <div className="flex items-center gap-3 px-3 py-2.5 bg-[#FDF3EF] border border-flame/25 rounded-[6px]">
      <PlatformMark platform={broken[0].platform} size={16} />
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <p className="font-sans text-[13px] font-semibold text-ink">
          {broken.length === 1
            ? t('reconnectOne', { platform: platformName(broken[0].platform), name: accountDisplayName(broken[0]) })
            : t('reconnectMany', { count: broken.length })}
        </p>
        <p className="font-sans text-[12px] leading-[1.45] text-ink-soft">{t('reconnectDetail')}</p>
      </div>
      <Link href={href as never} onClick={onGo} className={flatButtonClass()}>
        {t('reconnect')}
      </Link>
    </div>
  )
}
