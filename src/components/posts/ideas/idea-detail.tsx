'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ArrowLeft, ArrowRight, Check, CornerDownRight, FileText, Film, Lightbulb, Link2, Pencil, Trash2, X } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { flatButtonClass } from '@/components/ui/flat-button'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Link, useRouter } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import type { PublicIdea } from '@/lib/ideas/ideas'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { PlatformAvatar } from '../tables/platform-avatar'
import { getPlatformDisplayName } from '../shared/table-utils'
import {
  accountLabel,
  daysSince,
  draftState,
  draftSummary,
  draftsOf,
  fileName,
  isVideoUrl,
  longDate,
  needsMedia,
  networksList,
  savedBy,
} from './idea-model'
import { ideaHref, PromptBlock, useSavedByName } from './ideas-view'
import { ideasFetch } from './use-ideas'

/**
 * One idea's page (Pencil cGSeU open, K6Agla drafted): its notes, links and
 * media, and either "Turn into post" (pick the accounts, one draft each) or
 * what it became. `ideaId="new"` is the same page writing a new idea. It
 * replaces the old idea dialog and the account picker that opened under a row.
 */

const LABEL = 'font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-muted'
const FIELD =
  'w-full rounded-[4px] border border-rule-strong bg-white px-3 py-2 font-sans text-[14px] text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none'

type Load = 'loading' | 'ready' | 'notfound' | 'error'

function Section({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col">
      <div className="flex items-baseline justify-between gap-3 border-b border-rule pb-2">
        <h2 className={LABEL}>{label}</h2>
        {hint !== undefined && <span className="font-sans text-[12.5px] text-ink-soft">{hint}</span>}
      </div>
      <div className="pt-3">{children}</div>
    </section>
  )
}

export function IdeaDetail({
  workspaceId,
  ideaId,
  initialIdea = null,
}: {
  workspaceId: string
  ideaId: string
  /** Shown while the fresh copy loads (and what a render test starts from). */
  initialIdea?: PublicIdea | null
}) {
  const t = useTranslations('posts.ideas.detail')
  const tIdeas = useTranslations('posts.ideas')
  const locale = useLocale()
  const router = useRouter()
  const { user } = useAuth()
  const { scheduledPosts, refreshPosts, currentWorkspace } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const savedByName = useSavedByName()
  const isNew = ideaId === 'new'

  const [idea, setIdea] = React.useState<PublicIdea | null>(initialIdea)
  const [load, setLoad] = React.useState<Load>(isNew || initialIdea ? 'ready' : 'loading')
  const [editing, setEditing] = React.useState(isNew)
  const [title, setTitle] = React.useState('')
  const [notes, setNotes] = React.useState('')
  const [links, setLinks] = React.useState('')
  const [media, setMedia] = React.useState<string[]>([])
  const [saving, setSaving] = React.useState(false)
  const [chosen, setChosen] = React.useState<Set<string>>(new Set())
  const [converting, setConverting] = React.useState(false)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const [now] = React.useState(() => new Date())

  const listHref = `/workspace/${workspaceId}/posts?status=idea`

  const fill = (i: PublicIdea | null) => {
    setTitle(i?.title ?? '')
    setNotes(i?.notes ?? '')
    setLinks((i?.links ?? []).join('\n'))
    setMedia(i?.mediaUrls ?? [])
  }

  const fetchIdea = React.useCallback(async () => {
    if (!user || isNew) return null
    try {
      const res = await ideasFetch(user, `/api/workspace/${workspaceId}/ideas/${ideaId}`)
      if (res.status === 404) {
        setLoad('notfound')
        return null
      }
      if (!res.ok) throw new Error(`idea load ${res.status}`)
      const next = ((await res.json()) as { idea: PublicIdea }).idea
      setIdea(next)
      setLoad('ready')
      return next
    } catch (error) {
      reportHandledError(error, 'idea_page.load')
      setLoad('error')
      return null
    }
  }, [user, workspaceId, ideaId, isNew])

  React.useEffect(() => {
    void fetchIdea().then((loaded) => {
      // "Edit" from a list row's menu lands here already editing.
      if (loaded && new URLSearchParams(window.location.search).get('edit') === '1') {
        fill(loaded)
        setEditing(true)
      }
    })
  }, [fetchIdea])

  const drafts = React.useMemo(() => (idea ? draftsOf(idea, scheduledPosts) : []), [idea, scheduledPosts])
  const accounts = React.useMemo(() => socialAccounts.filter((a) => a.isActive !== false), [socialAccounts])
  const chosenAccounts = accounts.filter((a) => chosen.has(a.id))

  async function save() {
    if (!user) return
    setSaving(true)
    try {
      const body = {
        title,
        notes,
        links: links.split(/\s+/).map((l) => l.trim()).filter(Boolean),
        ...(isNew ? {} : { mediaUrls: media }),
      }
      const res = await ideasFetch(user, isNew ? `/api/workspace/${workspaceId}/ideas` : `/api/workspace/${workspaceId}/ideas/${ideaId}`, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify(body),
      })
      const answer = (await res
        .json()
        // error-reporting: log-only — a body that will not parse falls back to the generic toast.
        .catch(() => ({}))) as { idea?: PublicIdea; error?: string }
      if (!res.ok || !answer.idea) {
        toast.error(answer.error ?? t('failed'))
        return
      }
      toast.success(isNew ? t('saved') : t('updated'))
      if (isNew) {
        router.replace(ideaHref(workspaceId, answer.idea.id))
        return
      }
      setIdea(answer.idea)
      setEditing(false)
    } catch (error) {
      reportHandledError(error, 'idea_page.save')
      toast.error(t('failed'))
    } finally {
      setSaving(false)
    }
  }

  async function convert() {
    if (!user || !idea || chosen.size === 0) return
    setConverting(true)
    try {
      const res = await ideasFetch(user, `/api/workspace/${workspaceId}/ideas/${idea.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({ accountIds: [...chosen] }),
      })
      const body = (await res
        .json()
        // error-reporting: log-only — a body that will not parse falls back to the generic toast.
        .catch(() => ({}))) as { idea?: PublicIdea; postIds?: string[]; failed?: Array<{ error: string | null }>; error?: string }
      if (!res.ok || !body.idea) {
        toast.error(body.error ?? t('convertFailed'))
        return
      }
      toast.success(t('converted', { count: body.postIds?.length ?? 0 }), {
        description: body.failed?.length ? body.failed.map((f) => f.error).filter(Boolean).join(' ') : t('convertedHint'),
      })
      setChosen(new Set())
      setIdea(body.idea)
      await refreshPosts()
    } catch (error) {
      reportHandledError(error, 'idea_page.convert')
      toast.error(t('convertFailed'))
    } finally {
      setConverting(false)
    }
  }

  async function remove() {
    if (!user || !idea) return
    setDeleting(true)
    try {
      const res = await ideasFetch(user, `/api/workspace/${workspaceId}/ideas/${idea.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(`idea delete ${res.status}`)
      toast.success(t('deleted'))
      router.push(listHref)
    } catch (error) {
      reportHandledError(error, 'idea_page.delete')
      toast.error(t('deleteFailed'))
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  if (!currentWorkspace || load === 'loading') return <BrandedLoading variant="inline" />

  if (load === 'notfound' || load === 'error' || (!isNew && !idea)) {
    return (
      <PageShell bleed>
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <Lightbulb className="h-5 w-5 text-ink-warm" aria-hidden />
          <h1 className="font-ibm-plex text-[22px] font-light text-ink">{load === 'error' ? t('loadFailed') : t('notFoundTitle')}</h1>
          {load !== 'error' && <p className="max-w-[420px] font-sans text-[13px] text-ink-soft">{t('notFoundBody')}</p>}
          <Link href={listHref} className={flatButtonClass('neutral', 'sm', 'mt-2')}>
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('backToIdeas')}
          </Link>
        </div>
      </PageShell>
    )
  }

  const converted = Boolean(idea?.convertedAt)
  const by = idea ? savedBy(idea, user?.uid) : null
  const name = by ? (by.kind === 'you' ? user?.displayName || t('you') : savedByName(by)) : ''
  const savedLine = idea
    ? idea.fromPostId
      ? t('savedFromDraft', { name })
      : idea.surface === 'mcp'
        ? t('savedMcp', { name })
        : t('savedWeb', { name })
    : ''
  const edited =
    idea?.updatedAt && idea.createdAt && !converted && Date.parse(idea.updatedAt) - Date.parse(idea.createdAt) > 60_000
      ? t('edited', { date: longDate(idea.updatedAt, locale) })
      : null
  const waitingDays = daysSince(idea?.createdAt ?? null, now)
  const crumbTitle = isNew ? t('newTitle') : idea?.title
  const summary = draftSummary(drafts)
  const accountCount = new Set(drafts.map((d) => d.accountId)).size || idea?.convertedPostIds.length || 0
  const promptTargets = chosenAccounts.length ? networksList(chosenAccounts.map((a) => a.platform), t('and')) : t('aiAnyAccounts')

  return (
    <PageShell bleed>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="px-4 pb-10 pt-5 sm:px-6 md:px-7">
          {/* Breadcrumbs */}
          <nav className="flex min-w-0 items-center gap-2 font-sans text-[13px] text-ink-soft" aria-label="Breadcrumb">
            <Link href={listHref} aria-label={t('backToIdeas')} className="text-ink-warm hover:text-ink">
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <Link href={`/workspace/${workspaceId}/posts`} className="hover:text-ink">{t('posts')}</Link>
            <span className="text-ink-faint">/</span>
            <Link href={listHref} className="hover:text-ink">{t('ideas')}</Link>
            <span className="text-ink-faint">/</span>
            <span className="truncate font-medium text-ink">{crumbTitle}</span>
          </nav>

          {/* Head */}
          <header className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-4">
            <div className="min-w-0 flex-1">
              {idea && (
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-[3px] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em]',
                      converted ? 'bg-ok/10 text-ok' : 'bg-band text-ink-soft',
                    )}
                  >
                    {converted ? <Check className="h-3 w-3" /> : <Lightbulb className="h-3 w-3" />}
                    {converted ? t('chipDrafted') : t('chipOpen')}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
                    {converted ? t('accounts', { count: accountCount }) : t('noAccount')}
                  </span>
                </div>
              )}
              {editing ? (
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  autoFocus={isNew}
                  aria-label={t('title')}
                  placeholder={t('titlePlaceholder')}
                  className="mt-2 w-full border-b border-rule-strong bg-transparent pb-1 font-ibm-plex text-[28px] font-light leading-tight text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
                />
              ) : (
                <h1 className="mt-2 font-ibm-plex text-[30px] font-light leading-[1.15] tracking-[-0.01em] text-ink">{idea?.title}</h1>
              )}
              {idea && (
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-sans text-[13px] text-ink-soft">
                  <span>{savedLine}</span>
                  <span>{longDate(idea.createdAt, locale, true)}</span>
                  {edited && <span>{edited}</span>}
                  <span>
                    {converted
                      ? t('turnedInto', { date: longDate(idea.convertedAt, locale) })
                      : waitingDays === 0
                        ? t('waitingToday')
                        : t('waiting', { age: tIdeas('days', { count: waitingDays }) })}
                  </span>
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {editing ? (
                <>
                  <button
                    type="button"
                    onClick={() => (isNew ? router.push(listHref) : (fill(idea), setEditing(false)))}
                    disabled={saving}
                    className={flatButtonClass()}
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={saving || (!title.trim() && !notes.trim() && !links.trim() && media.length === 0)}
                    className={flatButtonClass('primary')}
                  >
                    {saving ? t('saving') : isNew ? t('save') : t('update')}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      fill(idea)
                      setEditing(true)
                    }}
                    className={flatButtonClass()}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {t('edit')}
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(true)} aria-label={t('delete')} className={flatButtonClass('neutral', 'sm', 'w-8 px-0')}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </header>

          <div className={cn('mt-6 grid gap-8', !isNew && 'lg:grid-cols-[minmax(0,1fr)_372px]')}>
            {/* Left: the idea */}
            <div className="flex min-w-0 flex-col gap-7">
              <Section
                label={t('notes')}
                hint={idea ? (converted ? t('notesCopied', { date: longDate(idea.convertedAt, locale) }) : t('notesHint')) : undefined}
              >
                {editing ? (
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={5000}
                    rows={7}
                    aria-label={t('notes')}
                    placeholder={t('notesPlaceholder')}
                    className={cn(FIELD, 'resize-y leading-[1.6]')}
                  />
                ) : idea?.notes ? (
                  <div className="flex flex-col gap-3 font-sans text-[15px] leading-[1.6] text-ink">
                    {idea.notes.split(/\n{2,}/).map((para, i) => (
                      <p key={i} className="whitespace-pre-line">{para}</p>
                    ))}
                  </div>
                ) : (
                  <p className="font-sans text-[13px] text-ink-muted">{t('noNotes')}</p>
                )}
              </Section>

              <Section label={editing ? t('linksLabel') : t('links')} hint={editing ? undefined : String(idea?.links.length ?? 0)}>
                {editing ? (
                  <textarea
                    value={links}
                    onChange={(e) => setLinks(e.target.value)}
                    rows={2}
                    aria-label={t('linksLabel')}
                    placeholder="https://"
                    className={cn(FIELD, 'resize-y font-mono text-[12.5px]')}
                  />
                ) : idea && idea.links.length > 0 ? (
                  <ul className="flex flex-col gap-1.5">
                    {idea.links.map((l) => (
                      <li key={l} className="flex min-w-0 items-center gap-2">
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-ink-warm" aria-hidden />
                        <a href={l} target="_blank" rel="noopener noreferrer" className="truncate font-mono text-[12.5px] text-ink hover:underline">
                          {l}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="font-sans text-[13px] text-ink-muted">{t('noLinks')}</p>
                )}
              </Section>

              {!isNew && (
                <Section label={t('media')} hint={media.length || idea?.mediaUrls.length ? t('mediaHint', { count: (editing ? media : idea?.mediaUrls ?? []).length }) : undefined}>
                  {(editing ? media : idea?.mediaUrls ?? []).length > 0 ? (
                    <div className="flex flex-wrap gap-2.5">
                      {(editing ? media : idea?.mediaUrls ?? []).map((url) => (
                        <figure key={url} className="relative flex w-[150px] flex-col gap-1.5">
                          <div className="relative h-[112px] w-[150px] overflow-hidden rounded-[6px] border border-rule bg-band">
                            {isVideoUrl(url) ? (
                              <span className="flex h-full w-full items-center justify-center bg-ink text-paper">
                                <Film className="h-5 w-5" aria-hidden />
                              </span>
                            ) : (
                              // eslint-disable-next-line @next/next/no-img-element -- user media on any storage host
                              <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
                            )}
                            {editing && (
                              <button
                                type="button"
                                onClick={() => setMedia((m) => m.filter((u) => u !== url))}
                                aria-label={t('removeMedia', { name: fileName(url) })}
                                className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-ink hover:bg-white"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <figcaption className="truncate font-mono text-[11px] text-ink-soft">{fileName(url)}</figcaption>
                        </figure>
                      ))}
                    </div>
                  ) : (
                    <p className="font-sans text-[13px] text-ink-muted">{t('noMedia')}</p>
                  )}
                </Section>
              )}

              {idea && !editing && (
                <Section label={t('drafts')} hint={String(converted ? drafts.length : 0)}>
                  {!converted ? (
                    <p className="flex items-start gap-2 font-sans text-[13.5px] text-ink-soft">
                      <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-warm" aria-hidden />
                      {t('draftsNone')}
                    </p>
                  ) : drafts.length === 0 ? (
                    <p className="font-sans text-[13.5px] text-ink-soft">{t('draftsGone')}</p>
                  ) : (
                    <>
                      <ul className="overflow-hidden rounded-[6px] border border-rule bg-white">
                        {drafts.map((post) => (
                          <DraftRow key={post.id} post={post} workspaceId={workspaceId} accounts={socialAccounts} />
                        ))}
                      </ul>
                      <p className="mt-3 font-sans text-[12.5px] text-ink-soft">{t('draftsFooter')}</p>
                    </>
                  )}
                </Section>
              )}
            </div>

            {/* Right: turn it into a post, or where it went */}
            {idea && !isNew && (
              <aside className="flex flex-col gap-4">
                {!converted ? (
                  <>
                    <div className="rounded-[8px] border border-rule bg-white p-4">
                      <h2 className={LABEL}>{t('turnTitle')}</h2>
                      <p className="mt-3 font-sans text-[13.5px] leading-[1.55] text-ink-soft">{t('turnBody')}</p>
                      {accounts.length === 0 ? (
                        <div className="mt-4 flex flex-col items-start gap-2">
                          <p className="font-sans text-[13px] text-ink-soft">{t('noAccounts')}</p>
                          <Link href={`/workspace/${workspaceId}/connections`} className={flatButtonClass()}>
                            {t('connect')}
                          </Link>
                        </div>
                      ) : (
                        <ul className="mt-4 overflow-hidden rounded-[6px] border border-rule">
                          {accounts.map((a, i) => {
                            const on = chosen.has(a.id)
                            const mediaNeeded = needsMedia(a.platform)
                            return (
                              <li key={a.id} className={cn(i > 0 && 'border-t border-rule')}>
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={on}
                                  onClick={() =>
                                    setChosen((prev) => {
                                      const next = new Set(prev)
                                      if (next.has(a.id)) next.delete(a.id)
                                      else next.add(a.id)
                                      return next
                                    })
                                  }
                                  className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors', on ? 'bg-band' : 'bg-white hover:bg-paper')}
                                >
                                  <span
                                    className={cn(
                                      'flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border',
                                      on ? 'border-ink bg-ink' : 'border-rule-strong bg-white',
                                    )}
                                  >
                                    {on && <Check className="h-3 w-3 text-white" />}
                                  </span>
                                  <PlatformAvatar platform={a.platform} size={22} />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate font-sans text-[13.5px] font-medium text-ink">{accountLabel(a)}</span>
                                    <span className="block font-mono text-[10.5px] text-ink-muted">{getPlatformDisplayName(a.platform)}</span>
                                  </span>
                                  {mediaNeeded &&
                                    (idea.mediaUrls.length > 0 ? (
                                      <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] text-ink-soft">
                                        {t('mediaReady', { count: idea.mediaUrls.length })}
                                        <Check className="h-3 w-3" />
                                      </span>
                                    ) : (
                                      <span className="shrink-0 font-mono text-[10.5px] text-flame">{t('needsMedia')}</span>
                                    ))}
                                </button>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                      <button
                        type="button"
                        onClick={() => void convert()}
                        disabled={chosen.size === 0 || converting}
                        className={flatButtonClass('primary', 'sm', 'mt-4 h-10 w-full text-[13.5px]')}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        {converting ? t('creating') : t('create', { count: chosen.size })}
                      </button>
                      <p className="mt-3 text-center font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">{t('createNote')}</p>
                    </div>

                    <div className="flex items-center gap-3 pt-1">
                      <span className="h-px flex-1 bg-rule" />
                      <span className={LABEL}>{t('aiDivider')}</span>
                      <span className="h-px flex-1 bg-rule" />
                    </div>
                    <p className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">{t('aiBody')}</p>
                    <PromptBlock text={t('aiPrompt', { title: idea.title, targets: promptTargets })} />
                  </>
                ) : (
                  <>
                    <div className="rounded-[8px] border border-rule bg-white p-4">
                      <h2 className={LABEL}>{t('wentTitle')}</h2>
                      <p className="mt-4 flex items-baseline gap-3">
                        <span className="font-ibm-plex text-[40px] font-light leading-none text-ink">{summary.total}</span>
                        <span className="font-sans text-[13.5px] text-ink-soft">{t('wentDrafts', { count: summary.total })}</span>
                      </p>
                      <dl className="mt-4 border-t border-rule">
                        {(
                          [
                            ['wentScheduled', summary.scheduled],
                            ['wentWaiting', summary.waiting],
                            ['wentPublished', summary.published],
                          ] as const
                        ).map(([key, n]) => (
                          <div key={key} className="flex items-center justify-between border-b border-rule py-2">
                            <dt className="font-sans text-[13.5px] text-ink">{t(key)}</dt>
                            <dd className="font-mono text-[12.5px] tabular-nums text-ink">{n}</dd>
                          </div>
                        ))}
                      </dl>
                      {summary.total > 0 && (
                        <Link href={`/workspace/${workspaceId}/posts`} className={flatButtonClass('neutral', 'sm', 'mt-4 h-10 w-full')}>
                          {t('seeAll', { count: summary.total })}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                    <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">{t('wentNote')}</p>
                  </>
                )}
              </aside>
            )}
          </div>
        </div>
      </div>

      <Dialog open={confirmDelete} onOpenChange={(o) => !o && !deleting && setConfirmDelete(false)}>
        <DialogContent className="w-[420px] max-w-[calc(100vw-2rem)] gap-0 rounded-[6px] border border-rule bg-white p-5">
          <DialogTitle className="font-sans text-[16px] font-semibold text-ink">{t('confirmTitle')}</DialogTitle>
          <DialogDescription className="mt-2 font-sans text-[13px] text-ink-soft">{t('confirmBody')}</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting} className={flatButtonClass()}>
              {t('cancel')}
            </button>
            <button type="button" onClick={() => void remove()} disabled={deleting} className={flatButtonClass('primary')}>
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? t('deleting') : t('delete')}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  )
}

/** One draft the idea became: its account, first line, state and the way in. */
function DraftRow({ post, workspaceId, accounts }: { post: ScheduledPost; workspaceId: string; accounts: SocialAccount[] }) {
  const t = useTranslations('posts.ideas.detail')
  const locale = useLocale()
  const account = accounts.find((a) => a.id === post.accountId)
  const state = draftState(post)
  const sent = state === 'scheduled' || state === 'published'
  const at = post.publishedAt ?? post.scheduledFor
  const when =
    sent && at
      ? `${new Date(at).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/,/g, '')} · ${new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })}`
      : state === 'pending'
        ? ''
        : t('state.needsYou')
  return (
    <li className="flex items-center gap-3 border-b border-rule px-3.5 py-2.5 last:border-b-0">
      <PlatformAvatar platform={post.platform ?? account?.platform ?? ''} size={22} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-mono text-[10.5px] text-ink-muted">
          {account ? accountLabel(account) : getPlatformDisplayName(post.platform ?? '')}
        </span>
        <span className="block truncate font-sans text-[13.5px] text-ink">{post.content.text.split('\n')[0]}</span>
      </span>
      <span className="hidden w-[140px] shrink-0 sm:block">
        <span className={cn('block font-sans text-[13px] font-medium', sent ? 'text-ink' : state === 'failed' ? 'text-danger' : 'text-flame')}>
          {t(`state.${state}`)}
        </span>
        {when && <span className="block font-mono text-[10.5px] text-ink-muted">{when}</span>}
      </span>
      <Link href={`/workspace/${workspaceId}/compose?postId=${post.id}`} className={flatButtonClass('neutral', 'xs')}>
        {sent ? t('openDraft') : t('reviewDraft')}
      </Link>
    </li>
  )
}
