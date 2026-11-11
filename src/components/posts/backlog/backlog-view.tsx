'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  ArrowDownUp,
  ArrowRight,
  CalendarPlus,
  Check,
  Ellipsis,
  Image as ImageIcon,
  Lightbulb,
  Link2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { RaisedButton } from '@/components/ui/raised-button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import type { PublicIdea } from '@/lib/ideas/ideas'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { PlatformAvatar } from '../tables/platform-avatar'
import { getPlatformDisplayName } from '../shared/table-utils'
import type { PostRow } from '../tables/posts-table'

/**
 * The backlog list (Pencil: "Posts · Ideas & drafts (backlog view)"): ideas
 * with no account yet and unscheduled drafts, oldest first, so a backlog gets
 * worked through instead of piling up. `only` pins it to one kind: the Posts
 * page's Ideas tab shows `only="ideas"`, because an idea is not a post yet
 * (#2711). Drafts are rows in the posts table since Posts v3.
 *
 */

const PAGE = 50
const HANDLE_PLATFORMS = new Set(['x', 'instagram', 'threads', 'tiktok', 'bluesky', 'mastodon', 'youtube'])

type Kind = 'all' | 'ideas' | 'drafts'
type Sort = 'oldest' | 'newest'

type Item =
  | { kind: 'idea'; key: string; at: number; idea: PublicIdea }
  | { kind: 'draft'; key: string; at: number; row: PostRow }

async function authed(user: { getIdToken: () => Promise<string> }, url: string, init: RequestInit = {}) {
  const token = await user.getIdToken()
  return fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  })
}

/** The workspace's open ideas, for the tab and its count. */
export function useIdeas(workspaceId: string) {
  const { user } = useAuth()
  const [ideas, setIdeas] = React.useState<PublicIdea[]>([])
  const [loaded, setLoaded] = React.useState(false)
  const reload = React.useCallback(async () => {
    if (!user) return
    try {
      const res = await authed(user, `/api/workspace/${workspaceId}/ideas`)
      if (res.ok) setIdeas(((await res.json()) as { ideas: PublicIdea[] }).ideas ?? [])
    } catch (error) {
      // Reported: the tab shows drafts only until the next load.
      reportHandledError(error, 'posts_backlog.load_ideas')
    } finally {
      setLoaded(true)
    }
  }, [user, workspaceId])
  React.useEffect(() => {
    setIdeas([])
    setLoaded(false)
    void reload()
  }, [reload])
  return { ideas, loaded, reload }
}

function accountLabel(a: SocialAccount): string {
  const handle = (a.accountHandle ?? '').replace(/^@/, '')
  if (handle && HANDLE_PLATFORMS.has(a.platform)) return `@${handle}`
  return a.accountName || handle || getPlatformDisplayName(a.platform)
}

function splitText(text: string): { title: string; rest: string } {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const first = lines[0] ?? ''
  if (first.length > 90) return { title: `${first.slice(0, 89).trimEnd()}…`, rest: first.slice(89) + ' ' + lines.slice(1).join(' ') }
  return { title: first, rest: lines.slice(1).join(' ') }
}

export function BacklogView({
  workspaceId,
  drafts,
  ideas,
  reloadIdeas,
  query,
  accountFiltered,
  socialAccounts,
  onEditPost,
  onDeletePost,
  onRefreshPosts,
  ideaDialog,
  setIdeaDialog,
  only,
}: {
  workspaceId: string
  drafts: PostRow[]
  ideas: PublicIdea[]
  reloadIdeas: () => Promise<void>
  query: string
  /** An account filter is on: ideas have no account, so they are hidden. */
  accountFiltered: boolean
  socialAccounts: SocialAccount[]
  onEditPost: (post: ScheduledPost) => void
  onDeletePost: (post: ScheduledPost) => void
  onRefreshPosts: () => Promise<void>
  /** `null` closed, `'new'`, or the idea being edited. */
  ideaDialog: null | 'new' | PublicIdea
  setIdeaDialog: (v: null | 'new' | PublicIdea) => void
  /** Show one kind only, with no kind chips. */
  only?: 'ideas' | 'drafts'
}) {
  const t = useTranslations('posts.backlog')
  const { user } = useAuth()
  // `only` wins on every render: Posts shows its Ideas and Drafts tabs in
  // the same slot, so switching tabs changes this prop on a mounted list,
  // and a kind held in state from the first tab hid all 139 drafts (#2720).
  const [chosenKind, setKind] = React.useState<Kind>('all')
  const kind: Kind = only ?? chosenKind
  const [sort, setSort] = React.useState<Sort>('oldest')
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [openIdea, setOpenIdea] = React.useState<string | null>(null)
  const [chosen, setChosen] = React.useState<Set<string>>(new Set())
  const [busy, setBusy] = React.useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const [confirmMove, setConfirmMove] = React.useState(false)
  const [shown, setShown] = React.useState(PAGE)
  const [now] = React.useState(() => Date.now())

  const needle = query.trim().toLowerCase()
  const visibleIdeas = React.useMemo(
    () =>
      accountFiltered
        ? []
        : ideas.filter((i) => !needle || [i.title, i.notes, i.source].filter(Boolean).join(' ').toLowerCase().includes(needle)),
    [ideas, needle, accountFiltered],
  )

  const items: Item[] = React.useMemo(() => {
    const all: Item[] = [
      ...(kind === 'drafts' ? [] : visibleIdeas.map((idea) => ({ kind: 'idea' as const, key: `idea:${idea.id}`, at: Date.parse(idea.createdAt ?? '') || 0, idea }))),
      ...(kind === 'ideas'
        ? []
        : drafts.map((row) => ({ kind: 'draft' as const, key: `post:${row.post.id}`, at: new Date(row.post.createdAt).getTime() || 0, row }))),
    ]
    return all.sort((a, b) => (sort === 'oldest' ? a.at - b.at : b.at - a.at))
  }, [visibleIdeas, drafts, kind, sort])

  // A selection only holds what is still on screen.
  React.useEffect(() => {
    setSelected((prev) => {
      const keys = new Set(items.map((i) => i.key))
      const next = new Set([...prev].filter((k) => keys.has(k)))
      return next.size === prev.size ? prev : next
    })
  }, [items])
  React.useEffect(() => setShown(PAGE), [kind, sort, needle])

  const oldest = items.length ? Math.min(...items.map((i) => i.at).filter(Boolean)) : 0
  const age = (at: number) => {
    const days = Math.max(0, Math.floor((now - at) / 86_400_000))
    return days === 0 ? t('today') : t('days', { count: days })
  }

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const selectedDrafts = items.filter((i): i is Extract<Item, { kind: 'draft' }> => i.kind === 'draft' && selected.has(i.key))
  const selectedIdeas = items.filter((i): i is Extract<Item, { kind: 'idea' }> => i.kind === 'idea' && selected.has(i.key))

  async function schedule(postIds: string[]) {
    if (!user || postIds.length === 0) return
    setBusy('schedule')
    try {
      const res = await authed(user, `/api/workspace/${workspaceId}/backlog/schedule`, {
        method: 'POST',
        body: JSON.stringify({ postIds }),
      })
      const body = (await res
        .json()
        // error-reporting: log-only — a body that will not parse falls back to the generic toast.
        .catch(() => ({}))) as {
        results?: Array<{ ok: boolean; message?: string }>
        error?: string
      }
      if (!res.ok || !body.results) {
        toast.error(body.error ?? t('scheduleFailed'))
        return
      }
      const done = body.results.filter((r) => r.ok).length
      const refused = body.results.filter((r) => !r.ok)
      if (done > 0) toast.success(t('scheduled', { count: done }))
      if (refused.length > 0) {
        toast.error(t('notScheduled', { count: refused.length }), { description: refused[0]?.message })
      }
      setSelected(new Set())
      await onRefreshPosts()
    } catch (error) {
      reportHandledError(error, 'posts_backlog.schedule')
      toast.error(t('scheduleFailed'))
    } finally {
      setBusy(null)
    }
  }

  /** "Move to Ideas": the selected drafts become ideas, account dropped (`src/lib/ideas/from-posts.ts`). */
  async function moveToIdeas() {
    const postIds = selectedDrafts.map((d) => d.row.post.id)
    if (!user || postIds.length === 0) return
    setBusy('move')
    try {
      const res = await authed(user, `/api/workspace/${workspaceId}/backlog/to-ideas`, {
        method: 'POST',
        body: JSON.stringify({ postIds }),
      })
      const body = (await res
        .json()
        // error-reporting: log-only — a body that will not parse falls back to the generic toast.
        .catch(() => ({}))) as {
        movedCount?: number
        notMoved?: Array<{ message?: string }>
        error?: string
      }
      if (!res.ok || typeof body.movedCount !== 'number') {
        toast.error(body.error ?? t('moveFailed'))
        return
      }
      if (body.movedCount > 0) toast.success(t('moved', { count: body.movedCount }))
      const refused = body.notMoved ?? []
      if (refused.length > 0) toast.error(t('notMoved', { count: refused.length }), { description: refused[0]?.message })
      setSelected(new Set())
      await Promise.all([reloadIdeas(), onRefreshPosts()])
    } catch (error) {
      reportHandledError(error, 'posts_backlog.move_to_ideas')
      toast.error(t('moveFailed'))
    } finally {
      setBusy(null)
      setConfirmMove(false)
    }
  }

  async function deleteSelected() {
    if (!user) return
    setBusy('delete')
    try {
      const results = await Promise.all([
        ...selectedIdeas.map((i) => authed(user, `/api/workspace/${workspaceId}/ideas/${i.idea.id}`, { method: 'DELETE' })),
        ...selectedDrafts.map((d) =>
          authed(user, '/api/posts/delete', { method: 'DELETE', body: JSON.stringify({ postId: d.row.post.id, userId: user.uid }) }),
        ),
      ])
      const failed = results.filter((r) => !r.ok).length
      if (failed) toast.error(t('deleteFailed', { count: failed }))
      else toast.success(t('deleted', { count: results.length }))
      setSelected(new Set())
      await Promise.all([reloadIdeas(), selectedDrafts.length ? onRefreshPosts() : Promise.resolve()])
    } catch (error) {
      reportHandledError(error, 'posts_backlog.delete')
      toast.error(t('deleteFailed', { count: selectedIdeas.length + selectedDrafts.length }))
    } finally {
      setBusy(null)
      setConfirmDelete(false)
    }
  }
  async function deleteIdea(idea: PublicIdea) {
    if (!user) return
    try {
      const res = await authed(user, `/api/workspace/${workspaceId}/ideas/${idea.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(`idea delete ${res.status}`)
      toast.success(t('deleted', { count: 1 }))
      await reloadIdeas()
    } catch (error) {
      reportHandledError(error, 'posts_backlog.delete_idea')
      toast.error(t('deleteFailed', { count: 1 }))
    }
  }

  function openTurnInto(idea: PublicIdea) {
    if (openIdea === idea.id) {
      setOpenIdea(null)
      return
    }
    setOpenIdea(idea.id)
    setChosen(new Set())
  }

  async function convert(idea: PublicIdea) {
    if (!user || chosen.size === 0) return
    setBusy(`convert:${idea.id}`)
    try {
      const res = await authed(user, `/api/workspace/${workspaceId}/ideas/${idea.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({ accountIds: [...chosen] }),
      })
      const body = (await res
        .json()
        // error-reporting: log-only — a body that will not parse falls back to the generic toast.
        .catch(() => ({}))) as { postIds?: string[]; failed?: Array<{ error: string | null }>; error?: string }
      if (!res.ok) {
        toast.error(body.error ?? t('convertFailed'))
        return
      }
      toast.success(t('converted', { count: body.postIds?.length ?? 0 }), {
        description: body.failed?.length ? body.failed.map((f) => f.error).filter(Boolean).join(' ') : t('convertedHint'),
      })
      setOpenIdea(null)
      await Promise.all([reloadIdeas(), onRefreshPosts()])
    } catch (error) {
      reportHandledError(error, 'posts_backlog.convert')
      toast.error(t('convertFailed'))
    } finally {
      setBusy(null)
    }
  }

  const ideaCount = visibleIdeas.length
  const draftCount = drafts.length
  const chips: Array<[Kind, string]> = [
    ['all', t('filter.all', { count: ideaCount + draftCount })],
    ['ideas', t('filter.ideas', { count: ideaCount })],
    ['drafts', t('filter.drafts', { count: draftCount })],
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('filter.label')}>
          {!only && chips.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'rounded-full border px-3 py-1.5 font-sans text-[12.5px] transition-colors',
                kind === k ? 'border-ink bg-ink text-paper font-semibold' : 'border-rule bg-paper text-ink hover:border-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {items.length > 0 && (
            <span className="font-mono text-[11px] text-ink-muted">{t('oldest', { age: age(oldest) })}</span>
          )}
          <button
            type="button"
            onClick={() => setSort(sort === 'oldest' ? 'newest' : 'oldest')}
            className="flex items-center gap-1.5 rounded-[4px] border border-rule bg-paper px-2.5 py-1.5 font-sans text-[12.5px] text-ink hover:border-ink"
          >
            <ArrowDownUp className="h-3.5 w-3.5 text-[#8C857D]" />
            {sort === 'oldest' ? t('sort.oldest') : t('sort.newest')}
          </button>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-[6px] bg-ink px-3.5 py-2.5 text-paper">
          <span className="flex h-4 w-4 items-center justify-center rounded-[4px] bg-flame">
            <Check className="h-3 w-3 text-white" />
          </span>
          <span className="font-sans text-[13px] font-semibold">{t('selected', { count: selected.size })}</span>
          <button type="button" onClick={() => setSelected(new Set())} className="font-sans text-[12px] text-paper/60 hover:text-paper">
            {t('clear')}
          </button>
          <span className="flex-1" />
          {selectedDrafts.length > 0 && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void schedule(selectedDrafts.map((d) => d.row.post.id))}
              className="flex items-center gap-1.5 rounded-[4px] bg-flame px-3 py-1.5 font-sans text-[12.5px] font-semibold text-white disabled:opacity-60"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              {busy === 'schedule' ? t('scheduling') : t('scheduleFree', { count: selectedDrafts.length })}
            </button>
          )}
          {selectedDrafts.length > 0 && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setConfirmMove(true)}
              className="flex items-center gap-1.5 rounded-[4px] bg-white/10 px-3 py-1.5 font-sans text-[12.5px] font-semibold text-white hover:bg-white/20 disabled:opacity-60"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              {t('moveToIdeas', { count: selectedDrafts.length })}
            </button>
          )}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setConfirmDelete(true)}
            className="flex items-center gap-1.5 rounded-[4px] bg-white/10 px-3 py-1.5 font-sans text-[12.5px] font-semibold text-white hover:bg-white/20 disabled:opacity-60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('delete')}
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[6px] border border-dashed border-rule px-6 py-14 text-center">
          <Lightbulb className="h-5 w-5 text-[#B07A00]" />
          <p className="font-sans text-[14px] font-semibold text-ink">{only === 'ideas' ? t('emptyIdeas.title') : only === 'drafts' ? t('emptyDrafts.title') : t('empty.title')}</p>
          <p className="max-w-[460px] font-sans text-[13px] text-ink-muted">{only === 'ideas' ? t('emptyIdeas.body') : only === 'drafts' ? t('emptyDrafts.body') : t('empty.body')}</p>
          {only !== 'drafts' && (
            <RaisedButton variant="primary" onClick={() => setIdeaDialog('new')} className="mt-2 flex items-center gap-2 px-4 py-2 font-sans text-[13px] font-semibold">
              <Lightbulb className="h-3.5 w-3.5" />
              {t('newIdea')}
            </RaisedButton>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[6px] border border-rule bg-paper">
          {items.slice(0, shown).map((item, i) => {
            const isSel = selected.has(item.key)
            const isOpen = item.kind === 'idea' && openIdea === item.idea.id
            const title = item.kind === 'idea' ? item.idea.title : splitText(item.row.post.content.text).title || t('untitled')
            const note =
              item.kind === 'idea'
                ? item.idea.notes && item.idea.notes !== item.idea.title
                  ? item.idea.notes
                  : ''
                : splitText(item.row.post.content.text).rest
            const links = item.kind === 'idea' ? item.idea.links.length : 0
            const media = item.kind === 'idea' ? item.idea.mediaUrls.length : (item.row.post.content.mediaUrls?.length ?? 0)
            const source =
              item.kind === 'idea'
                ? item.idea.source
                  ? t('from', { source: item.idea.source })
                  : t('addedHere')
                : t('draftOn', { platform: getPlatformDisplayName(item.row.platform) })
            return (
              <div key={item.key} className={cn(i > 0 && 'border-t border-rule', isOpen && 'bg-[#FFFAF6]')}>
                <div className="flex items-center gap-3.5 px-4 py-3.5">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isSel}
                    aria-label={t('select', { title })}
                    onClick={() => toggle(item.key)}
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border-[1.5px]',
                      isSel ? 'border-flame bg-flame' : 'border-[#C9C2B6] bg-paper hover:border-ink',
                    )}
                  >
                    {isSel && <Check className="h-3 w-3 text-white" />}
                  </button>
                  <div className="flex w-[92px] shrink-0 items-center gap-1.5">
                    {item.kind === 'idea' ? (
                      <span className="flex items-center gap-1 rounded-full bg-[#FFF7D6] px-2 py-0.5 font-sans text-[11.5px] font-semibold text-[#8A5F00]">
                        <Lightbulb className="h-3 w-3 text-[#B07A00]" />
                        {t('idea')}
                      </span>
                    ) : (
                      <PlatformAvatar platform={item.row.platform} size={24} />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => (item.kind === 'idea' ? setIdeaDialog(item.idea) : onEditPost(item.row.post))}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate font-sans text-[14px] font-semibold text-ink">{title}</p>
                    {note && <p className="line-clamp-2 font-sans text-[12.5px] text-ink-muted">{note}</p>}
                  </button>
                  <div className="hidden w-[230px] shrink-0 items-center gap-2.5 md:flex">
                    {links > 0 && (
                      <span className="flex items-center gap-1 font-sans text-[12px] text-ink-muted">
                        <Link2 className="h-3 w-3" />
                        {links}
                      </span>
                    )}
                    {media > 0 && (
                      <span className="flex items-center gap-1 font-sans text-[12px] text-ink-muted">
                        <ImageIcon className="h-3 w-3" />
                        {media}
                      </span>
                    )}
                    <span className="truncate rounded-[3px] bg-[#F1EDE6] px-1.5 py-0.5 font-sans text-[11.5px] text-ink-muted">{source}</span>
                    <span className="shrink-0 font-mono text-[11px] text-[#8C857D]">{age(item.at)}</span>
                  </div>
                  <div className="flex shrink-0 items-center justify-end gap-2 sm:w-[160px]">
                    {item.kind === 'idea' ? (
                      <button
                        type="button"
                        onClick={() => openTurnInto(item.idea)}
                        className={cn(
                          'flex items-center gap-1.5 rounded-[4px] border-[1.5px] px-3 py-1.5 font-sans text-[12.5px] font-semibold',
                          isOpen ? 'border-flame bg-flame text-white' : 'border-ink bg-paper text-ink hover:bg-[#F1EDE6]',
                        )}
                      >
                        {t('turnInto')}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void schedule([item.row.post.id])}
                        title={t('scheduleHint')}
                        className="flex items-center gap-1.5 rounded-[4px] border-[1.5px] border-ink bg-paper px-3 py-1.5 font-sans text-[12.5px] font-semibold text-ink hover:bg-[#F1EDE6] disabled:opacity-60"
                      >
                        {t('schedule')}
                        <CalendarPlus className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" aria-label={t('more')} className="rounded-[3px] p-1 text-[#8C857D] hover:bg-[#F1EDE6] hover:text-ink">
                          <Ellipsis className="h-4 w-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => (item.kind === 'idea' ? setIdeaDialog(item.idea) : onEditPost(item.row.post))}>
                          <Pencil className="mr-2 h-3.5 w-3.5" />
                          {t('edit')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => (item.kind === 'idea' ? void deleteIdea(item.idea) : onDeletePost(item.row.post))}
                          className="text-danger"
                        >
                          <Trash2 className="mr-2 h-3.5 w-3.5" />
                          {t('delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {isOpen && item.kind === 'idea' && (
                  <div className="flex flex-col gap-2.5 px-4 pb-4 sm:pl-[154px]">
                    <p className="font-sans text-[13px] text-ink">{t('whichAccounts')}</p>
                    {socialAccounts.length === 0 ? (
                      <p className="font-sans text-[12.5px] text-ink-muted">{t('noAccounts')}</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {socialAccounts.map((a) => {
                          const on = chosen.has(a.id)
                          return (
                            <button
                              key={a.id}
                              type="button"
                              aria-pressed={on}
                              onClick={() =>
                                setChosen((prev) => {
                                  const next = new Set(prev)
                                  if (next.has(a.id)) next.delete(a.id)
                                  else next.add(a.id)
                                  return next
                                })
                              }
                              className={cn(
                                'flex items-center gap-1.5 rounded-[4px] border-[1.5px] px-2.5 py-1.5 font-sans text-[12.5px]',
                                on ? 'border-ink bg-paper font-semibold text-ink' : 'border-rule bg-[#F6F3EE] text-ink-muted hover:border-ink',
                              )}
                            >
                              <PlatformAvatar platform={a.platform} size={18} />
                              {accountLabel(a)}
                              {on ? <Check className="h-3 w-3 text-flame" /> : <Plus className="h-3 w-3 text-[#8C857D]" />}
                            </button>
                          )
                        })}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <RaisedButton
                        variant="primary"
                        disabled={chosen.size === 0 || busy !== null}
                        onClick={() => void convert(item.idea)}
                        className="px-3.5 py-2 font-sans text-[13px] font-semibold"
                      >
                        {busy === `convert:${item.idea.id}` ? t('creating') : t('createDrafts', { count: chosen.size })}
                      </RaisedButton>
                      <span className="font-sans text-[12px] text-[#8C857D]">{t('orAskAi', { title: item.idea.title })}</span>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {items.length > shown && (
            <button
              type="button"
              onClick={() => setShown(shown + PAGE)}
              className="w-full border-t border-rule py-3 font-sans text-[13px] font-semibold text-ink hover:bg-[#F6F3EE]"
            >
              {t('showMore', { count: items.length - shown })}
            </button>
          )}
        </div>
      )}

      <p className="flex items-start gap-2 font-sans text-[12.5px] text-ink-muted">
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-flame" />
        {t('aiNote')}
      </p>

      <IdeaDialog
        workspaceId={workspaceId}
        value={ideaDialog}
        onClose={() => setIdeaDialog(null)}
        onSaved={reloadIdeas}
      />

      <Dialog open={confirmMove} onOpenChange={(o) => !o && busy === null && setConfirmMove(false)}>
        <DialogContent className="w-[420px] max-w-[calc(100vw-2rem)] gap-0 rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_6px_0_0_theme(colors.lift)]">
          <DialogTitle className="font-sans text-[16px] font-bold text-ink">{t('confirmMove.title', { count: selectedDrafts.length })}</DialogTitle>
          <DialogDescription className="mt-2 font-sans text-[13px] text-ink-muted">{t('confirmMove.body')}</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <RaisedButton onClick={() => setConfirmMove(false)} disabled={busy !== null} className="px-3.5 py-2 font-sans text-[13px] font-semibold">
              {t('cancel')}
            </RaisedButton>
            <RaisedButton variant="primary" onClick={() => void moveToIdeas()} disabled={busy !== null} className="flex items-center gap-1.5 px-3.5 py-2 font-sans text-[13px] font-semibold">
              <Lightbulb className="h-3.5 w-3.5" />
              {busy === 'move' ? t('moving') : t('confirmMove.action', { count: selectedDrafts.length })}
            </RaisedButton>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDelete} onOpenChange={(o) => !o && busy === null && setConfirmDelete(false)}>
        <DialogContent className="w-[420px] max-w-[calc(100vw-2rem)] gap-0 rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_6px_0_0_theme(colors.lift)]">
          <DialogTitle className="font-sans text-[16px] font-bold text-ink">{t('confirmDelete.title', { count: selected.size })}</DialogTitle>
          <DialogDescription className="mt-2 font-sans text-[13px] text-ink-muted">{t('confirmDelete.body')}</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <RaisedButton onClick={() => setConfirmDelete(false)} disabled={busy !== null} className="px-3.5 py-2 font-sans text-[13px] font-semibold">
              {t('cancel')}
            </RaisedButton>
            <RaisedButton variant="primary" onClick={() => void deleteSelected()} disabled={busy !== null} className="flex items-center gap-1.5 px-3.5 py-2 font-sans text-[13px] font-semibold">
              <Trash2 className="h-3.5 w-3.5" />
              {busy === 'delete' ? t('deleting') : t('delete')}
            </RaisedButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function IdeaDialog({
  workspaceId,
  value,
  onClose,
  onSaved,
}: {
  workspaceId: string
  value: null | 'new' | PublicIdea
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const t = useTranslations('posts.backlog.dialog')
  const { user } = useAuth()
  const editing = value && value !== 'new' ? value : null
  const [title, setTitle] = React.useState('')
  const [notes, setNotes] = React.useState('')
  const [links, setLinks] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (!value) return
    setTitle(editing?.title ?? '')
    setNotes(editing?.notes ?? '')
    setLinks((editing?.links ?? []).join('\n'))
  }, [value, editing])

  async function save() {
    if (!user) return
    setSaving(true)
    try {
      const body = { title, notes, links: links.split(/\s+/).map((l) => l.trim()).filter(Boolean) }
      const res = await authed(user, editing ? `/api/workspace/${workspaceId}/ideas/${editing.id}` : `/api/workspace/${workspaceId}/ideas`, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      })
      const answer = (await res
        .json()
        // error-reporting: log-only — a body that will not parse falls back to the generic toast.
        .catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast.error(answer.error ?? t('failed'))
        return
      }
      toast.success(editing ? t('updated') : t('saved'))
      await onSaved()
      onClose()
    } catch (error) {
      reportHandledError(error, 'posts_backlog.save_idea')
      toast.error(t('failed'))
    } finally {
      setSaving(false)
    }
  }

  const field = 'w-full rounded-[4px] border border-rule bg-paper px-3 py-2 font-sans text-[13px] text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none'
  return (
    <Dialog open={value !== null} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="w-[560px] max-w-[calc(100vw-2rem)] gap-0 rounded-[4px] border-[1.5px] border-ink bg-paper p-0 shadow-[0_6px_0_0_theme(colors.lift)]">
        <div className="border-b border-rule px-5 py-4">
          <DialogTitle className="flex items-center gap-2 font-sans text-[16px] font-bold text-ink">
            <Lightbulb className="h-4 w-4 text-[#B07A00]" />
            {editing ? t('editTitle') : t('newTitle')}
          </DialogTitle>
          <DialogDescription className="mt-1 font-sans text-[12.5px] text-ink-muted">{t('lede')}</DialogDescription>
        </div>
        <div className="flex flex-col gap-3.5 px-5 py-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">{t('title')}</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={t('titlePlaceholder')} className={field} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">{t('notes')}</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} rows={5} placeholder={t('notesPlaceholder')} className={cn(field, 'resize-y')} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">{t('links')}</span>
            <textarea value={links} onChange={(e) => setLinks(e.target.value)} rows={2} placeholder="https://" className={cn(field, 'resize-y font-mono text-[12px]')} />
          </label>
        </div>
        <div className="flex justify-end gap-2 border-t border-rule px-5 py-3.5">
          <RaisedButton onClick={onClose} disabled={saving} className="px-3.5 py-2 font-sans text-[13px] font-semibold">
            {t('cancel')}
          </RaisedButton>
          <RaisedButton
            variant="primary"
            onClick={() => void save()}
            disabled={saving || (!title.trim() && !notes.trim() && !links.trim())}
            className="px-3.5 py-2 font-sans text-[13px] font-semibold"
          >
            {saving ? t('saving') : editing ? t('update') : t('save')}
          </RaisedButton>
        </div>
      </DialogContent>
    </Dialog>
  )
}
