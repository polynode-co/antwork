'use client'

import { billingHref } from '@/lib/billing/billing-link'
import { useEffect, useMemo, useState } from 'react'
import { useLocale } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import { doc, getDoc } from 'firebase/firestore'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  Clock3,
  Copy,
  CornerDownRight,
  Ellipsis,
  ExternalLink,
  FilePenLine,
  Hourglass,
  Pause,
  Pencil,
  Play,
  Trash2,
  Webhook,
  Wand2,
} from 'lucide-react'
import { Link } from '@/i18n/routing'
import { db } from '@/lib/firebase'
import { reportHandledError } from '@/lib/error-reporting'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { PublicRoutine, PublicRoutineRun } from '@/lib/routines/routines'
import { MAX_ROUTINE_BRIEF } from '@/lib/routines/cadence'
import { accountLabel, RoutineNotFound } from './routine-form-page'
import { setupTabFor, type SetupAi } from './routine-panels'
import { clientLabel, nextRunLabel, platformName, problemReason, routineSentence } from './routine-sentence'
import { outcomeLabel, routineAi, runTone, runTotals, shortCadence, shortReason, timeOfDay, dueStamp } from './routine-summary'
import { DeleteRoutineDialog, RoutineSetupDialog } from './routine-dialogs'
import { AiLogo, PlatformIcon, RoutineSwitch } from './routine-visuals'
import { useRoutines } from './use-routines'
import { ListenWarning } from './listen-warning'

/**
 * One routine (Pencil mWGhu): its sentence and switch, what its kept runs
 * made, the run history (a run opens to the posts it made, read live from
 * Firestore, which every workspace member may read), and on the right its
 * plan: brief, schedule, accounts, what each run may do and how it runs.
 *
 * Totals cover the runs the routine keeps (the last 20, `MAX_RUNS_KEPT`), and
 * say so. `?setup=1` opens "Set it up in your AI"; `?setup=saved` is the
 * hand-off right after a new routine is saved.
 */

type Translate = (key: string, values?: Record<string, string | number>) => string

const PAGE = 6
const label = 'font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted'
const HEAD = 'font-mono text-[10px] tracking-[0.12em] uppercase text-ink-muted'
const COLS = 'grid grid-cols-[150px_120px_130px_minmax(0,1fr)_56px_56px_24px] items-center gap-x-3'
// The same columns, from lg up only: a run reads as stacked lines on a phone.
const ROW_LG = 'lg:grid lg:grid-cols-[150px_120px_130px_minmax(0,1fr)_56px_56px_24px] lg:items-center'

export function RoutineDetailPage({ workspaceId, routineId }: { workspaceId: string; routineId: string }) {
  const { authLoading, rows, busy, ais, toggle, remove, runNow, tr: t } = useRoutines(workspaceId)
  const { socialAccounts } = useSocialAccounts()
  const params = useSearchParams()
  const router = useRouter()
  const locale = useLocale()
  const setupParam = params.get('setup')
  const [setupOpen, setSetupOpen] = useState(setupParam === '1' || setupParam === 'saved')
  const [deleting, setDeleting] = useState(false)

  const platformOf = useMemo(() => {
    const map = new Map(socialAccounts.map((a) => [a.id, a.platform as string]))
    return (id: string) => map.get(id)
  }, [socialAccounts])

  if (authLoading || rows === null) return <BrandedLoading />
  const r = rows.find((x) => x.id === routineId)
  if (!r) return <RoutineNotFound workspaceId={workspaceId} t={t} />

  const list = `/workspace/${workspaceId}/routines`
  const editHref = `${list}/${r.id}/edit`
  const aiParam = params.get('ai')
  // `?ai=` names the AI the routine was just set up for; one the account has not used yet still picks its tab.
  const setupAi: SetupAi | null =
    ais.find((a) => a.id === aiParam) ?? (aiParam && setupTabFor(aiParam) !== 'other' ? { id: aiParam, name: '', logo: '' } : null) ?? ais[0] ?? null
  const ai = routineAi(r, t)
  const setupAiName = ai.antwork || ai.logo ? ai.name : setupAi?.name || ai.name
  const on = r.status === 'active'
  const totals = runTotals(r.runs)

  const closeSetup = (open: boolean) => {
    setSetupOpen(open)
    if (!open && setupParam) router.replace(`${list}/${r.id}`)
  }

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="px-4 sm:px-6 md:px-7 pt-5 md:pt-6 pb-12">
          <nav aria-label={t('detail.breadcrumb')} className="flex items-center gap-2 font-sans text-[13px] text-ink-soft">
            <Link href={list} className="hover:text-ink">
              {t('title')}
            </Link>
            <ChevronRight className="w-3.5 h-3.5 text-ink-muted" aria-hidden />
            <span className="text-ink truncate">{r.name}</span>
          </nav>

          <div className="mt-5 grid xl:grid-cols-[minmax(0,1fr)_340px] gap-x-8 gap-y-8 items-start">
            <div className="flex flex-col gap-6 min-w-0">
              <header className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="font-ibm-plex font-light text-[26px] leading-[1.15] tracking-[-0.01em] text-ink">{r.name}</h1>
                  <span className="inline-flex items-center gap-2 h-7 pl-1.5 pr-2.5 bg-white border border-rule rounded-[6px]">
                    <RoutineSwitch on={on} disabled={busy === r.id} onToggle={() => void toggle(r)} label={on ? t('form.pause') : t('form.resume')} />
                    <span className="font-sans text-[12.5px] text-ink">{on ? t('detail.on') : t('detail.off')}</span>
                  </span>
                </div>
                <p className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">{routineSentence(r, { locale, t, platformOf })}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1 xl:hidden">
                  {headerActions()}
                </div>
              </header>

              {r.warning && (
                <ListenWarning
                  routine={{ ...r, warning: r.warning }}
                  named={false}
                  locale={locale}
                  t={t}
                  action={
                    <button type="button" onClick={() => setSetupOpen(true)} className={flatButtonClass()}>
                      {t('listenWarning.cta')}
                    </button>
                  }
                />
              )}

              {r.statusReason === 'plan' && (
                <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-white border border-rule rounded-[8px]">
                  <CircleAlert className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden />
                  <span className="font-sans text-[13px] text-ink-soft flex-1 min-w-0">{t('pausedForPlan')}</span>
                  <Link href={billingHref({ plan: 'builder', reason: 'routines', workspaceId }) as never} className={flatButtonClass()}>
                    {t('upgrade')}
                  </Link>
                </div>
              )}

              <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-5">
                <Stat label={t('detail.stats.ran')} value={totals.ran} sub={totals.window ? t('detail.stats.ranSub', { count: totals.window }) : t('neverRan')} />
                <Stat label={t('detail.stats.posts')} value={totals.posts} sub={t('detail.stats.postsSub', { count: r.accountIds.length })} />
                <Stat label={t('detail.stats.scheduled')} value={totals.scheduled} sub={t('detail.stats.inTheseRuns')} />
                <Stat label={t('detail.stats.published')} value={totals.published} sub={t('detail.stats.inTheseRuns')} />
              </dl>

              <RunHistory routine={r} workspaceId={workspaceId} accounts={socialAccounts} locale={locale} t={t} />
            </div>

            <aside className="flex flex-col min-w-0">
              <div className="hidden xl:flex flex-wrap items-center justify-end gap-2 pb-4">
                {headerActions()}
              </div>
              <SidePanel routine={r} accounts={socialAccounts} editHref={editHref} locale={locale} t={t} />
            </aside>
          </div>
        </div>
      </div>

      <RoutineSetupDialog
        routine={r}
        open={setupOpen}
        onOpenChange={closeSetup}
        ai={setupAi}
        justSaved={setupParam === 'saved'}
        locale={locale}
        changeTokenHref={`${editHref}?focus=trigger`}
        t={t}
      />
      <DeleteRoutineDialog
        open={deleting}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          if (await remove(r)) router.push(list)
        }}
        t={t}
      />
    </PageShell>
  )

  function headerActions() {
    const routine = r!
    return (
      <>
        <Link href={editHref} className={flatButtonClass()}>
          <Pencil className="w-3.5 h-3.5" />
          {t('menu.edit')}
        </Link>
        <button type="button" onClick={() => setSetupOpen(true)} className={flatButtonClass()}>
          {routine.trigger?.kind === 'webhook' ? <Webhook className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
          {routine.trigger?.kind === 'webhook' ? t('menu.setup') : t('detail.setupIn', { ai: setupAiName })}
        </button>
        <button
          type="button"
          disabled={!on || busy === routine.id}
          title={on ? undefined : t('menu.runNowPaused')}
          onClick={() => void runNow(routine, () => setSetupOpen(true))}
          className={flatButtonClass('primary')}
        >
          <Play className="w-3.5 h-3.5" />
          {t('menu.runNow')}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={t('menu.label')} className={flatButtonClass('neutral', 'sm', 'w-8 px-0')}>
            <Ellipsis className="w-4 h-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => void toggle(routine)}>
              {on ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {on ? t('form.pause') : t('form.resume')}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
              <Trash2 className="w-3.5 h-3.5" />
              {t('form.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }
}

function Stat({ label: l, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <dt className={label}>{l}</dt>
      <dd className="font-ibm-plex font-light text-[28px] leading-none text-ink tabular-nums">{value}</dd>
      <dd className="font-sans text-[12.5px] text-ink-soft">{sub}</dd>
    </div>
  )
}

type Account = { id: string; platform: string; accountName?: string; accountHandle?: string }

function RunHistory(props: { routine: PublicRoutine; workspaceId: string; accounts: Account[]; locale: string; t: Translate }) {
  const { routine: r, t } = props
  const [shown, setShown] = useState(PAGE)
  // The newest run that made posts opens on arrival, as the design shows it.
  const [open, setOpen] = useState<string | null>(() => r.runs.find((x) => x.posts > 0)?.id ?? null)
  const runs = r.runs.slice(0, shown)
  return (
    <section className="flex flex-col gap-3" aria-label={t('detail.history.title')}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-sans text-[14px] font-medium text-ink">{t('detail.history.title')}</h2>
        <span className="font-sans text-[12.5px] text-ink-muted">{t('detail.history.kept', { count: 20 })}</span>
      </div>
      <div className="bg-white border border-rule rounded-[8px] overflow-hidden">
        <div className={cn(COLS, 'hidden lg:grid px-4 h-[34px] border-b border-rule')}>
          <span className={HEAD}>{t('detail.history.due')}</span>
          <span className={HEAD}>{t('detail.history.outcome')}</span>
          <span className={HEAD}>{t('detail.history.started')}</span>
          <span className={HEAD}>{t('detail.history.posts')}</span>
          <span className={cn(HEAD, 'text-right')}>{t('detail.history.sched')}</span>
          <span className={cn(HEAD, 'text-right')}>{t('detail.history.publ')}</span>
          <span />
        </div>
        {r.runs.length === 0 && <p className="px-4 py-6 font-sans text-[13px] text-ink-muted">{t('runs.empty')}</p>}
        {runs.map((run) => (
          <RunRow
            key={run.id}
            run={run}
            routine={r}
            open={open === run.id}
            onToggle={() => setOpen(open === run.id ? null : run.id)}
            workspaceId={props.workspaceId}
            accounts={props.accounts}
            locale={props.locale}
            t={t}
          />
        ))}
        {r.runs.length > 0 && (
          <div className="flex items-center justify-between gap-3 px-4 h-[40px] border-t border-rule">
            <span className="font-sans text-[12.5px] text-ink-soft">{t('detail.history.showing', { shown: runs.length, total: r.runs.length })}</span>
            {shown < r.runs.length && (
              <button type="button" onClick={() => setShown(shown + PAGE)} className="font-sans text-[13px] text-ink hover:underline">
                {t('detail.history.loadMore')}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function RunRow(props: {
  run: PublicRoutineRun
  routine: PublicRoutine
  open: boolean
  onToggle: () => void
  workspaceId: string
  accounts: Account[]
  locale: string
  t: Translate
}) {
  const { run, routine: r, t, locale } = props
  const zone = r.cadence.timezone
  const tone = runTone(run)
  const Icon = tone === 'ok' ? CircleCheck : tone === 'bad' ? CircleAlert : Clock3
  const bad = tone === 'bad'
  const client = run.client ? clientLabel(run.client) : null
  const started = run.startedAt ?? run.firedAt
  const waiting = r.mode === 'draft' && run.posts > 0 && run.scheduled === 0 && run.published === 0
  const postsText = bad
    ? problemReason(run, r, t)
    : run.posts === 0
      ? t('detail.history.noPosts')
      : waiting
        ? t('detail.history.waiting', { count: run.posts })
        : t('detail.history.postsCount', { count: run.posts })
  const expandable = run.posts > 0
  return (
    <div className="border-b border-rule last:border-b-0">
      <div
        onClick={expandable ? props.onToggle : undefined}
        className={cn(
          'flex flex-col gap-1.5 lg:gap-x-3 px-4 py-3 lg:py-0 lg:min-h-[44px]',
          ROW_LG,
          bad && 'bg-[#FDF5F2]',
          expandable && 'cursor-pointer hover:bg-band/60',
        )}
      >
        <span className="font-mono text-[11.5px] text-ink">{run.dueAt ? dueStamp(run.dueAt, zone, locale) : t('runs.offSchedule')}</span>
        <span className={cn('flex items-center gap-1.5 font-sans text-[12.5px]', bad ? 'text-danger' : 'text-ink')}>
          <Icon className={cn('w-3.5 h-3.5 shrink-0', tone === 'ok' ? 'text-[#22A06B]' : bad ? 'text-danger' : 'text-[#E8A23A]')} aria-hidden />
          {outcomeLabel(run, t)}
        </span>
        <span className="font-mono text-[11px] text-ink-muted truncate">{started ? [timeOfDay(started, zone, locale), client].filter(Boolean).join(' · ') : '–'}</span>
        <span className="flex items-center gap-3 min-w-0">
          <span className={cn('font-sans text-[12.5px] truncate', bad ? 'text-ink-soft' : 'text-ink')} title={bad ? shortReason(run, t) : undefined}>
            {postsText}
          </span>
          {run.sessionUrl && !props.open && (
            <a href={run.sessionUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="flex items-center gap-0.5 shrink-0 font-sans text-[12px] text-ink-soft hover:text-ink">
              {t('detail.history.session')}
              <ArrowUpRight className="w-3 h-3" aria-hidden />
            </a>
          )}
        </span>
        <span className="hidden lg:block font-mono text-[11.5px] text-ink text-right">{bad ? '–' : run.scheduled}</span>
        <span className="hidden lg:block font-mono text-[11.5px] text-ink text-right">{bad ? '–' : run.published}</span>
        <span className="hidden lg:flex justify-end text-ink-muted">
          {expandable && (props.open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />)}
        </span>
      </div>
      {props.open && expandable && <RunPosts run={run} routine={r} workspaceId={props.workspaceId} accounts={props.accounts} waiting={waiting} t={t} />}
    </div>
  )
}

type RunPost = { id: string; text: string; accountId: string | null; platform: string | null; status: string | null; gone: boolean }

/** The posts a run made, read when the run opens. Deleted posts stay as a quiet line. */
function RunPosts(props: { run: PublicRoutineRun; routine: PublicRoutine; workspaceId: string; accounts: Account[]; waiting: boolean; t: Translate }) {
  const { run, t } = props
  const [posts, setPosts] = useState<RunPost[] | null>(null)
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const snaps = await Promise.all(run.postIds.map((id) => getDoc(doc(db, 'posts', id))))
        if (cancelled) return
        setPosts(
          snaps.map((s) => {
            const d = s.data() as { content?: { text?: string }; accountId?: string; platform?: string; status?: string; deletedAt?: unknown } | undefined
            return {
              id: s.id,
              text: d?.content?.text ?? '',
              accountId: d?.accountId ?? null,
              platform: d?.platform ?? null,
              status: d?.status ?? null,
              gone: !s.exists() || !!d?.deletedAt,
            }
          }),
        )
      } catch (error) {
        // Reported: a member reading their own workspace's posts; a refusal is our rules or our ids.
        reportHandledError(error, 'ui.routines.run_posts')
        if (!cancelled) setPosts([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [run.postIds])

  const ai = run.client ? clientLabel(run.client) : routineAi(props.routine, t).name
  const accountOf = (id: string | null) => props.accounts.find((a) => a.id === id)
  return (
    <div className="flex flex-col bg-band/40 border-t border-rule">
      {posts === null && <p className="px-4 py-3 pl-10 font-sans text-[12.5px] text-ink-muted">{t('detail.history.loadingPosts')}</p>}
      {posts?.map((p) => {
        const account = accountOf(p.accountId)
        const platform = p.platform ?? account?.platform ?? null
        return (
          <div key={p.id} className="flex flex-wrap lg:flex-nowrap items-center gap-x-3 gap-y-1 px-4 py-2.5 pl-6 border-b border-rule">
            <CornerDownRight className="w-3.5 h-3.5 shrink-0 text-ink-muted" aria-hidden />
            {platform && <PlatformIcon platform={platform} size={14} />}
            <span className={cn('flex-1 min-w-0 font-sans text-[13px] truncate', p.gone ? 'text-ink-muted italic' : 'text-ink')}>
              {p.gone ? t('detail.history.postGone') : p.text || platformName(platform ?? '')}
            </span>
            {account && <span className="hidden md:block shrink-0 font-sans text-[12.5px] text-ink-soft truncate max-w-[160px]">{accountLabel(account)}</span>}
            {!p.gone && p.status && (
              <span className="flex items-center gap-1.5 shrink-0 font-sans text-[12.5px] text-ink">
                {p.status === 'draft' || p.status === 'pending_approval' ? <Hourglass className="w-3.5 h-3.5 text-ink-muted" aria-hidden /> : <FilePenLine className="w-3.5 h-3.5 text-ink-muted" aria-hidden />}
                {t(`detail.postStatus.${['draft', 'pending_approval', 'scheduled', 'published', 'failed', 'waiting_in_app'].includes(p.status) ? p.status : 'draft'}`)}
              </span>
            )}
            {!p.gone && (
              <Link href={`/workspace/${props.workspaceId}/compose?postId=${p.id}`} className="flex items-center gap-1 shrink-0 font-sans text-[12.5px] font-medium text-ink hover:underline">
                {t('detail.history.open')}
                <ArrowRight className="w-3 h-3" aria-hidden />
              </Link>
            )}
          </div>
        )
      })}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 pl-10">
        <span className="font-sans text-[12.5px] text-ink-soft">{t('detail.history.madeBy', { count: run.posts, ai })}</span>
        <span className="flex items-center gap-3">
          {run.sessionUrl && (
            <a href={run.sessionUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-sans text-[12.5px] font-medium text-ink hover:underline">
              {t('runsExtra.watch')}
              <ArrowUpRight className="w-3 h-3" aria-hidden />
            </a>
          )}
          {props.waiting && (
            <Link href={`/workspace/${props.workspaceId}/posts`} className={flatButtonClass()}>
              {t('detail.history.review', { count: run.posts })}
            </Link>
          )}
        </span>
      </div>
    </div>
  )
}

function SideBlock(props: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 py-4 border-t border-rule">
      <div className="flex items-center justify-between gap-3">
        <h3 className={label}>{props.title}</h3>
        {props.action}
      </div>
      {props.children}
    </section>
  )
}

function SidePanel(props: { routine: PublicRoutine; accounts: Account[]; editHref: string; locale: string; t: Translate }) {
  const { routine: r, t, locale } = props
  const [copied, setCopied] = useState(false)
  const kind = r.trigger?.kind ?? 'own_scheduler'
  const ai = routineAi(r, t)
  const editLink = (focus?: string) => (
    <Link href={`${props.editHref}${focus ? `?focus=${focus}` : ''}`} className="font-sans text-[12.5px] text-ink hover:underline">
      {focus ? t('detail.side.change') : t('detail.side.edit')}
    </Link>
  )
  const prompt = kind === 'claude_routine' ? t('triggerSetup.claudePrompt') : kind === 'chatgpt_events' ? t('triggerSetup.chatgptPrompt', { id: r.id }) : null
  const copy = async () => {
    if (!prompt) return
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // error-reporting: log-only — a browser that refuses the clipboard; "Set up" shows the prompt.
    }
  }
  const next = r.status === 'active' ? nextRunLabel(r.nextDueAt, r.cadence.timezone, { locale, t }) : ''
  const created = r.createdAt ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(r.createdAt)) : null
  const howBody =
    kind === 'claude_routine'
      ? t('howItRuns.startsSub', { ai: 'Claude' })
      : kind === 'chatgpt_events'
        ? t('howItRuns.chatgptSub')
        : kind === 'webhook'
          ? t('triggers.hints.webhook')
          : t('howItRuns.ownNext2')

  return (
    <div className="flex flex-col">
      <SideBlock title={t('detail.side.instructions')} action={editLink()}>
        <p className="font-sans text-[13.5px] leading-[1.6] text-ink whitespace-pre-wrap break-words">{r.brief}</p>
        <span className="font-mono text-[10.5px] text-ink-muted">
          {r.brief.length} / {MAX_ROUTINE_BRIEF}
        </span>
      </SideBlock>

      <SideBlock title={t('detail.side.schedule')}>
        <span className="font-mono text-[12.5px] text-ink">{shortCadence(r.cadence, locale, t)}</span>
        {r.cadence.kind === 'weekly' && (
          <span className="flex gap-1.5" aria-hidden>
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const lit = r.cadence.kind === 'weekly' && r.cadence.days.includes(d)
              return (
                <span
                  key={d}
                  className={cn(
                    'flex items-center justify-center w-7 h-7 rounded-[4px] border font-mono text-[10.5px]',
                    lit ? 'bg-ink border-ink text-white' : 'bg-white border-rule text-ink-muted',
                  )}
                >
                  {new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, d)))}
                </span>
              )
            })}
          </span>
        )}
        <span className="font-sans text-[12.5px] text-ink-soft">
          {r.cadence.timezone}
          {next ? ` · ${t('detail.side.nextRun', { when: next })}` : ''}
        </span>
      </SideBlock>

      <SideBlock title={t('detail.side.accounts')} action={<span className="font-sans text-[12.5px] text-ink-soft">{t('detail.side.accountsCount', { selected: r.accountIds.length, total: props.accounts.length })}</span>}>
        <ul className="flex flex-col gap-2">
          {r.accountIds.map((id) => {
            const a = props.accounts.find((x) => x.id === id)
            return (
              <li key={id} className="flex items-center gap-2.5">
                {a ? <PlatformIcon platform={a.platform} size={14} /> : <CircleAlert className="w-3.5 h-3.5 text-ink-muted" aria-hidden />}
                <span className={cn('flex-1 min-w-0 font-sans text-[13px] truncate', a ? 'text-ink' : 'text-ink-muted')}>{a ? accountLabel(a) : t('detail.side.missingAccount')}</span>
                {a && <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">{platformName(a.platform)}</span>}
              </li>
            )
          })}
        </ul>
      </SideBlock>

      <SideBlock title={t('form.mode')}>
        <span className="flex items-center gap-2 font-sans text-[13.5px] font-medium text-ink">
          <FilePenLine className="w-3.5 h-3.5 text-ink-muted" aria-hidden />
          {t(`modes.${r.mode}`)}
        </span>
        <p className="font-sans text-[12.5px] leading-[1.55] text-ink-soft">
          {t(`modeHints.${r.mode}`)} {t('detail.side.perRun', { count: r.maxPostsPerRun })}
        </p>
      </SideBlock>

      <SideBlock title={t('howItRuns.label')} action={editLink('trigger')}>
        <span className="flex items-center gap-2 font-sans text-[13.5px] font-medium text-ink">
          {ai.logo ? <AiLogo ai={{ logo: ai.logo, invert: ai.invert }} size={16} /> : kind === 'webhook' ? <Webhook className="w-4 h-4 text-ink-muted" aria-hidden /> : <Wand2 className="w-4 h-4 text-ink-muted" aria-hidden />}
          {kind === 'own_scheduler' ? t('howItRuns.ownTitle', { ai: ai.name }) : kind === 'webhook' ? t('howItRuns.webhookTitle') : t('howItRuns.startsTitle', { ai: ai.name })}
        </span>
        <p className="font-sans text-[12.5px] leading-[1.55] text-ink-soft">{howBody}</p>
        {kind === 'claude_routine' && (r.trigger.fireUrl || r.trigger.tokenLast4) && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-3 py-2.5 bg-white border border-rule rounded-[6px]">
            {r.trigger.fireUrl && (
              <>
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">{t('detail.side.trigger')}</dt>
                <dd className="font-mono text-[11px] text-ink text-right truncate" title={r.trigger.fireUrl}>
                  …{r.trigger.fireUrl.replace(/^https:\/\/api\.anthropic\.com\/v1\/claude_code/, '').slice(0, 30)}
                  {r.trigger.fireUrl.length > 80 ? '…' : ''}
                </dd>
              </>
            )}
            {r.trigger.tokenLast4 && (
              <>
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">{t('detail.side.token')}</dt>
                <dd className="font-mono text-[11px] text-ink text-right">{t('detail.side.tokenEnding', { last4: r.trigger.tokenLast4 })}</dd>
              </>
            )}
          </dl>
        )}
        {prompt && (
          <div className="flex flex-wrap gap-2">
            {kind === 'claude_routine' && (
              <Link href={`${props.editHref}?focus=trigger`} className={flatButtonClass()}>
                {t('triggerSetup.changeToken')}
              </Link>
            )}
            <button type="button" onClick={() => void copy()} className={flatButtonClass()}>
              <Copy className="w-3.5 h-3.5" />
              {copied ? t('setup.copied') : t('detail.side.copyPrompt', { ai: ai.name })}
            </button>
          </div>
        )}
      </SideBlock>

      <p className="pt-4 border-t border-rule font-sans text-[12px] text-ink-muted">
        {created ? t('detail.side.created', { date: created, id: r.id }) : t('detail.side.id', { id: r.id })}
      </p>
    </div>
  )
}
