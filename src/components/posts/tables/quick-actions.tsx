'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  ArrowUpRight,
  CalendarClock,
  CalendarX2,
  Copy,
  Ellipsis,
  Pencil,
  RotateCw,
  Send,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { useAuth } from '@/components/auth/auth-context'
import { useRouter } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { reportClientFailure } from '@/lib/client-failure'
import { offerUploadLimitSchedule, uploadLimitEarliest } from '@/components/posts/shared/upload-limit-offer'
import { isPostLimitRefusal, offerPostLimitUpgrade } from '@/components/posts/shared/post-limit-offer'
import { offerTikTokAudience, tiktokAudienceRefusal } from '@/components/posts/shared/tiktok-audience-offer'
import { sayAlreadyPublished } from '@/components/posts/shared/already-published-toast'
import { publishTargetOf, usePublishFollower } from '@/components/posts/use-publish-follower'
import { isAlreadyPublishedRefusal } from '@/lib/posts/already-published'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { flatButtonClass } from '@/components/ui/flat-button'
import { heldForApproval } from '../shared/approval'
import { formatWhen } from '../shared/post-sections'
import { proposedTime, rowQuickActions, type QuickActionKey } from '../shared/quick-actions'
import { getPlatformDisplayName, getPublishedLink } from '../shared/table-utils'
import { deleteLeftPostGone } from '@/lib/posts/delete-outcome'

const ICONS: Record<QuickActionKey, LucideIcon> = {
  view: ArrowUpRight,
  edit: Pencil,
  schedule: CalendarClock,
  unschedule: CalendarX2,
  publishNow: Send,
  retry: RotateCw,
  duplicate: Copy,
  delete: Trash2,
}

export type QuickActionsProps = {
  /** The row's post, followed by its other versions when the row leads a group. */
  posts: ScheduledPost[]
  platform: string
  account: SocialAccount | null
  now: Date
  onEditPost?: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  /** One post: the page's own delete dialog (it asks about live copies too). */
  onDeletePost?: (post: ScheduledPost) => void
  onRefresh?: () => void
}

type Item = {
  key: QuickActionKey
  label: string
  icon: LucideIcon
  danger?: boolean
  href?: string
  onSelect?: () => void
}

/** `uploadLimit`: a retry refused by the YouTube channel's daily upload limit, with the earliest time to schedule for. */
type Outcome = {
  ok: boolean
  message?: string
  status: number
  held: boolean
  postId?: string
  uploadLimit?: Date | null
  /** Refused for the owner's monthly post limit (`post_quota_exceeded`). */
  postLimit?: boolean
  /** Refused because the post already went out: the row was a stale copy (#3613). */
  alreadyPublished?: boolean
  /** Refused because no TikTok audience is chosen: the post to open where it is chosen. */
  tiktokAudience?: string | null
}

/**
 * The quick actions of one row, worked out by `rowQuickActions` and wired to
 * the routes the post's own page uses: `/api/posts/update` to schedule or
 * publish (a minute out), `/api/posts/disapprove` back to draft,
 * `/api/posts/retry`, `/api/posts/delete`. Edit and Duplicate are the
 * composer, as everywhere else.
 */
function useQuickActions({
  posts,
  platform,
  account,
  now,
  onEditPost,
  onReusePost,
  onDeletePost,
  onRefresh,
}: QuickActionsProps): { items: Item[]; busy: boolean; dialog: React.ReactNode } {
  const t = useTranslations('posts.list.quick')
  const tList = useTranslations('posts.list')
  const tBulk = useTranslations('posts.list.bulk')
  const tToasts = useTranslations('toasts.common')
  const tSchedule = useTranslations('posts.schedule')
  const tDetails = useTranslations('posts.details')
  const tApproval = useTranslations('posts.approval')
  const tAlreadyPublished = useTranslations('posts.alreadyPublished')
  const locale = useLocale()
  const router = useRouter()
  const { user } = useAuth()
  const followPublish = usePublishFollower(posts[0]?.workspaceId ?? '')
  const [busy, setBusy] = React.useState<QuickActionKey | null>(null)
  const [confirmDelete, setConfirmDelete] = React.useState<string[] | null>(null)

  const lead = posts[0]
  const link = lead && posts.length === 1 ? getPublishedLink(lead, platform, account) : null
  const actions = lead ? rowQuickActions(posts, now, { hasLink: !!link }) : []
  const byId = (id: string) => posts.find((p) => p.id === id)

  /** Runs one request per post; the first refusal's own message is the one shown. */
  async function each(ids: string[], send: (post: ScheduledPost, token: string) => Promise<Response>): Promise<Outcome[]> {
    const token = await user!.getIdToken()
    return Promise.all(
      ids.map(async (id) => {
        const post = byId(id)
        if (!post) return { ok: false, status: 0, held: false }
        const res = await send(post, token)
        // error-reporting: log-only — a body that will not parse only loses the route's message.
        const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; message?: string }
        const ok = res.ok && data.success !== false
        return {
          ok,
          status: res.status,
          held: heldForApproval(data),
          message: ok ? undefined : data.error || data.message,
          postId: id,
          uploadLimit: ok ? null : uploadLimitEarliest(data),
          postLimit: !ok && isPostLimitRefusal(data),
          alreadyPublished: !ok && isAlreadyPublishedRefusal(data),
          tiktokAudience: ok ? null : tiktokAudienceRefusal(data, id),
        }
      }),
    )
  }

  /** `done` null: the publish follower says what happened to the posts sent. */
  function report(outcomes: Outcome[], done: string | null, fallback: string) {
    // Out already: not a failure, and `run` reads the list again after this.
    if (outcomes.some((o) => o.alreadyPublished)) sayAlreadyPublished(tAlreadyPublished)
    const failed = outcomes.filter((o) => !o.ok && !o.alreadyPublished)
    const sent = outcomes.filter((o) => o.ok)
    if (sent.some((o) => o.held)) {
      toast.success(tApproval('sentForApproval'), { description: tApproval('sentForApprovalDescription') })
    } else if (sent.length > 0 && done !== null) {
      toast.success(done)
    }
    if (failed.length === 0) return
    const message = failed.find((o) => o.message)?.message || fallback
    const audience = failed.find((o) => o.tiktokAudience)?.tiktokAudience
    if (failed.some((o) => o.postLimit)) offerPostLimit(message)
    else if (audience) offerAudience(audience)
    else toast.error(message)
  }

  /** No TikTok audience chosen: said in the web app's words, with the way to choose it. */
  function offerAudience(postId: string) {
    offerTikTokAudience({
      message: tDetails('tiktokAudience'),
      workspaceId: byId(postId)?.workspaceId ?? lead?.workspaceId,
      postId,
      label: tDetails('tiktokAudienceAction'),
    })
  }

  /** The monthly post limit's toast, with the composer's billing link. */
  function offerPostLimit(message: string) {
    offerPostLimitUpgrade({ message, workspaceId: lead?.workspaceId, label: tDetails('postLimitUpgrade') })
  }

  async function run(key: QuickActionKey, ids: string[], work: () => Promise<void>, fallback: string, scope: string) {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }
    setBusy(key)
    try {
      await work()
      onRefresh?.()
    } catch (error) {
      reportClientFailure(error, `posts_quick_actions.${scope}`)
      toast.error(fallback)
    } finally {
      setBusy(null)
    }
  }

  const update = (body: Record<string, unknown>, token: string) =>
    fetch('/api/posts/update', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...body, userId: user!.uid }),
    })

  const publishNow = (ids: string[]) =>
    run('publishNow', ids, async () => {
      // The server picks the time (a minute out on its clock), so a device
      // whose clock runs slow is not refused as scheduling in the past (#3526).
      const outcomes = await each(ids, (post, token) =>
        update({ postId: post.id, publishNow: true, status: post.status === 'draft' ? 'scheduled' : undefined }, token),
      )
      // Followed to their outcome, which reads the list again when they land:
      // the refresh after this still sees them `scheduled` (#3613).
      const sent = outcomes.filter((o) => o.ok && !o.held && o.postId).map((o) => byId(o.postId!)).filter((p): p is ScheduledPost => !!p)
      if (sent.length > 0) followPublish(sent.map((p) => publishTargetOf(p, p.id === lead?.id ? account : null)))
      report(outcomes, null, tToasts('failedPostNow'))
    }, tToasts('failedPostNow'), 'publish_now')

  const scheduleAtProposed = (ids: string[]) =>
    run('schedule', ids, async () => {
      const outcomes = await each(ids, (post, token) => {
        const at = proposedTime(post, new Date())
        return update({ postId: post.id, scheduledFor: (at ?? post.scheduledFor).toISOString(), status: 'scheduled' }, token)
      })
      report(outcomes, t('scheduled', { count: outcomes.filter((o) => o.ok).length }), tSchedule('failed'))
    }, tSchedule('failed'), 'schedule')

  const unschedule = (ids: string[]) =>
    run('unschedule', ids, async () => {
      const token = await user!.getIdToken()
      const res = await fetch('/api/posts/disapprove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postIds: ids, userId: user!.uid }),
      })
      // error-reporting: log-only — a body that will not parse falls back to the generic toast.
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean
        error?: string
        results?: Array<{ success: boolean; error?: string }>
      }
      const results = data.results ?? []
      const done = results.filter((r) => r.success).length
      if (res.ok && done > 0) toast.success(t('unscheduled', { count: done }))
      const refused = results.find((r) => !r.success)
      if (!res.ok || done === 0 || refused) {
        toast.error(data.error || refused?.error || tToasts('failedUnschedule'))
      }
    }, tToasts('failedUnschedule'), 'unschedule')

  const retry = (ids: string[]) =>
    run('retry', ids, async () => {
      const outcomes = await each(ids, (post, token) =>
        fetch('/api/posts/retry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ postId: post.id }),
        }),
      )
      // The retry route answers the limit as a bare `post_quota_exceeded`, so it is worded here.
      if (outcomes.some((o) => o.postLimit)) {
        offerPostLimit(tDetails('retryQuota'))
        return
      }
      // Versions held by the YouTube channel's upload limit get the offer to
      // schedule them for when it has passed; the rest report as usual.
      const limited = outcomes.filter((o) => o.uploadLimit)
      const others = outcomes.filter((o) => !o.uploadLimit)
      if (limited.length > 0) {
        offerUploadLimitSchedule({
          postIds: limited.map((o) => o.postId!),
          earliest: new Date(Math.max(...limited.map((o) => o.uploadLimit!.getTime()))),
          locale,
          t: tDetails,
          getToken: () => user!.getIdToken(),
          userId: user!.uid,
          onScheduled: onRefresh,
        })
      }
      if (others.length > 0) report(others, t('retried', { count: others.filter((o) => o.ok).length }), tDetails('retryFailed'))
    }, tDetails('retryFailed'), 'retry')

  const deleteGroup = (ids: string[]) =>
    run('delete', ids, async () => {
      const outcomes = await each(ids, (post, token) =>
        fetch('/api/posts/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ postId: post.id, userId: user!.uid }),
        }),
      )
      // A 404 is a post already deleted elsewhere (MCP, API, another tab).
      const failed = outcomes.filter((o) => !o.ok && !deleteLeftPostGone(o))
      if (failed.length === 0) toast.success(tBulk('deleted', { count: outcomes.length }))
      else toast.error(failed.find((o) => o.message)?.message || tBulk('deleteFailed', { count: failed.length }))
      setConfirmDelete(null)
    }, tBulk('deleteFailed', { count: ids.length }), 'delete')

  const items: Item[] = []
  for (const action of actions) {
    const ids = action.postIds
    const first = byId(ids[0])!
    const many = (label: string) => (ids.length > 1 ? t('onVersions', { label, count: ids.length }) : label)
    switch (action.key) {
      case 'view':
        if (link) {
          const name = getPlatformDisplayName(platform)
          items.push({
            key: 'view',
            icon: ICONS.view,
            href: link.url,
            label: link.kind === 'profile' ? tDetails('viewProfileOn', { platform: name }) : tDetails('viewOn', { platform: name }),
          })
        }
        break
      case 'edit':
        if (onEditPost) items.push({ key: 'edit', icon: ICONS.edit, label: t('edit'), onSelect: () => onEditPost(first) })
        break
      case 'duplicate':
        if (onReusePost) items.push({ key: 'duplicate', icon: ICONS.duplicate, label: t('duplicate'), onSelect: () => onReusePost(first) })
        break
      case 'schedule': {
        if (action.scheduleMode === 'direct') {
          const at = ids.length === 1 ? proposedTime(first, now) : null
          items.push({
            key: 'schedule',
            icon: ICONS.schedule,
            label: many(at ? t('scheduleAt', { when: formatWhen(at, now, locale, tList('today')) }) : t('scheduleProposed')),
            onSelect: () => void scheduleAtProposed(ids),
          })
        } else {
          items.push({
            key: 'schedule',
            icon: ICONS.schedule,
            label: t('schedule'),
            onSelect: () => router.push(`/workspace/${first.workspaceId}/compose?postId=${first.id}&focus=schedule`),
          })
        }
        break
      }
      case 'unschedule':
        items.push({ key: 'unschedule', icon: ICONS.unschedule, label: many(t('unschedule')), onSelect: () => void unschedule(ids) })
        break
      case 'publishNow':
        items.push({ key: 'publishNow', icon: ICONS.publishNow, label: many(t('publishNow')), onSelect: () => void publishNow(ids) })
        break
      case 'retry':
        items.push({ key: 'retry', icon: ICONS.retry, label: many(t('retry')), onSelect: () => void retry(ids) })
        break
      case 'delete':
        if (!onDeletePost) break
        items.push({
          key: 'delete',
          icon: ICONS.delete,
          danger: true,
          label: many(t('delete')),
          // One post keeps the page's dialog; a post with versions confirms them together here.
          onSelect: () => (ids.length === 1 ? onDeletePost(first) : setConfirmDelete(ids)),
        })
        break
    }
  }

  const dialog = (
    <Dialog open={confirmDelete !== null} onOpenChange={(open) => !open && busy === null && setConfirmDelete(null)}>
      <DialogContent className="max-w-[440px]" onClick={(e) => e.stopPropagation()}>
        <DialogTitle>{tBulk('confirmTitle', { count: confirmDelete?.length ?? 0 })}</DialogTitle>
        <DialogDescription>{tBulk('confirmBody')}</DialogDescription>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirmDelete(null)} disabled={busy !== null} className={flatButtonClass()}>
            {tBulk('cancel')}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => confirmDelete && void deleteGroup(confirmDelete)}
            className={flatButtonClass('primary')}
          >
            {busy === 'delete' ? tBulk('deleting') : tBulk('delete')}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )

  return { items, busy: busy !== null, dialog }
}

/** Desktop: compact icon buttons with tooltips, shown while the row is hovered or focused. */
export function RowQuickActions(props: QuickActionsProps & { className?: string }) {
  const { items, busy, dialog } = useQuickActions(props)
  if (items.length === 0) return null
  const cls =
    'inline-flex items-center justify-center w-6 h-6 rounded-[3px] text-ink-warm hover:text-ink hover:bg-band transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'
  return (
    // Its own provider: the table also renders outside the workspace layout (and in tests).
    <TooltipProvider delayDuration={300}>
      <div
        role="group"
        onClick={(e) => e.stopPropagation()}
        className={cn('items-center gap-0.5 rounded-[4px] border border-rule bg-white px-0.5 py-0.5 shadow-sm', props.className)}
      >
        {items.map((item) => {
          const Icon = item.icon
          const button = item.href ? (
            <a href={item.href} target="_blank" rel="noopener noreferrer" aria-label={item.label} className={cls}>
              <Icon className="w-3.5 h-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={item.onSelect}
              disabled={busy}
              aria-label={item.label}
              className={cn(cls, item.danger && 'hover:text-danger')}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          )
          return (
            <Tooltip key={item.key}>
              <TooltipTrigger asChild>{button}</TooltipTrigger>
              <TooltipContent side="top" className="bg-ink text-paper border-ink font-sans text-[12px] max-w-[260px]">
                {item.label}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </div>
      {/* React bubbles portal clicks through the tree: keep the dialog's from opening the row. */}
      <span className="contents" onClick={(e) => e.stopPropagation()}>
        {dialog}
      </span>
    </TooltipProvider>
  )
}

/** Phone and narrow widths: the same actions behind a "…" menu. */
export function RowQuickMenu(props: QuickActionsProps) {
  const tList = useTranslations('posts.list')
  const { items, busy, dialog } = useQuickActions(props)
  if (items.length === 0) return null
  return (
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="inline-flex items-center justify-center w-8 h-8 -mr-1.5 rounded-[3px] text-ink-warm hover:text-ink hover:bg-band transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
          aria-label={tList('actions')}
        >
          <Ellipsis className="w-4 h-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {items.map((item) => {
            const Icon = item.icon
            return item.href ? (
              <DropdownMenuItem key={item.key} asChild>
                <a href={item.href} target="_blank" rel="noopener noreferrer">
                  <Icon />
                  {item.label}
                </a>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                key={item.key}
                onClick={item.onSelect}
                disabled={busy}
                variant={item.danger ? 'destructive' : undefined}
              >
                <Icon />
                {item.label}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog}
    </div>
  )
}
