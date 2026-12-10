'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { CalendarPlus, Check, Lightbulb, Trash2 } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useRouter } from '@/i18n/routing'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { flatButtonClass } from '@/components/ui/flat-button'
import { reportHandledError } from '@/lib/error-reporting'
import { canDeletePost } from '@/lib/utils'
import { deleteLeftPostGone } from '@/lib/posts/delete-outcome'
import { getPostOverallStatus } from '../shared/table-utils'
import { PlatformOptionSection } from '@/components/workspace/compose/platform-option'
import { TiktokOptionsFields } from '@/components/workspace/compose/tiktok-options-fields'
import { useTiktokCreatorInfo } from '@/components/workspace/compose/use-tiktok-creator-info'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { tiktokAccountsNeedingSettings, tiktokAnswerComplete, tiktokBatchAnswer } from '@/lib/posts/bulk-tiktok'
import type { PostRow } from './posts-table'

async function authed(user: { getIdToken: () => Promise<string> }, url: string, init: RequestInit = {}) {
  const token = await user.getIdToken()
  return fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  })
}

/**
 * What the row checkboxes do. For selected drafts: schedule them into each
 * account's next free slot, or move them back to Ideas (the Drafts tab's bulk
 * actions before v3). For any selection: delete from Antwork, which never
 * touches what is already live on a network.
 */
export function BulkBar({
  workspaceId,
  rows,
  onClear,
  onRefreshPosts,
  onRefreshIdeas,
}: {
  workspaceId: string
  /** The selected rows, as currently loaded. */
  rows: PostRow[]
  onClear: () => void
  onRefreshPosts: () => Promise<void>
  onRefreshIdeas: () => Promise<void>
}) {
  const t = useTranslations('posts.backlog')
  const tBulk = useTranslations('posts.list.bulk')
  const { user } = useAuth()
  const router = useRouter()
  const [busy, setBusy] = React.useState<null | 'schedule' | 'move' | 'delete'>(null)
  const [confirm, setConfirm] = React.useState<null | 'move' | 'delete'>(null)

  const drafts = rows.filter((r) => getPostOverallStatus(r.post) === 'draft')
  const deletable = rows.filter((r) => canDeletePost(r.post))

  // TikTok drafts with no settings of their own: asked once per account, in
  // the composer's panel, before the batch goes (#3053).
  const [tiktokAsk, setTiktokAsk] = React.useState(false)
  const [tiktokConfigs, setTiktokConfigs] = React.useState<Record<string, TikTokPostConfig>>({})
  const tiktokNeeded = React.useMemo(() => tiktokAccountsNeedingSettings(drafts.map((d) => d.post)), [drafts])
  const tiktokAccountIds = React.useMemo(() => tiktokNeeded.map((n) => n.accountId), [tiktokNeeded])
  const tiktokDraftCount = tiktokNeeded.reduce((sum, n) => sum + n.drafts, 0)
  // Creator info is fetched only once the panel is open: TikTok rate-limits it.
  const tiktokInfo = useTiktokCreatorInfo({ accountIds: tiktokAsk ? tiktokAccountIds : [], user, workspaceId })
  // Ready when every account that answered has a complete choice. An account
  // TikTok would not answer for is left out, and its drafts say why.
  const tiktokPending = tiktokAccountIds.some((id) => tiktokInfo.loading[id] || (!tiktokInfo.creatorInfo[id] && !tiktokInfo.failed[id]))
  const tiktokReady =
    !tiktokPending && tiktokAccountIds.every((id) => tiktokInfo.failed[id] || tiktokAnswerComplete(tiktokConfigs[id]))

  if (rows.length === 0) return null

  function startSchedule() {
    if (tiktokNeeded.length > 0) setTiktokAsk(true)
    else void schedule()
  }

  async function schedule(tiktokSettings?: Record<string, unknown>) {
    if (!user || drafts.length === 0) return
    setBusy('schedule')
    try {
      const res = await authed(user, `/api/workspace/${workspaceId}/backlog/schedule`, {
        method: 'POST',
        body: JSON.stringify({
          postIds: drafts.map((d) => d.post.id),
          ...(tiktokSettings && Object.keys(tiktokSettings).length > 0 ? { tiktokSettings } : {}),
        }),
      })
      const body = (await res
        .json()
        // error-reporting: log-only — a body that will not parse falls back to the generic toast.
        .catch(() => ({}))) as { results?: Array<{ ok: boolean; code?: string; message?: string }>; error?: string }
      if (!res.ok || !body.results) {
        toast.error(body.error ?? t('scheduleFailed'))
        return
      }
      const done = body.results.filter((r) => r.ok).length
      const refused = body.results.filter((r) => !r.ok)
      if (done > 0) toast.success(t('scheduled', { count: done }))
      // Every refusal being the plan's post limit is not something to fix in the
      // drafts: say the month's posts are used and offer the upgrade.
      if (refused.length > 0 && refused.every((r) => r.code === 'quota_exceeded')) {
        toast.error(t('quotaReached', { count: refused.length }), {
          description: t('quotaReachedBody'),
          action: { label: t('upgrade'), onClick: () => router.push('/billing') },
        })
      } else if (refused.length > 0) {
        toast.error(t('notScheduled', { count: refused.length }), { description: refused[0]?.message })
      }
      onClear()
      await onRefreshPosts()
    } catch (error) {
      reportHandledError(error, 'posts_bulk.schedule')
      toast.error(t('scheduleFailed'))
    } finally {
      setBusy(null)
      setTiktokAsk(false)
      setTiktokConfigs({})
    }
  }

  async function moveToIdeas() {
    if (!user || drafts.length === 0) return
    setBusy('move')
    try {
      const res = await authed(user, `/api/workspace/${workspaceId}/backlog/to-ideas`, {
        method: 'POST',
        body: JSON.stringify({ postIds: drafts.map((d) => d.post.id) }),
      })
      const body = (await res
        .json()
        // error-reporting: log-only — a body that will not parse falls back to the generic toast.
        .catch(() => ({}))) as { movedCount?: number; notMoved?: Array<{ message?: string }>; error?: string }
      if (!res.ok || typeof body.movedCount !== 'number') {
        toast.error(body.error ?? t('moveFailed'))
        return
      }
      if (body.movedCount > 0) toast.success(t('moved', { count: body.movedCount }))
      const refused = body.notMoved ?? []
      if (refused.length > 0) toast.error(t('notMoved', { count: refused.length }), { description: refused[0]?.message })
      onClear()
      await Promise.all([onRefreshIdeas(), onRefreshPosts()])
    } catch (error) {
      reportHandledError(error, 'posts_bulk.move_to_ideas')
      toast.error(t('moveFailed'))
    } finally {
      setBusy(null)
      setConfirm(null)
    }
  }

  async function deleteSelected() {
    if (!user || deletable.length === 0) return
    setBusy('delete')
    try {
      const results = await Promise.all(
        deletable.map((r) =>
          authed(user, '/api/posts/delete', {
            method: 'DELETE',
            body: JSON.stringify({ postId: r.post.id, userId: user.uid }),
          }),
        ),
      )
      // A 404 is a post already deleted elsewhere (MCP, API, another tab).
      const failed = results.filter((r) => !deleteLeftPostGone(r)).length
      if (failed) toast.error(tBulk('deleteFailed', { count: failed }))
      else toast.success(tBulk('deleted', { count: results.length }))
      onClear()
      await onRefreshPosts()
    } catch (error) {
      reportHandledError(error, 'posts_bulk.delete')
      toast.error(tBulk('deleteFailed', { count: deletable.length }))
    } finally {
      setBusy(null)
      setConfirm(null)
    }
  }

  const action =
    'flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 font-sans text-[12.5px] font-semibold disabled:opacity-60'

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-[6px] bg-ink px-3.5 py-2.5 text-paper">
        {/* Drawn like the row checkboxes, so it acts like one: unticking it clears the selection. */}
        <button
          type="button"
          onClick={onClear}
          aria-label={tBulk('clearSelection')}
          title={tBulk('clearSelection')}
          className="flex h-4 w-4 items-center justify-center rounded-[4px] bg-flame hover:opacity-80"
        >
          <Check className="h-3 w-3 text-ink" />
        </button>
        <span className="font-sans text-[13px] font-semibold">{tBulk('selected', { count: rows.length })}</span>
        <button type="button" onClick={onClear} className="font-sans text-[12px] text-paper/60 hover:text-paper">
          {tBulk('clear')}
        </button>
        <span className="flex-1" />
        {drafts.length > 0 && (
          <button type="button" disabled={busy !== null} onClick={startSchedule} className={`${action} bg-flame text-ink`}>
            <CalendarPlus className="h-3.5 w-3.5" />
            {busy === 'schedule' ? t('scheduling') : t('scheduleFree', { count: drafts.length })}
          </button>
        )}
        {drafts.length > 0 && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setConfirm('move')}
            className={`${action} bg-white/10 text-white hover:bg-white/20`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            {t('moveToIdeas', { count: drafts.length })}
          </button>
        )}
        {deletable.length > 0 && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setConfirm('delete')}
            className={`${action} bg-white/10 text-white hover:bg-white/20`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {tBulk('delete')}
          </button>
        )}
      </div>

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && busy === null && setConfirm(null)}>
        <DialogContent className="max-w-[440px]">
          <DialogTitle>
            {confirm === 'move'
              ? t('confirmMove.title', { count: drafts.length })
              : tBulk('confirmTitle', { count: deletable.length })}
          </DialogTitle>
          <DialogDescription>{confirm === 'move' ? t('confirmMove.body') : tBulk('confirmBody')}</DialogDescription>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} disabled={busy !== null} className={flatButtonClass()}>
              {tBulk('cancel')}
            </button>
            <button type="button"

              disabled={busy !== null}
              onClick={() => void (confirm === 'move' ? moveToIdeas() : deleteSelected())} className={flatButtonClass('primary')}>
              {confirm === 'move'
                ? busy === 'move'
                  ? t('moving')
                  : t('confirmMove.action', { count: drafts.length })
                : busy === 'delete'
                  ? tBulk('deleting')
                  : tBulk('delete')}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* One TikTok panel per account, the composer's own (`TiktokOptionsFields`):
          nothing is preselected, and pressing Schedule under the consent copy
          is the person's answer for that account's drafts in this selection. */}
      <Dialog open={tiktokAsk} onOpenChange={(open) => !open && busy === null && setTiktokAsk(false)}>
        <DialogContent className="max-w-[520px]">
          <DialogTitle>{t('tiktok.title', { count: tiktokDraftCount })}</DialogTitle>
          <DialogDescription>{t('tiktok.body', { accounts: tiktokNeeded.length })}</DialogDescription>
          <div className="mt-1 flex max-h-[60vh] flex-col gap-[18px] overflow-y-auto pr-1">
            {tiktokNeeded.map(({ accountId, drafts: count }) => {
              const account = drafts.find((d) => d.post.accountId === accountId)?.account ?? null
              const fields = (
                <>
                  <span className="font-sans text-[12px] text-ink-muted">{t('tiktok.covers', { count })}</span>
                  <TiktokOptionsFields
                    config={tiktokConfigs[accountId] ?? {}}
                    creatorInfo={tiktokInfo.creatorInfo[accountId]}
                    loading={tiktokInfo.loading[accountId]}
                    failed={tiktokInfo.failed[accountId]}
                    onRetry={() => tiktokInfo.retry(accountId)}
                    onChange={(change) => setTiktokConfigs((prev) => ({ ...prev, [accountId]: { ...prev[accountId], ...change } }))}
                    isReadOnly={busy !== null}
                    reuseVia="bulk_reuse"
                  />
                </>
              )
              return account ? (
                <PlatformOptionSection key={accountId} account={account} needed={!tiktokAnswerComplete(tiktokConfigs[accountId])}>
                  {fields}
                </PlatformOptionSection>
              ) : (
                <section key={accountId} className="flex flex-col gap-3.5 border-b border-rule pb-5">
                  {fields}
                </section>
              )
            })}
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setTiktokAsk(false)} disabled={busy !== null} className={flatButtonClass()}>
              {tBulk('cancel')}
            </button>
            <button
              type="button"
              disabled={busy !== null || !tiktokReady}
              onClick={() => void schedule(tiktokBatchAnswer(tiktokAccountIds, tiktokConfigs))}
              className={flatButtonClass('primary')}
            >
              {busy === 'schedule' ? t('scheduling') : t('scheduleFree', { count: drafts.length })}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
