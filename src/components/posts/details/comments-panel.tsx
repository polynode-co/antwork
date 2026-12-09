'use client'

import { useBillingHref } from '@/hooks/use-billing-href'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, Eye, EyeOff, Globe, Heart, MessageSquareReply, RefreshCw } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { User } from 'firebase/auth'
import { cn } from '@/lib/utils'
import { reportClientFailure } from '@/lib/client-failure'
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'
import { weightedLength } from '@/lib/platforms/common/weighted-count'
import type { Comment } from '@/lib/comments/types'
import { THREADS_REPLY_CONTROLS } from '@/lib/platforms/threads/reply-control'
import { Link } from '@/i18n/routing'
import { commentsHelpPath } from '@/lib/troubleshooting-links'
import { flatButtonClass } from '@/components/ui/flat-button'
import { usePostGone } from './post-gone'

/**
 * The comments people left on a published post, read live from the network,
 * with a reply box per comment and one for the post where the network takes
 * them. Nothing is stored: each open reads `GET /api/posts/[id]/comments`,
 * which `src/lib/comments/service.ts` answers for the web, MCP and the API.
 *
 * Which networks do what is the registry's (`src/lib/comments/registry.ts`);
 * this only words its refusal codes.
 */

type Reason = 'coming_soon' | 'no_comments_api' | 'linkedin_personal' | 'discord_webhook' | 'telegram_bot' | 'youtube_comments_scope' | 'meta_reply_permission' | 'meta_comments_permission' | 'story'
const REASONS: readonly Reason[] = ['coming_soon', 'no_comments_api', 'linkedin_personal', 'discord_webhook', 'telegram_bot', 'youtube_comments_scope', 'meta_reply_permission', 'meta_comments_permission', 'story']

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
  /** `readOnly`: a paid plan reads comments on this network but cannot reply yet (Facebook, Threads). */
  | { kind: 'upgrade'; readOnly: boolean }
  | { kind: 'hidden' }
  | {
      kind: 'ready'
      comments: Comment[]
      nextCursor: string | null
      reply: ReplyAbility
      olderThanSearchWindow: boolean
      /** Hide / unhide offered here (`src/lib/comments/moderation.ts`). */
      moderation: boolean
    }

const asReason = (r: unknown): Reason => (REASONS.includes(r as Reason) ? (r as Reason) : 'no_comments_api')

const textareaClass =
  'w-full min-h-[42px] resize-y px-3 py-2.5 bg-white border border-ink rounded-[6px] font-sans text-[13.5px] leading-[1.45] text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/30'

/** The reply button: ink, so the page keeps its one orange action. */
const sendClass =
  'inline-flex items-center justify-center h-7 px-2.5 rounded-[6px] bg-ink border border-ink font-sans text-[12.5px] font-medium text-white hover:bg-ink/85 transition-colors disabled:opacity-45 disabled:cursor-not-allowed'

export function CommentsPanel({
  postId,
  platform,
  platformName,
  accountName,
  user,
  onReconnect,
  total,
  openUrl,
  replyControl = null,
}: {
  postId: string
  platform: string
  platformName: string
  accountName: string | null
  user: User | null
  onReconnect: () => void
  /** The post's comment count as the platform last reported it, for "Showing 4 of 12". */
  total: number | null
  /** The post on the platform, for "Open on Instagram". */
  openUrl: string | null
  /** Threads: who can reply, as the post went out (`threads/reply-control.ts`). Null elsewhere. */
  replyControl?: string | null
}) {
  const upgradeHref = useBillingHref()
  const t = useTranslations('posts.details.comments')
  const locale = useLocale()
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [loadingMore, setLoadingMore] = useState(false)
  // Which reply box is open: a comment id, 'post' for the top-level one, or none.
  const [replyTo, setReplyTo] = useState<string | null>(null)
  // The comment whose hide / unhide is in flight.
  const [hiding, setHiding] = useState<string | null>(null)
  const postGone = usePostGone()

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
        // Deleted elsewhere since the list was loaded: the page shows that (#3680).
        if (status === 404 && data.error === 'post_not_found' && !cancelled) postGone()
        next =
          status === 200
            ? {
                kind: 'ready',
                comments: (data.comments as Comment[]) ?? [],
                nextCursor: (data.nextCursor as string | null) ?? null,
                reply: (data.reply as ReplyAbility) ?? { allowed: false, topLevel: false },
                olderThanSearchWindow: data.olderThanSearchWindow === true,
                moderation: (data.moderation as { allowed?: boolean } | undefined)?.allowed === true,
              }
            : data.error === 'comments_requires_upgrade'
              ? { kind: 'upgrade', readOnly: data.readOnly === true }
              : data.error === 'comments_unsupported'
              ? { kind: 'unsupported', reason: asReason(data.reason) }
              : data.error === 'reconnect_for_comments' || data.error === 'account_inactive'
                ? { kind: 'reconnect' }
                : data.error === 'not_published' || status === 404
                  ? { kind: 'hidden' }
                  : { kind: 'error' }
      } catch (error) {
        reportClientFailure(error, 'post_details.comments')
        next = { kind: 'error' }
      }
      if (!cancelled) setState(next)
    })()
    return () => {
      cancelled = true
    }
  }, [read, readCount, postGone])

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
      reportClientFailure(error, 'post_details.comments_more')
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
      reportClientFailure(error, 'post_details.comment_reply')
      toast.error(t('replyFailed'))
      return false
    }
  }

  /** Hide or unhide a comment on the network; on success its badge flips in place. */
  const setHidden = async (commentId: string, hidden: boolean) => {
    if (!user) return
    setHiding(commentId)
    try {
      const token = await user.getIdToken()
      const res = await fetch(`/api/posts/${postId}/comments`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ commentId, hidden }),
      })
      // error-reporting: log-only — a body that will not parse only loses the message.
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) {
        if (data.error === 'reconnect_for_comments') setState({ kind: 'reconnect' })
        toast.error(data.message || t('hideFailed'))
        return
      }
      const mark = (c: Comment): Comment => (c.id === commentId ? { ...c, hidden } : c)
      setState((prev) =>
        prev.kind === 'ready'
          ? { ...prev, comments: prev.comments.map((c) => ({ ...mark(c), ...(c.replies ? { replies: c.replies.map(mark) } : {}) })) }
          : prev,
      )
      toast.success(t(hidden ? 'hidden' : 'unhidden', { platform: platformName }))
    } catch (error) {
      reportClientFailure(error, 'post_details.comment_hide')
      toast.error(t('hideFailed'))
    } finally {
      setHiding(null)
    }
  }

  if (state.kind === 'hidden') return null

  const limit = PLATFORM_TEXT_LIMITS[platform as Platform]
  const age = (iso: string | null) => {
    if (!iso) return null
    const ms = Date.now() - new Date(iso).getTime()
    if (Number.isNaN(ms)) return null
    const minutes = Math.max(1, Math.round(ms / 60_000))
    if (minutes < 60) return t('age', { n: minutes, unit: 'm' })
    const hours = Math.round(minutes / 60)
    if (hours < 24) return t('age', { n: hours, unit: 'h' })
    const days = Math.round(hours / 24)
    if (days < 30) return t('age', { n: days, unit: 'd' })
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(iso))
  }
  const authorName = (c: Comment) =>
    c.author.handle || c.author.name || (c.isOwn && accountName) || t('unknownAuthor', { platform: platformName })
  const initials = (c: Comment) => {
    const name = (c.author.handle || c.author.name || '?').replace(/^@/, '')
    return name.slice(0, 2).toUpperCase()
  }
  const publicNote = t('publicNote', { platform: platformName, account: accountName || platformName })
  const shown = state.kind === 'ready' ? state.comments.length : 0
  const count = total ?? (state.kind === 'ready' && !state.nextCursor ? shown : null)

  const renderComment = (c: Comment, nested: boolean, canReply: boolean, canModerate: boolean) => (
    <div className="flex gap-3">
      {c.author.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.author.avatarUrl} alt="" className="w-7 h-7 shrink-0 rounded-full border border-rule object-cover" />
      ) : (
        <span
          className={cn(
            'w-7 h-7 shrink-0 flex items-center justify-center rounded-full font-mono text-[10px] font-medium',
            c.isOwn ? 'bg-ink text-white' : 'bg-band border border-rule text-ink-soft',
          )}
        >
          {c.isOwn && accountName ? accountName.charAt(0).toUpperCase() : initials(c)}
        </span>
      )}
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-sans text-[13px] font-semibold text-ink truncate">{authorName(c)}</span>
          {c.isOwn && (
            <span className="shrink-0 px-1.5 py-px bg-flame-tint rounded-[3px] font-mono text-[9.5px] uppercase tracking-[0.06em] text-flame">
              {t('youViaAntwork')}
            </span>
          )}
          {c.hidden && (
            <span
              title={t('hideHint', { platform: platformName })}
              className="shrink-0 px-1.5 py-px bg-band border border-rule rounded-[3px] font-mono text-[9.5px] uppercase tracking-[0.06em] text-ink-soft"
            >
              {t('hiddenBadge')}
            </span>
          )}
          {age(c.createdAt) && (
            <span className="shrink-0 font-mono text-[10.5px] uppercase text-ink-muted tabular-nums">{age(c.createdAt)}</span>
          )}
        </div>
        <p
          className={cn(
            'font-sans text-[13.5px] leading-[1.5] whitespace-pre-wrap break-words',
            c.hidden ? 'text-ink-muted' : 'text-ink',
          )}
        >
          {c.text}
        </p>
        {(canReply && c.canReply && !nested) || (canModerate && c.canHide) || (typeof c.likeCount === 'number' && c.likeCount > 0) || c.url ? (
          <div className="flex items-center gap-3.5 pt-0.5">
            {canReply && c.canReply && replyTo !== c.id && (
              <button
                type="button"
                onClick={() => setReplyTo(c.id)}
                className="font-sans text-[12.5px] font-medium text-ink-soft hover:text-ink"
              >
                {t('reply')}
              </button>
            )}
            {canModerate && c.canHide && (
              <button
                type="button"
                onClick={() => void setHidden(c.id, !c.hidden)}
                disabled={hiding === c.id}
                title={c.hidden ? undefined : t('hideHint', { platform: platformName })}
                data-testid={c.hidden ? 'comment-unhide' : 'comment-hide'}
                className="inline-flex items-center gap-1 font-sans text-[12.5px] font-medium text-ink-soft hover:text-ink disabled:opacity-50"
              >
                {c.hidden ? <Eye className="w-3 h-3" aria-hidden /> : <EyeOff className="w-3 h-3" aria-hidden />}
                {c.hidden ? t('unhide') : t('hide')}
              </button>
            )}
            {typeof c.likeCount === 'number' && c.likeCount > 0 && (
              <span className="flex items-center gap-1 font-mono text-[10.5px] text-ink-muted tabular-nums">
                <Heart className="w-3 h-3" aria-hidden />
                {c.likeCount}
              </span>
            )}
            {c.url && (
              <a
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center text-ink-muted hover:text-ink"
                aria-label={t('openOnPlatform', { platform: platformName })}
              >
                <ArrowUpRight className="w-3 h-3" aria-hidden />
              </a>
            )}
          </div>
        ) : null}
        {replyTo === c.id && (
          <ReplyBox
            prefill={c.mention ?? ''}
            platform={platform}
            limit={limit}
            note={publicNote}
            onCancel={() => setReplyTo(null)}
            onSend={(text) => sendReply(c.id, text)}
          />
        )}
      </div>
    </div>
  )

  const notice = (body: ReactNode) => (
    <div className="flex flex-col gap-2 px-4 py-3.5 bg-white border border-rule rounded-[6px]">{body}</div>
  )

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-baseline gap-2 font-sans text-[15px] font-semibold text-ink">
          {t('title')}
          {count !== null && <span className="font-mono text-[11px] font-normal text-ink-muted tabular-nums">{count}</span>}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {state.kind === 'ready' && state.reply.allowed && state.reply.topLevel && (
            <button type="button" onClick={() => setReplyTo('post')} className={flatButtonClass('neutral', 'xs')}>
              <MessageSquareReply className="w-3.5 h-3.5" />
              {t('replyToPost')}
            </button>
          )}
          {(state.kind === 'ready' || state.kind === 'error') && (
            <button type="button" onClick={reload} className={flatButtonClass('neutral', 'xs')}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden />
              {t('refresh')}
            </button>
          )}
          {openUrl && (
            <a href={openUrl} target="_blank" rel="noopener noreferrer" className={flatButtonClass('neutral', 'xs')}>
              {t('openOnPlatform', { platform: platformName })}
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden />
            </a>
          )}
        </div>
      </div>

      {state.kind === 'loading' && notice(<p className="font-sans text-[12.5px] text-ink-muted">{t('loading')}</p>)}

      {state.kind === 'error' &&
        notice(
          <>
            <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{t('error')}</p>
            <button type="button" onClick={reload} className={flatButtonClass('neutral', 'xs', 'self-start')}>
              {t('retry')}
            </button>
          </>,
        )}

      {state.kind === 'unsupported' &&
        notice(
          <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">
            {t(`reasons.${state.reason}`, { platform: platformName })}{' '}
            <Link href={commentsHelpPath(state.reason) as never} target="_blank" className="underline hover:no-underline">
              {t('howToFix')}
            </Link>
          </p>,
        )}

      {state.kind === 'upgrade' &&
        notice(
          <>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-muted">{t('upgradeEyebrow')}</span>
            <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{t(state.readOnly ? 'upgradeBodyReadOnly' : 'upgradeBody', { platform: platformName })}</p>
            <Link href={upgradeHref({ plan: 'builder', reason: 'comments' })} className={flatButtonClass('neutral', 'xs', 'self-start')}>
              {t('upgradeAction')}
            </Link>
          </>,
        )}

      {state.kind === 'reconnect' &&
        notice(
          <>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-muted">{t('reconnectEyebrow')}</span>
            <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">
              {t('reconnectBody', { platform: platformName })}{' '}
              <Link href={commentsHelpPath('reconnect') as never} target="_blank" className="underline hover:no-underline">
                {t('howToFix')}
              </Link>
            </p>
            <button type="button" onClick={onReconnect} className={flatButtonClass('neutral', 'xs', 'self-start')}>
              {t('reconnectAction')}
            </button>
          </>,
        )}

      {state.kind === 'ready' && (
        <div className="flex flex-col bg-white border border-rule rounded-[6px] overflow-hidden">
          {replyTo === 'post' && (
            <div className="px-4 py-3.5 border-b border-rule">
              <ReplyBox
                prefill=""
                platform={platform}
                limit={limit}
                note={publicNote}
                onCancel={() => setReplyTo(null)}
                onSend={(text) => sendReply(null, text)}
              />
            </div>
          )}
          {!state.reply.allowed && state.reply.reason && (
            <p className="px-4 py-2.5 border-b border-rule font-sans text-[12px] leading-[1.45] text-ink-muted">
              {t(`reasons.${asReason(state.reply.reason)}`, { platform: platformName })}
            </p>
          )}
          {replyControl && THREADS_REPLY_CONTROLS.includes(replyControl) && (
            <p
              className="px-4 py-2.5 border-b border-rule font-sans text-[12px] leading-[1.45] text-ink-soft"
              title={t('whoCanReplyHint')}
              data-testid="threads-reply-control-line"
            >
              {t('whoCanReply', { value: t(`replyControl.${replyControl}`) })}
            </p>
          )}
          {state.olderThanSearchWindow && (
            <p className="px-4 py-2.5 border-b border-rule font-sans text-[12px] leading-[1.45] text-ink-muted">
              {t('olderThanSearchWindow', { platform: platformName })}
            </p>
          )}
          {state.comments.length === 0 ? (
            <p className="px-4 py-3.5 font-sans text-[13px] text-ink-muted">{t('empty')}</p>
          ) : (
            <ul className="flex flex-col">
              {state.comments.map((c) => (
                <li key={c.id} className="flex flex-col gap-3 px-4 py-3.5 border-b border-rule last:border-b-0">
                  {renderComment(c, false, state.reply.allowed, state.moderation)}
                  {(c.replies ?? []).length > 0 && (
                    <ul className="flex flex-col gap-3 pl-10">
                      {(c.replies ?? []).map((r) => (
                        <li key={r.id}>{renderComment(r, true, state.reply.allowed, state.moderation)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(state.nextCursor || (count !== null && shown > 0 && shown < count)) && (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-band border-t border-rule">
              <span className="font-sans text-[12.5px] text-ink-soft">
                {count !== null ? t('showingOf', { shown, total: Math.max(count, shown) }) : t('showing', { shown })}
              </span>
              {state.nextCursor && (
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  className="font-sans text-[12.5px] font-semibold text-ink hover:underline underline-offset-2 disabled:opacity-50"
                >
                  {loadingMore ? t('loading') : t('loadMore')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** The open reply box: the text, the public note, Cancel and Send reply. */
function ReplyBox({
  prefill,
  platform,
  limit,
  note,
  onCancel,
  onSend,
}: {
  prefill: string
  platform: string
  limit: number | undefined
  note: string
  onCancel: () => void
  onSend: (text: string) => Promise<boolean>
}) {
  const t = useTranslations('posts.details.comments')
  const [text, setText] = useState(prefill)
  const [sending, setSending] = useState(false)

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
      onCancel()
    }
  }

  return (
    <div className="flex flex-col gap-2.5 pt-1">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('replyPlaceholder')}
        className={textareaClass}
        rows={1}
        autoFocus
        aria-label={t('reply')}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-sans text-[12px] text-ink-muted">
          <Globe className="w-3.5 h-3.5" aria-hidden />
          {note}
          {over && typeof limit === 'number' && (
            <span className="font-mono text-[10.5px] text-danger tabular-nums">
              {count}/{limit}
            </span>
          )}
        </span>
        <span className="flex items-center gap-2">
          <button type="button" onClick={onCancel} disabled={sending} className={flatButtonClass('neutral', 'xs')}>
            {t('cancel')}
          </button>
          <button type="button" onClick={() => void submit()} disabled={empty || over || sending} className={sendClass}>
            {sending ? t('sending') : t('send')}
          </button>
        </span>
      </div>
    </div>
  )
}
