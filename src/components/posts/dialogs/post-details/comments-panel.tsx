'use client'

import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Heart, RefreshCw } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { User } from 'firebase/auth'
import { cn } from '@/lib/utils'
import { reportClientFailure } from '@/lib/client-failure'
import { FIELD_LABEL, META_TEXT } from '@/components/ui/text-styles'
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'
import { weightedLength } from '@/lib/platforms/common/weighted-count'
import type { Comment } from '@/lib/comments/types'
import { Link } from '@/i18n/routing'
import { useBillingHref } from '@/hooks/use-billing-href'
import { primaryButtonClass, secondaryButtonClass } from './failure-banner'

/**
 * The comments people left on a published post, read live from the network,
 * with a reply box per comment and one for the post where the network takes
 * them. Nothing is stored: each open reads `GET /api/posts/[id]/comments`,
 * which `src/lib/comments/service.ts` answers for the web, MCP and the API.
 *
 * Which networks do what is the registry's (`src/lib/comments/registry.ts`);
 * this only words its refusal codes.
 */

type Reason = 'coming_soon' | 'no_comments_api' | 'linkedin_personal' | 'discord_webhook' | 'telegram_bot' | 'youtube_comments_scope'
const REASONS: readonly Reason[] = ['coming_soon', 'no_comments_api', 'linkedin_personal', 'discord_webhook', 'telegram_bot', 'youtube_comments_scope']

interface ReplyAbility {
  allowed: boolean
  topLevel: boolean
  reason?: string
}

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'unsupported'; reason: Reason }
  | { kind: 'reconnect' }
  | { kind: 'upgrade' }
  | { kind: 'hidden' }
  | { kind: 'ready'; comments: Comment[]; nextCursor: string | null; reply: ReplyAbility; olderThanSearchWindow: boolean }

const asReason = (r: unknown): Reason => (REASONS.includes(r as Reason) ? (r as Reason) : 'no_comments_api')

const textareaClass =
  'w-full min-h-[64px] resize-y px-2.5 py-2 bg-paper border-[1.5px] border-rule rounded-[4px] font-sans text-[13px] leading-[1.45] text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink'

export function CommentsPanel({
  postId,
  platform,
  platformName,
  accountName,
  user,
  onReconnect,
}: {
  postId: string
  platform: string
  platformName: string
  accountName: string | null
  user: User | null
  onReconnect: () => void
}) {
  const t = useTranslations('posts.details.comments')
  const upgradeHref = useBillingHref()
  const locale = useLocale()
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [loadingMore, setLoadingMore] = useState(false)

  const read = useCallback(
    async (cursor: string | null) => {
      if (!user) return null
      const token = await user.getIdToken()
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
      const res = await fetch(`/api/posts/${postId}/comments${query}`, { headers: { Authorization: `Bearer ${token}` } })
      // error-reporting: log-only — a body that will not parse reads as a failed load below.
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
      return { status: res.status, data }
    },
    [postId, user],
  )

  // Bumped by Refresh / Try again; the effect below reads again.
  const [readCount, setReadCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let next: State
      try {
        const answer = await read(null)
        if (!answer) return
        const { status, data } = answer
        next =
          status === 200
            ? {
                kind: 'ready',
                comments: (data.comments as Comment[]) ?? [],
                nextCursor: (data.nextCursor as string | null) ?? null,
                reply: (data.reply as ReplyAbility) ?? { allowed: false, topLevel: false },
                olderThanSearchWindow: data.olderThanSearchWindow === true,
              }
            : data.error === 'comments_requires_upgrade'
              ? { kind: 'upgrade' }
              : data.error === 'comments_unsupported'
              ? { kind: 'unsupported', reason: asReason(data.reason) }
              : data.error === 'reconnect_for_comments' || data.error === 'account_inactive'
                ? { kind: 'reconnect' }
                : data.error === 'not_published' || status === 404
                  ? { kind: 'hidden' }
                  : { kind: 'error' }
      } catch (error) {
        reportClientFailure(error, 'post_preview_modal.comments')
        next = { kind: 'error' }
      }
      if (!cancelled) setState(next)
    })()
    return () => {
      cancelled = true
    }
  }, [read, readCount])

  const reload = () => {
    setState({ kind: 'loading' })
    setReadCount((n) => n + 1)
  }

  const loadMore = async () => {
    if (state.kind !== 'ready' || !state.nextCursor) return
    setLoadingMore(true)
    try {
      const answer = await read(state.nextCursor)
      if (answer?.status === 200) {
        const more = (answer.data.comments as Comment[]) ?? []
        setState({ ...state, comments: [...state.comments, ...more], nextCursor: (answer.data.nextCursor as string | null) ?? null })
      } else {
        toast.error(t('error'))
      }
    } catch (error) {
      reportClientFailure(error, 'post_preview_modal.comments_more')
      toast.error(t('error'))
    } finally {
      setLoadingMore(false)
    }
  }

  /** Post a reply; on success it is placed under the comment it answers. */
  const sendReply = async (commentId: string | null, text: string): Promise<boolean> => {
    if (!user) return false
    try {
      const token = await user.getIdToken()
      const res = await fetch(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ commentId, text }),
      })
      // error-reporting: log-only — a body that will not parse only loses the message.
      const data = (await res.json().catch(() => ({}))) as { comment?: Comment; error?: string; message?: string }
      if (!res.ok || !data.comment) {
        if (data.error === 'reconnect_for_comments') setState({ kind: 'reconnect' })
        toast.error(data.message || t('replyFailed'))
        return false
      }
      const created = data.comment
      setState((prev) => {
        if (prev.kind !== 'ready') return prev
        if (!commentId) return { ...prev, comments: [{ ...created, replies: [] }, ...prev.comments] }
        return {
          ...prev,
          comments: prev.comments.map((c) =>
            c.id === commentId || c.replies?.some((r) => r.id === commentId)
              ? { ...c, replies: [...(c.replies ?? []), { ...created, replies: undefined }] }
              : c,
          ),
        }
      })
      toast.success(t('replySent'))
      return true
    } catch (error) {
      reportClientFailure(error, 'post_preview_modal.comment_reply')
      toast.error(t('replyFailed'))
      return false
    }
  }

  if (state.kind === 'hidden') return null

  const limit = PLATFORM_TEXT_LIMITS[platform as Platform]
  const stamp = (iso: string | null) => {
    if (!iso) return null
    const d = new Date(iso)
    return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(d)
  }
  const authorName = (c: Comment) => c.author.name || (c.isOwn && accountName) || t('unknownAuthor', { platform: platformName })

  const renderComment = (c: Comment, nested: boolean, canReply: boolean) => (
    <div className={cn('flex flex-col gap-1.5', nested && 'pl-3 border-l-[1.5px] border-rule')}>
      <div className="flex items-center gap-2 min-w-0">
        {c.author.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.author.avatarUrl} alt="" className="w-5 h-5 shrink-0 rounded-full border border-rule object-cover" />
        ) : (
          <span className="w-5 h-5 shrink-0 flex items-center justify-center rounded-full bg-band border border-rule font-mono text-[9.5px] text-ink-soft">
            {authorName(c).charAt(0).toUpperCase()}
          </span>
        )}
        <span className="font-sans text-[12.5px] font-semibold text-ink truncate">{authorName(c)}</span>
        {c.author.handle && <span className="font-mono text-[10.5px] text-ink-muted truncate">{c.author.handle}</span>}
      </div>
      <p className="font-sans text-[12.5px] leading-[1.5] text-ink whitespace-pre-wrap break-words">{c.text}</p>
      <div className="flex items-center gap-3 font-mono text-[10.5px] text-ink-muted tabular-nums">
        {stamp(c.createdAt) && <span>{stamp(c.createdAt)}</span>}
        {typeof c.likeCount === 'number' && c.likeCount > 0 && (
          <span className="flex items-center gap-1">
            <Heart className="w-3 h-3" aria-hidden />
            {c.likeCount}
          </span>
        )}
        {c.url && (
          <a href={c.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:text-ink" aria-label={t('openOnPlatform', { platform: platformName })}>
            <ExternalLink className="w-3 h-3" aria-hidden />
          </a>
        )}
      </div>
      {canReply && c.canReply && (
        <ReplyBox
          key={`reply-${c.id}`}
          collapsedLabel={t('reply')}
          prefill={c.mention ?? ''}
          platform={platform}
          limit={limit}
          onSend={(text) => sendReply(c.id, text)}
        />
      )}
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className={FIELD_LABEL}>{t('title')}</span>
        {(state.kind === 'ready' || state.kind === 'error') && (
          <button
            type="button"
            onClick={reload}
            className="flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-[0.06em] text-ink-muted hover:text-ink"
          >
            <RefreshCw className="w-3 h-3" aria-hidden />
            {t('refresh')}
          </button>
        )}
      </div>

      {state.kind === 'loading' && <p className={META_TEXT}>{t('loading')}</p>}

      {state.kind === 'error' && (
        <div className="flex flex-col gap-2 px-3 py-2.5 bg-band border border-rule rounded-[4px]">
          <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('error')}</p>
          <button type="button" onClick={reload} className={cn(secondaryButtonClass, 'self-start')}>
            {t('retry')}
          </button>
        </div>
      )}

      {state.kind === 'unsupported' && (
        <p className="px-3 py-2.5 bg-band border border-rule rounded-[4px] font-sans text-[12.5px] leading-[1.5] text-ink-soft">
          {t(`reasons.${state.reason}`, { platform: platformName })}
        </p>
      )}

      {state.kind === 'upgrade' && (
        <div className="flex flex-col gap-2 px-3 py-2.5 bg-band border border-rule rounded-[4px]">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-ink-muted">{t('upgradeEyebrow')}</span>
          <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('upgradeBody', { platform: platformName })}</p>
          <Link href={upgradeHref({ plan: 'builder', reason: 'comments' })} className={cn(primaryButtonClass, 'self-start')}>
            {t('upgradeAction')}
          </Link>
        </div>
      )}

      {state.kind === 'reconnect' && (
        <div className="flex flex-col gap-2 px-3 py-2.5 bg-band border border-rule rounded-[4px]">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-ink-muted">{t('reconnectEyebrow')}</span>
          <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('reconnectBody', { platform: platformName })}</p>
          <button type="button" onClick={onReconnect} className={cn(primaryButtonClass, 'self-start')}>
            {t('reconnectAction')}
          </button>
        </div>
      )}

      {state.kind === 'ready' && (
        <>
          {state.reply.allowed && state.reply.topLevel && (
            <ReplyBox
              collapsedLabel={t('replyToPost')}
              prefill=""
              platform={platform}
              limit={limit}
              onSend={(text) => sendReply(null, text)}
            />
          )}
          {state.reply.allowed && (
            <p className="font-sans text-[11.5px] leading-4 text-ink-muted">
              {t('publicNote', { platform: platformName, account: accountName || platformName })}
            </p>
          )}
          {!state.reply.allowed && state.reply.reason && (
            <p className="font-sans text-[11.5px] leading-4 text-ink-muted">
              {t(`reasons.${asReason(state.reply.reason)}`, { platform: platformName })}
            </p>
          )}
          {state.olderThanSearchWindow && (
            <p className="font-sans text-[11.5px] leading-4 text-ink-muted">{t('olderThanSearchWindow', { platform: platformName })}</p>
          )}
          {state.comments.length === 0 ? (
            <p className={META_TEXT}>{t('empty')}</p>
          ) : (
            <ul className="flex flex-col gap-3.5">
              {state.comments.map((c) => (
                <li key={c.id} className="flex flex-col gap-2.5">
                  {renderComment(c, false, state.reply.allowed)}
                  {(c.replies ?? []).length > 0 && (
                    <ul className="flex flex-col gap-2.5 ml-2.5">
                      {(c.replies ?? []).map((r) => (
                        <li key={r.id}>{renderComment(r, true, state.reply.allowed)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          {state.nextCursor && (
            <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className={cn(secondaryButtonClass, 'self-start')}>
              {loadingMore ? t('loading') : t('loadMore')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

/** A collapsed "Reply" link that opens a textarea with a live character count. */
function ReplyBox({
  collapsedLabel,
  prefill,
  platform,
  limit,
  onSend,
}: {
  collapsedLabel: string
  prefill: string
  platform: string
  limit: number | undefined
  onSend: (text: string) => Promise<boolean>
}) {
  const t = useTranslations('posts.details.comments')
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(prefill)
  const [sending, setSending] = useState(false)

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setText(prefill)
          setOpen(true)
        }}
        className="self-start font-sans text-[12px] font-semibold text-flame hover:underline underline-offset-2"
      >
        {collapsedLabel}
      </button>
    )
  }

  const count = weightedLength(platform, text.trim())
  const over = typeof limit === 'number' && count > limit
  const empty = text.trim().length === 0

  const submit = async () => {
    if (empty || over || sending) return
    setSending(true)
    const sent = await onSend(text.trim())
    setSending(false)
    if (sent) {
      setText('')
      setOpen(false)
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('replyPlaceholder')}
        className={textareaClass}
        autoFocus
        aria-label={collapsedLabel}
      />
      <div className="flex items-center justify-between gap-2">
        <span className={cn('font-mono text-[10.5px] tabular-nums', over ? 'text-danger' : 'text-ink-muted')}>
          {typeof limit === 'number' ? `${count}/${limit}` : count}
        </span>
        <span className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={sending}
            className="font-sans text-[12px] font-semibold text-ink-soft hover:text-ink disabled:opacity-50"
          >
            {t('cancel')}
          </button>
          <button type="button" onClick={() => void submit()} disabled={empty || over || sending} className={primaryButtonClass}>
            {sending ? t('sending') : t('send')}
          </button>
        </span>
      </div>
    </div>
  )
}
