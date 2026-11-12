'use client'

import React from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  ArrowDownUp,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  EyeOff,
  Eye,
  Ellipsis,
  FilePlus2,
  Image as ImageIcon,
  Lightbulb,
  Link2,
  Plus,
  Search,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { flatButtonClass } from '@/components/ui/flat-button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Link, useRouter } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import type { PublicIdea } from '@/lib/ideas/ideas'
import type { ScheduledPost } from '@/types/database'
import {
  addedLabel,
  daysSince,
  draftSummary,
  draftsOf,
  savedBy,
  savedByKey,
  splitIdeas,
  type Added,
  type SavedBy,
} from './idea-model'
import { copyText, ideasFetch } from './use-ideas'

/**
 * The Posts page's Ideas tab (Pencil yCUzr desktop, ZWTHe phone, MPRGt
 * empty): open ideas oldest first, then the ones drafted this month with
 * what they became. A row opens the idea's page, where "Turn into post" picks
 * the accounts (`posts/ideas/[ideaId]`).
 */

const DRAFTED_SHOWN = 5
const GRID = 'grid grid-cols-[40px_minmax(0,1fr)_170px_110px_120px_190px] items-center gap-x-3 px-4'
const HEAD = 'font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-muted'
const BAND = 'flex items-center justify-between gap-3 h-8 px-4 bg-band border-t border-rule font-mono text-[10.5px] uppercase tracking-[0.1em]'

export const ideaHref = (workspaceId: string, ideaId: string) => `/workspace/${workspaceId}/posts/ideas/${ideaId}`

type Sort = 'oldest' | 'newest'

export function useAddedText() {
  const t = useTranslations('posts.ideas')
  return (a: Added) =>
    a.kind === 'minutes' ? t('added.minutes', { count: a.count }) : a.kind === 'today' ? t('added.today') : a.kind === 'yesterday' ? t('added.yesterday') : a.text
}

export function useSavedByName() {
  const t = useTranslations('posts.ideas.savedBy')
  return (s: SavedBy) => (s.kind === 'ai' ? (s.name ?? t('ai')) : t(s.kind))
}

/** The "Saved by" cell: the AI client's own mark, or a person glyph. */
export function SavedByMark({ by, size = 16 }: { by: SavedBy; size?: number }) {
  if (by.kind === 'ai' && by.logo) {
    return <Image src={by.logo} alt="" width={size} height={size} className="shrink-0 rounded-[3px] object-contain" />
  }
  const Icon = by.kind === 'teammate' ? Users : User
  return <Icon className="shrink-0 text-ink-warm" style={{ width: size - 2, height: size - 2 }} aria-hidden />
}

function Attached({ idea, className }: { idea: PublicIdea; className?: string }) {
  const links = idea.links.length
  const media = idea.mediaUrls.length
  if (!links && !media) return <span className={cn('text-ink-faint', className)}>–</span>
  return (
    <span className={cn('inline-flex items-center gap-2.5 font-mono text-[11.5px] text-ink-soft', className)}>
      {links > 0 && (
        <span className="inline-flex items-center gap-1">
          <Link2 className="h-3 w-3 text-ink-warm" aria-hidden />
          {links}
        </span>
      )}
      {media > 0 && (
        <span className="inline-flex items-center gap-1">
          <ImageIcon className="h-3 w-3 text-ink-warm" aria-hidden />
          {media}
        </span>
      )}
    </span>
  )
}

function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={cn(
        'flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border',
        checked ? 'border-ink bg-ink' : 'border-rule-strong bg-white hover:border-ink',
      )}
    >
      {checked && <Check className="h-3 w-3 text-white" />}
    </button>
  )
}

export function IdeasView({
  workspaceId,
  ideas,
  reloadIdeas,
  posts,
  draftCount,
  onOpenDrafts,
}: {
  workspaceId: string
  /** Open and converted ideas (`useIdeas`). */
  ideas: PublicIdea[]
  reloadIdeas: () => Promise<void>
  /** The workspace's posts, to say what a drafted idea became. */
  posts: ScheduledPost[]
  draftCount: number
  onOpenDrafts: () => void
}) {
  const t = useTranslations('posts.ideas')
  const locale = useLocale()
  const router = useRouter()
  const { user } = useAuth()
  const addedText = useAddedText()
  const savedByName = useSavedByName()
  const [now] = React.useState(() => new Date())
  const [query, setQuery] = React.useState('')
  const [who, setWho] = React.useState<string>('anyone')
  const [sort, setSort] = React.useState<Sort>('oldest')
  const [hideDrafted, setHideDrafted] = React.useState(false)
  const [showAllDrafted, setShowAllDrafted] = React.useState(false)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = React.useState<PublicIdea[] | null>(null)
  const [deleting, setDeleting] = React.useState(false)

  const { open, draftedThisMonth } = React.useMemo(() => splitIdeas(ideas, now), [ideas, now])
  const by = React.useCallback((i: PublicIdea) => savedBy(i, user?.uid), [user?.uid])

  const people = React.useMemo(() => {
    const seen = new Map<string, SavedBy>()
    for (const i of ideas) {
      const s = by(i)
      if (!seen.has(savedByKey(s))) seen.set(savedByKey(s), s)
    }
    return [...seen.entries()]
  }, [ideas, by])

  const needle = query.trim().toLowerCase()
  const matches = React.useCallback(
    (i: PublicIdea) =>
      (who === 'anyone' || savedByKey(by(i)) === who) &&
      (!needle || [i.title, i.notes, i.source, ...i.links].filter(Boolean).join(' ').toLowerCase().includes(needle)),
    [who, needle, by],
  )
  const openRows = React.useMemo(() => {
    const rows = open.filter(matches)
    return rows.sort((a, b) => (sort === 'oldest' ? 1 : -1) * (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
  }, [open, matches, sort])
  const draftedRows = React.useMemo(() => (hideDrafted ? [] : draftedThisMonth.filter(matches)), [draftedThisMonth, matches, hideDrafted])
  const draftedShown = showAllDrafted ? draftedRows : draftedRows.slice(0, DRAFTED_SHOWN)

  // A selection only holds what is still on screen.
  React.useEffect(() => {
    setSelected((prev) => {
      const keys = new Set([...openRows, ...draftedShown].map((i) => i.id))
      const next = new Set([...prev].filter((k) => keys.has(k)))
      return next.size === prev.size ? prev : next
    })
  }, [openRows, draftedShown])

  if (ideas.length === 0) {
    return <IdeasEmpty workspaceId={workspaceId} draftCount={draftCount} onOpenDrafts={onOpenDrafts} />
  }

  const oldestDays = open.length ? Math.max(...open.map((i) => daysSince(i.createdAt, now))) : 0
  const ageText = oldestDays === 0 ? t('today') : t('days', { count: oldestDays })
  const visible = [...openRows, ...draftedShown]
  const allSelected = visible.length > 0 && visible.every((i) => selected.has(i.id))
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  async function remove(list: PublicIdea[]) {
    if (!user || list.length === 0) return
    setDeleting(true)
    try {
      const results = await Promise.all(
        list.map((i) => ideasFetch(user, `/api/workspace/${workspaceId}/ideas/${i.id}`, { method: 'DELETE' })),
      )
      const failed = results.filter((r) => !r.ok).length
      if (failed) toast.error(t('deleteFailed', { count: failed }))
      else toast.success(t('deleted', { count: results.length }))
      setSelected(new Set())
      await reloadIdeas()
    } catch (error) {
      reportHandledError(error, 'posts_ideas.delete')
      toast.error(t('deleteFailed', { count: list.length }))
    } finally {
      setDeleting(false)
      setConfirmDelete(null)
    }
  }

  const drafted = (idea: PublicIdea) => {
    const drafts = draftsOf(idea, posts)
    const sum = draftSummary(drafts)
    if (sum.total === 0) return t('draftedRow.gone')
    if (sum.published === sum.total) return t('draftedRow.published', { count: sum.total })
    const out = sum.scheduled + sum.published
    return out > 0 ? t('draftedRow.out', { count: sum.total, out }) : t('draftedRow.waiting', { count: sum.total })
  }

  const rowMenu = (idea: PublicIdea) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={t('more')} className="rounded-[4px] p-1 text-ink-warm hover:bg-band hover:text-ink">
          <Ellipsis className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => router.push(`${ideaHref(workspaceId, idea.id)}?edit=1`)}>{t('edit')}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setConfirmDelete([idea])} className="text-danger">
          <Trash2 className="mr-2 h-3.5 w-3.5" />
          {t('delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const titleCell = (idea: PublicIdea, done: boolean) => {
    const note = idea.notes && idea.notes !== idea.title ? idea.notes.replace(/\s+/g, ' ') : ''
    return (
      <Link href={ideaHref(workspaceId, idea.id)} className="group min-w-0 py-2.5">
        <span className="flex min-w-0 items-center gap-1.5">
          {done ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-ok" aria-hidden />
          ) : (
            <Lightbulb className="h-3.5 w-3.5 shrink-0 text-ink-warm" aria-hidden />
          )}
          <span className="truncate font-sans text-[13.5px] font-medium text-ink group-hover:underline">{idea.title || t('untitled')}</span>
          {idea.fromPostId && (
            <span className="shrink-0 rounded-[3px] bg-band px-1.5 py-px font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-soft">
              {t('fromDraft')}
            </span>
          )}
        </span>
        {note && <span className="mt-0.5 block truncate font-sans text-[12.5px] text-ink-soft">{note}</span>}
      </Link>
    )
  }

  return (
    <div className="flex flex-col gap-3 pt-4">
      {/* Toolbar */}
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-[4px] border border-rule-strong bg-white px-3 transition-colors focus-within:border-ink">
          <Search className="h-3.5 w-3.5 shrink-0 text-ink-warm" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className="w-full bg-transparent font-sans text-[13px] text-ink placeholder:text-ink-muted focus:outline-none"
          />
        </div>
        <Link href={ideaHref(workspaceId, 'new')} className={flatButtonClass('neutral', 'sm', 'h-9 md:hidden')}>
          <Plus className="h-3.5 w-3.5" />
          {t('newIdeaShort')}
        </Link>
        {people.length > 1 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={flatButtonClass('neutral', 'sm', 'hidden h-9 md:inline-flex')}>
                {who === 'anyone'
                  ? t('savedByFilter.anyone')
                  : t('savedByFilter.option', { name: savedByName(people.find(([k]) => k === who)?.[1] ?? { kind: 'you' }) })}
                <ChevronDown className="h-3 w-3 text-ink-warm" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setWho('anyone')}>{t('savedByFilter.anyone')}</DropdownMenuItem>
              {people.map(([key, s]) => (
                <DropdownMenuItem key={key} onSelect={() => setWho(key)}>
                  <span className="mr-2 inline-flex">
                    <SavedByMark by={s} size={14} />
                  </span>
                  {savedByName(s)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <button
          type="button"
          onClick={() => setSort(sort === 'oldest' ? 'newest' : 'oldest')}
          className={flatButtonClass('neutral', 'sm', 'hidden h-9 md:inline-flex')}
        >
          <ArrowDownUp className="h-3.5 w-3.5 text-ink-warm" />
          {t(`sort.${sort}`)}
        </button>
      </div>

      {/* Summary */}
      <div className="hidden items-center justify-between gap-3 py-1 md:flex">
        <p className="font-sans text-[13px] text-ink-soft">
          <span className="font-semibold text-ink">{t('summary.open', { count: open.length })}</span>
          {open.length > 0 && <> · {t('summary.oldest', { age: ageText })}</>} · {t('summary.hint')}
        </p>
        {draftedThisMonth.length > 0 && (
          <button
            type="button"
            onClick={() => setHideDrafted(!hideDrafted)}
            className="inline-flex items-center gap-1.5 font-sans text-[12.5px] text-ink-soft hover:text-ink"
          >
            {hideDrafted ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {hideDrafted ? t('showDrafted') : t('hideDrafted')}
          </button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-[6px] bg-ink px-3.5 py-2 text-paper">
          <span className="font-sans text-[13px] font-semibold">{t('selected', { count: selected.size })}</span>
          <button type="button" onClick={() => setSelected(new Set())} className="font-sans text-[12px] text-paper/60 hover:text-paper">
            {t('clear')}
          </button>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setConfirmDelete(visible.filter((i) => selected.has(i.id)))}
            className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-white/10 px-2.5 font-sans text-[12.5px] font-medium text-white hover:bg-white/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('delete')}
          </button>
        </div>
      )}

      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-[6px] border border-rule bg-white md:block" role="table">
        <div role="row" className={cn(GRID, 'h-9')}>
          <span role="columnheader" className="flex items-center">
            <Checkbox
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map((i) => i.id)))}
              label={t('selectAll')}
            />
          </span>
          <span role="columnheader" className={HEAD}>{t('columns.idea')}</span>
          <span role="columnheader" className={HEAD}>{t('columns.savedBy')}</span>
          <span role="columnheader" className={HEAD}>{t('columns.attached')}</span>
          <span role="columnheader" className={HEAD}>{t('columns.added')}</span>
          <span role="columnheader" aria-hidden />
        </div>

        {openRows.length > 0 && (
          <div role="row" className={BAND}>
            <span role="cell" className="text-ink-soft">{sort === 'oldest' ? t('groups.openOldest') : t('groups.openNewest')}</span>
            <span role="cell" className="normal-case tracking-normal text-ink-muted">{t('groups.openCount', { count: openRows.length })}</span>
          </div>
        )}
        {openRows.map((idea) => {
          const s = by(idea)
          return (
            <div key={idea.id} role="row" className={cn(GRID, 'border-t border-rule hover:bg-paper')}>
              <span role="cell" className="flex items-center">
                <Checkbox checked={selected.has(idea.id)} onChange={() => toggle(idea.id)} label={t('select', { title: idea.title })} />
              </span>
              <span role="cell" className="min-w-0">{titleCell(idea, false)}</span>
              <span role="cell" className="flex min-w-0 items-center gap-2 font-sans text-[13px] text-ink">
                <SavedByMark by={s} />
                <span className="truncate">{savedByName(s)}</span>
              </span>
              <span role="cell"><Attached idea={idea} /></span>
              <span role="cell" className="font-mono text-[12px] text-ink-soft">{addedText(addedLabel(idea.createdAt, now, locale))}</span>
              <span role="cell" className="flex items-center justify-end gap-1.5">
                <Link href={ideaHref(workspaceId, idea.id)} className={flatButtonClass('neutral', 'xs')}>
                  <FilePlus2 className="h-3.5 w-3.5" />
                  {t('turnInto')}
                </Link>
                {rowMenu(idea)}
              </span>
            </div>
          )
        })}
        {openRows.length === 0 && (
          <div className="border-t border-rule py-10 text-center font-sans text-[13px] text-ink-muted">{t('noMatches')}</div>
        )}

        {draftedRows.length > 0 && (
          <div role="row" className={BAND}>
            <span role="cell" className="text-ink-soft">{t('groups.drafted')}</span>
            {draftedRows.length > DRAFTED_SHOWN ? (
              <button
                type="button"
                onClick={() => setShowAllDrafted(!showAllDrafted)}
                className="normal-case tracking-normal text-ink-muted hover:text-ink"
              >
                {t('groups.draftedCount', { shown: draftedShown.length, total: draftedRows.length })}
              </button>
            ) : (
              <span role="cell" className="normal-case tracking-normal text-ink-muted">{t('groups.draftedAll', { count: draftedRows.length })}</span>
            )}
          </div>
        )}
        {draftedShown.map((idea) => {
          const s = by(idea)
          return (
            <div key={idea.id} role="row" className={cn(GRID, 'border-t border-rule hover:bg-paper')}>
              <span role="cell" className="flex items-center">
                <Checkbox checked={selected.has(idea.id)} onChange={() => toggle(idea.id)} label={t('select', { title: idea.title })} />
              </span>
              <span role="cell" className="min-w-0">{titleCell(idea, true)}</span>
              <span role="cell" className="flex min-w-0 items-center gap-2 font-sans text-[13px] text-ink">
                <SavedByMark by={s} />
                <span className="truncate">{savedByName(s)}</span>
              </span>
              <span role="cell"><Attached idea={idea} /></span>
              <span role="cell" className="font-mono text-[12px] text-ink-soft">{addedText(addedLabel(idea.createdAt, now, locale))}</span>
              <span role="cell" className="flex justify-end">
                <Link
                  href={ideaHref(workspaceId, idea.id)}
                  className="inline-flex items-center gap-1 whitespace-nowrap font-sans text-[12.5px] font-medium text-ink hover:text-flame"
                >
                  {drafted(idea)}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </span>
            </div>
          )
        })}

        <div className="flex items-center justify-between gap-3 border-t border-rule px-4 py-3">
          <p className="font-sans text-[12.5px] text-ink-soft">{t('footer')}</p>
          <Link href={ideaHref(workspaceId, 'new')} className="inline-flex shrink-0 items-center gap-1.5 font-sans text-[12.5px] font-medium text-ink hover:text-flame">
            <Plus className="h-3.5 w-3.5" />
            {t('addIdea')}
          </Link>
        </div>
      </div>

      {/* Phone list */}
      <div className="-mx-4 border-y border-rule bg-white sm:-mx-6 md:hidden">
        <div className="flex items-center justify-between px-4 py-2 font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-muted sm:px-6">
          <span>{sort === 'oldest' ? t('groups.mobileOpen', { count: openRows.length }) : t('groups.mobileOpenNewest', { count: openRows.length })}</span>
          {draftedRows.length > 0 && <span>{t('groups.mobileDrafted', { count: draftedRows.length })}</span>}
        </div>
        {[...openRows, ...draftedShown].map((idea) => {
          const s = by(idea)
          const note = idea.notes && idea.notes !== idea.title ? idea.notes.replace(/\s+/g, ' ') : ''
          const done = Boolean(idea.convertedAt)
          return (
            <div key={idea.id} className="flex items-start gap-3 border-t border-rule px-4 py-3 sm:px-6">
              <Link href={ideaHref(workspaceId, idea.id)} className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-sans text-[15px] font-medium leading-snug text-ink">
                  {done && <Check className="h-3.5 w-3.5 shrink-0 text-ok" aria-hidden />}
                  {idea.title || t('untitled')}
                </span>
                {note && <span className="mt-0.5 line-clamp-2 font-sans text-[13px] text-ink-soft">{note}</span>}
                <span className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-ink-muted">
                  <SavedByMark by={s} size={13} />
                  <span>{savedByName(s)}</span>
                  {idea.fromPostId && <span>· {t('fromDraft').toLowerCase()}</span>}
                  <span>· {addedText(addedLabel(idea.createdAt, now, locale))}</span>
                  <Attached idea={idea} className="ml-1 text-[11px]" />
                </span>
              </Link>
              {!done && (
                <Link
                  href={ideaHref(workspaceId, idea.id)}
                  aria-label={t('turnInto')}
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-rule bg-white text-ink"
                >
                  <FilePlus2 className="h-4 w-4" />
                </Link>
              )}
            </div>
          )
        })}
        {openRows.length === 0 && draftedShown.length === 0 && (
          <div className="border-t border-rule py-10 text-center font-sans text-[13px] text-ink-muted">{t('noMatches')}</div>
        )}
      </div>

      <Dialog open={confirmDelete !== null} onOpenChange={(o) => !o && !deleting && setConfirmDelete(null)}>
        <DialogContent className="w-[420px] max-w-[calc(100vw-2rem)] gap-0 rounded-[6px] border border-rule bg-white p-5">
          <DialogTitle className="font-sans text-[16px] font-semibold text-ink">
            {t('confirmDelete.title', { count: confirmDelete?.length ?? 0 })}
          </DialogTitle>
          <DialogDescription className="mt-2 font-sans text-[13px] text-ink-soft">{t('confirmDelete.body')}</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmDelete(null)} disabled={deleting} className={flatButtonClass()}>
              {t('confirmDelete.cancel')}
            </button>
            <button type="button" onClick={() => void remove(confirmDelete ?? [])} disabled={deleting} className={flatButtonClass('primary')}>
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? t('deleting') : t('delete')}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** The prompt block of the empty state and the idea page: dark, mono, with Copy prompt under it. */
export function PromptBlock({ text, className }: { text: string; className?: string }) {
  const t = useTranslations('posts.ideas')
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <p className="rounded-[6px] bg-ink px-3 py-2.5 font-mono text-[12px] leading-[1.55] text-paper">{text}</p>
      <button
        type="button"
        onClick={async () => {
          if (await copyText(text)) toast.success(t('copied'))
          else toast.error(t('copyFailed'))
        }}
        className={flatButtonClass('neutral', 'sm', 'self-start')}
      >
        <Copy className="h-3.5 w-3.5" />
        {t('copyPrompt')}
      </button>
    </div>
  )
}

/** No ideas at all (MPRGt): three ways one gets here. */
function IdeasEmpty({ workspaceId, draftCount, onOpenDrafts }: { workspaceId: string; draftCount: number; onOpenDrafts: () => void }) {
  const t = useTranslations('posts.ideas.empty')
  const tIdeas = useTranslations('posts.ideas')
  const step = 'font-mono text-[11px] text-flame'
  const title = 'font-sans text-[14px] font-semibold text-ink'
  const body = 'font-sans text-[13px] leading-[1.55] text-ink-soft'
  return (
    <div className="mt-5 rounded-[8px] border border-rule bg-white px-6 py-8 sm:px-12 sm:py-11">
      <span className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-rule bg-white">
        <Lightbulb className="h-4 w-4 text-ink" aria-hidden />
      </span>
      <h2 className="mt-4 font-ibm-plex text-[26px] font-light leading-tight text-ink">{t('title')}</h2>
      <p className="mt-2 max-w-[620px] font-sans text-[14px] leading-[1.55] text-ink-soft">{t('body')}</p>
      <div className="mt-7 grid border-t border-rule md:grid-cols-3">
        <div className="flex flex-col gap-2 py-6 md:pr-6">
          <span className={step}>01</span>
          <h3 className={title}>{t('aiTitle')}</h3>
          <p className={body}>{t('aiBody')}</p>
          <PromptBlock text={t('aiPrompt')} className="mt-2" />
        </div>
        <div className="flex flex-col gap-2 border-t border-rule py-6 md:border-l md:border-t-0 md:px-6">
          <span className={step}>02</span>
          <h3 className={title}>{t('moveTitle')}</h3>
          <p className={body}>{t('moveBody')}</p>
          <div aria-hidden className="mt-2 flex items-center gap-3 self-start rounded-[6px] bg-ink px-3 py-2 text-paper">
            <span className="font-sans text-[12.5px] font-semibold">{t('moveSelected')}</span>
            <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-white/25 px-2 py-1 font-sans text-[12px]">
              <Lightbulb className="h-3 w-3" />
              {t('moveAction')}
            </span>
          </div>
          <button type="button" onClick={onOpenDrafts} className="inline-flex items-center gap-1 self-start font-sans text-[13px] font-medium text-ink hover:text-flame">
            {t('openDrafts', { count: draftCount })}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex flex-col gap-2 border-t border-rule py-6 md:border-l md:border-t-0 md:pl-6">
          <span className={step}>03</span>
          <h3 className={title}>{t('writeTitle')}</h3>
          <p className={body}>{t('writeBody')}</p>
          <Link href={ideaHref(workspaceId, 'new')} className={flatButtonClass('neutral', 'sm', 'mt-1 self-start')}>
            <Plus className="h-3.5 w-3.5" />
            {tIdeas('newIdea')}
          </Link>
        </div>
      </div>
    </div>
  )
}

const BANNER_WINDOW = 24 * 3_600_000
const bannerKey = (workspaceId: string) => `antwork:ideas-banner-dismissed:${workspaceId}`

/**
 * "ChatGPT saved “…” 12 min ago": the newest idea an AI saved in the last day,
 * once, until dismissed (remembered in this browser).
 */
export function IdeasBanner({ workspaceId, ideas }: { workspaceId: string; ideas: PublicIdea[] }) {
  const t = useTranslations('posts.ideas')
  const locale = useLocale()
  const addedText = useAddedText()
  const savedByName = useSavedByName()
  const [now] = React.useState(() => new Date())
  const [dismissed, setDismissed] = React.useState<string | null>(null)
  React.useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(bannerKey(workspaceId)))
    } catch {
      // error-reporting: log-only — storage blocked; the banner simply shows.
      setDismissed(null)
    }
  }, [workspaceId])

  const latest = React.useMemo(
    () =>
      ideas
        .filter((i) => i.surface === 'mcp' && !i.convertedAt && i.createdAt && now.getTime() - Date.parse(i.createdAt) < BANNER_WINDOW)
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0] ?? null,
    [ideas, now],
  )
  if (!latest || dismissed === latest.id) return null
  const s = savedBy(latest, null)
  const ago = addedText(addedLabel(latest.createdAt, now, locale))

  const dismiss = () => {
    setDismissed(latest.id)
    try {
      window.localStorage.setItem(bannerKey(workspaceId), latest.id)
    } catch {
      // error-reporting: log-only — storage blocked; it stays dismissed for this visit.
    }
  }

  return (
    <div className="mb-4 flex items-center gap-3 rounded-[6px] border border-rule bg-white px-4 py-3">
      <SavedByMark by={s} size={20} />
      <p className="min-w-0 flex-1 font-sans text-[13px] text-ink-soft">
        <span className="font-semibold text-ink">
          {t('banner.saved', { source: savedByName(s), title: latest.title, ago: ago.charAt(0).toLowerCase() + ago.slice(1) })}
        </span>{' '}
        <span className="hidden sm:inline">{t('banner.hint')}</span>
      </p>
      <Link href={ideaHref(workspaceId, latest.id)} className={flatButtonClass('neutral', 'xs')}>
        {t('banner.open')}
      </Link>
      <button type="button" onClick={dismiss} aria-label={t('banner.dismiss')} className="rounded-[4px] p-1 text-ink-warm hover:bg-band hover:text-ink">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
