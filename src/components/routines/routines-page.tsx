'use client'

import { billingHref } from '@/lib/billing/billing-link'
import { useMemo, useState } from 'react'
import { useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import { BookOpen, CircleAlert, CircleCheck, Clock3, Copy, Ellipsis, ListChecks, Pencil, Play, Plus, Repeat, ShieldCheck, Trash2, Wand2 } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { AppEmptyState } from '@/components/ui/app-surface'
import { flatButtonClass } from '@/components/ui/flat-button'
import { ListenWarning } from './listen-warning'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { PublicRoutine } from '@/lib/routines/routines'
import { nextRunLabel, problemHelpPath, problemReason, problemRun, routinePlatforms } from './routine-sentence'
import {
  ROUTINE_TABS,
  inTab,
  madeLabel,
  modeLine,
  outcomeLabel,
  routineAi,
  runStamp,
  runTone,
  shortCadence,
  shortReason,
  type RoutineTab,
} from './routine-summary'
import { suggestRoutines, type RoutineSuggestion, type SuggestionKey } from './routine-suggestions'
import { RoutineSuggestionsPanel } from './routine-suggestions-panel'
import { AiLogo, DOT_CLASS, PlatformIcon, RoutineSwitch, RunDotStrip } from './routine-visuals'
import { DeleteRoutineDialog } from './routine-dialogs'
import { useRoutines } from './use-routines'

/**
 * Autopilot (Pencil bDy07, mobile UkBCR, empty CcT87): the workspace's
 * routines as a dense table, one row per routine with its switch, accounts,
 * cadence, the AI that runs it, its last 8 runs as dots, its last run and its
 * next. A routine whose latest run didn't happen gets a banner with "Check
 * setup" and "Run it now". A row opens the routine's page
 * (`routines/[routineId]`); creating and editing are pages too
 * (`routines/new`, `routines/[routineId]/edit`).
 */

type Translate = (key: string, values?: Record<string, string | number>) => string

const HEAD = 'font-mono text-[10px] tracking-[0.12em] uppercase text-ink-muted'
const COLS = 'grid grid-cols-[44px_minmax(0,1fr)_96px_150px_150px_108px_150px_104px_28px] items-center gap-x-3'

export function RoutinesPage({ workspaceId }: { workspaceId: string }) {
  const { authLoading, rows, loadError, busy, upgradeUrl, ais, toggle, remove, runNow, t, tr } = useRoutines(workspaceId)
  const { socialAccounts } = useSocialAccounts()
  const { currentWorkspace } = useWorkspace()
  const locale = useLocale()
  const router = useRouter()
  const [tab, setTab] = useState<RoutineTab>('all')
  const [deleting, setDeleting] = useState<PublicRoutine | null>(null)
  const [aiId, setAiId] = useState<string | null>(null)

  const platformOf = useMemo(() => {
    const map = new Map(socialAccounts.map((a) => [a.id, a.platform as string]))
    return (id: string) => map.get(id)
  }, [socialAccounts])

  if (authLoading || rows === null) return <BrandedLoading />

  const href = (path = '') => `/workspace/${workspaceId}/routines${path}`
  const ai = ais.find((a) => a.id === aiId) ?? ais[0] ?? null
  const suggestions = suggestRoutines({
    accounts: socialAccounts.map((a) => ({ id: a.id, platform: a.platform as string })),
    nameOf: (key: SuggestionKey) => t(`suggestions.presets.${key}.name`),
    existingNames: rows.map((r) => r.name),
  })
  const suggestionHref = (s: RoutineSuggestion) => href(`/new?suggestion=${s.key}${ai ? `&ai=${encodeURIComponent(ai.id)}` : ''}`)
  const newHref = href(`/new${ai ? `?ai=${encodeURIComponent(ai.id)}` : ''}`)
  const setupHref = (r: PublicRoutine) => href(`/${r.id}?setup=1${ai ? `&ai=${encodeURIComponent(ai.id)}` : ''}`)
  const tokenFixHref = (r: PublicRoutine) => href(`/${r.id}/edit?focus=trigger`)
  const runNowOrSetup = (r: PublicRoutine) => void runNow(r, () => router.push(setupHref(r)))

  if (!loadError && rows.length === 0) {
    return (
      <EmptyAutopilot
        t={tr}
        newHref={newHref}
        suggestions={
          <RoutineSuggestionsPanel
            suggestions={suggestions}
            ais={ais}
            ai={ai}
            onPickAi={setAiId}
            hrefFor={suggestionHref}
            platformOf={platformOf}
            accountCount={socialAccounts.length}
            workspaceId={workspaceId}
            variant="empty"
            t={tr}
          />
        }
      />
    )
  }

  const active = rows.filter((r) => r.status === 'active')
  const soonest = active.filter((r) => r.nextDueAt).sort((a, b) => (a.nextDueAt ?? '').localeCompare(b.nextDueAt ?? ''))[0]
  const summary = [
    t('summary.count', { count: rows.length }),
    t('summary.on', { count: active.length }),
    soonest ? t('summary.next', { when: nextRunLabel(soonest.nextDueAt, soonest.cadence.timezone, { locale, t: tr, relative: true }) }) : null,
    currentWorkspace?.name ?? null,
  ]
    .filter(Boolean)
    .join(' · ')

  const problems = rows.filter((r) => problemRun(r))
  const planPaused = rows.filter((r) => r.statusReason === 'plan')
  const counts = Object.fromEntries(ROUTINE_TABS.map((k) => [k, rows.filter((r) => inTab(r, k)).length])) as Record<RoutineTab, number>
  const shown = rows.filter((r) => inTab(r, tab))
  const zones = [...new Set(rows.map((r) => r.cadence.timezone))]

  const pad = 'px-4 sm:px-6 md:px-7'

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <header className={cn(pad, 'pt-6 md:pt-8 flex flex-wrap items-start justify-between gap-4')}>
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">{t('title')}</h1>
            <p className="font-sans text-[13px] text-ink-soft">{summary}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/docs/autopilot" className="flex items-center gap-1.5 font-sans text-[13px] text-ink-soft hover:text-ink">
              <BookOpen className="w-3.5 h-3.5" aria-hidden />
              {t('docsLink')}
            </Link>
            <Link href={newHref} className={flatButtonClass('primary', 'sm', 'hidden sm:inline-flex')}>
              <Plus className="w-3.5 h-3.5" />
              {t('new')}
            </Link>
          </div>
        </header>

        <div className={cn(pad, 'pt-5 pb-10 flex flex-col gap-5')}>
          {loadError && <AppEmptyState icon={Repeat} title={t('loadFailed')} description={loadError} />}

          {upgradeUrl && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-white border border-rule rounded-[8px]">
              <span className="font-sans text-[13px] text-ink">{t('limitReached')}</span>
              <a href={upgradeUrl} className={flatButtonClass()}>
                {t('upgrade')}
              </a>
            </div>
          )}

          {problems.map((r) => {
            const run = problemRun(r)!
            const tokenProblem = isTokenProblem(r)
            return (
              <div
                key={r.id}
                role="alert"
                className="flex flex-col md:flex-row md:items-center gap-3 px-4 py-3 bg-white border border-rule rounded-[8px]"
              >
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <CircleAlert className="w-4 h-4 mt-[2px] shrink-0 text-danger" aria-hidden />
                  <p className="font-sans text-[13px] leading-[1.5] text-ink-soft min-w-0">
                    <span className="font-semibold text-ink">
                      {t('list.alertTitle', { name: r.name, date: alertDate(run.dueAt ?? run.firedAt ?? run.startedAt, r.cadence.timezone, locale) })}
                    </span>{' '}
                    {problemReason(run, r, tr)}{' '}
                    <Link href={problemHelpPath(run) as never} target="_blank" className="underline hover:no-underline">
                      {t('alert.howToFix')}
                    </Link>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 pl-7 md:pl-0">
                  <Link href={tokenProblem ? tokenFixHref(r) : setupHref(r)} className={flatButtonClass()}>
                    {tokenProblem ? t('triggerSetup.changeToken') : t('alert.checkSetup')}
                  </Link>
                  <button type="button" disabled={busy === r.id} onClick={() => runNowOrSetup(r)} className={flatButtonClass()}>
                    <Play className="w-3.5 h-3.5" />
                    {t('alert.runNow')}
                  </button>
                </div>
              </div>
            )
          })}

          {rows.map((r) =>
            r.warning ? (
              <ListenWarning
                key={`listen-${r.id}`}
                routine={{ ...r, warning: r.warning }}
                named
                locale={locale}
                t={tr}
                action={
                  <Link href={setupHref(r)} className={flatButtonClass()}>
                    {t('listenWarning.cta')}
                  </Link>
                }
              />
            ) : null,
          )}

          {planPaused.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-white border border-rule rounded-[8px]">
              <CircleAlert className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden />
              <span className="font-sans text-[13px] text-ink-soft flex-1 min-w-0">
                <span className="font-semibold text-ink">{planPaused.map((r) => r.name).join(', ')}</span> {t('pausedForPlan')}
              </span>
              <Link href={billingHref({ plan: 'builder', reason: 'routines', workspaceId }) as never} className={flatButtonClass()}>
                {t('upgrade')}
              </Link>
            </div>
          )}

          {!loadError && rows.length > 0 && (
            <>
              <div className="-mx-4 sm:mx-0 px-4 sm:px-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-rule">
                <div className="flex w-max gap-6" role="tablist" aria-label={t('list.tabsLabel')}>
                  {ROUTINE_TABS.map((k) => {
                    const on = tab === k
                    const urgent = k === 'needsYou' && counts.needsYou > 0
                    return (
                      <button
                        key={k}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setTab(k)}
                        className={cn(
                          'shrink-0 whitespace-nowrap flex items-center gap-2 pb-2.5 pt-1 -mb-px border-b-2 font-sans text-[13.5px] transition-colors',
                          on ? 'border-ink text-ink font-semibold' : 'border-transparent text-ink-soft hover:text-ink',
                        )}
                      >
                        {t(`list.tabs.${k}`)}
                        <span
                          className={cn(
                            'font-mono text-[10.5px] tabular-nums',
                            urgent
                              ? 'min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full bg-ink text-paper'
                              : 'text-ink-muted',
                          )}
                        >
                          {counts[k]}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Desktop: the dense table. */}
              <div className="hidden xl:block bg-white border border-rule rounded-[8px] overflow-hidden">
                <div className={cn(COLS, 'px-4 h-[34px] border-b border-rule')}>
                  <span />
                  <span className={HEAD}>{t('list.columns.routine')}</span>
                  <span className={HEAD}>{t('list.columns.accounts')}</span>
                  <span className={HEAD}>{t('list.columns.cadence')}</span>
                  <span className={HEAD}>{t('list.columns.runsIn')}</span>
                  <span className={HEAD}>{t('list.columns.lastRuns')}</span>
                  <span className={HEAD}>{t('list.columns.lastRun')}</span>
                  <span className={HEAD}>{t('list.columns.nextRun')}</span>
                  <span />
                </div>
                {shown.length === 0 && <p className="px-4 py-6 font-sans text-[13px] text-ink-muted">{t('list.noneInTab')}</p>}
                {shown.map((r) => (
                  <TableRow
                    key={r.id}
                    routine={r}
                    href={href(`/${r.id}`)}
                    busy={busy === r.id}
                    locale={locale}
                    t={tr}
                    platformOf={platformOf}
                    onOpen={() => router.push(href(`/${r.id}`))}
                    onToggle={() => void toggle(r)}
                    menu={<RowMenu routine={r} busy={busy === r.id} t={tr} onRunNow={() => runNowOrSetup(r)} editHref={href(`/${r.id}/edit`)} setupHref={setupHref(r)} onDelete={() => setDeleting(r)} />}
                  />
                ))}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 h-[38px] border-t border-rule">
                  <span className="flex items-center gap-4">
                    {(['ran', 'missed', 'pending'] as const).map((k) => (
                      <span key={k} className={cn('flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em]', LEGEND_TONE[k])}>
                        <span className={cn('w-1.5 h-1.5 rounded-full', DOT_CLASS[k])} />
                        {t(`list.legend.${k}`)}
                      </span>
                    ))}
                  </span>
                  {zones.length === 1 && <span className="font-sans text-[12px] text-ink-muted">{t('list.timesIn', { zone: zones[0] })}</span>}
                </div>
              </div>

              {/* Phone and tablet: a card per routine. */}
              <div className="xl:hidden flex flex-col border-t border-rule">
                {shown.length === 0 && <p className="py-6 font-sans text-[13px] text-ink-muted">{t('list.noneInTab')}</p>}
                {shown.map((r) => (
                  <MobileRow
                    key={r.id}
                    routine={r}
                    href={href(`/${r.id}`)}
                    busy={busy === r.id}
                    locale={locale}
                    t={tr}
                    platformOf={platformOf}
                    onToggle={() => void toggle(r)}
                  />
                ))}
                <Link href={newHref} className={flatButtonClass('neutral', 'sm', 'sm:hidden mt-4 h-10 w-full')}>
                  <Plus className="w-3.5 h-3.5" />
                  {t('new')}
                </Link>
              </div>
            </>
          )}

          {!loadError && (
            <div className="pt-4">
              <RoutineSuggestionsPanel
                suggestions={suggestions}
                ais={ais}
                ai={ai}
                onPickAi={setAiId}
                hrefFor={suggestionHref}
                platformOf={platformOf}
                accountCount={socialAccounts.length}
                workspaceId={workspaceId}
                variant="list"
                t={tr}
              />
            </div>
          )}
        </div>
      </div>

      <DeleteRoutineDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        onConfirm={async () => {
          if (deleting && (await remove(deleting))) setDeleting(null)
        }}
        t={tr}
      />
    </PageShell>
  )
}

const LEGEND_TONE = { ran: 'text-[#1F7A4D]', missed: 'text-danger', pending: 'text-[#B7791F]' } as const

/** Claude refused the token or the trigger: the fix is a new token, so go straight to its field. */
export function isTokenProblem(r: PublicRoutine): boolean {
  const problem = problemRun(r)
  return (
    r.trigger?.kind === 'claude_routine' && !!problem && ['token_invalid', 'no_access', 'routine_not_found'].includes(problem.fireError ?? '')
  )
}

/** "Mon 10 Nov". */
function alertDate(iso: string | null, zone: string, locale: string): string {
  if (!iso) return ''
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone }).format(new Date(iso))
}

/** "Thu 12 · 10:00", or "Today · 18:00". */
function nextShort(iso: string | null, zone: string, locale: string, t: Translate): string {
  if (!iso) return ''
  const at = new Date(iso)
  const key = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(at)
  if (key(at) === key(new Date())) return t('list.today', { time })
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', timeZone: zone }).format(at)
  return `${day} · ${time}`
}

function LastRunCell({ routine: r, locale, t }: { routine: PublicRoutine; locale: string; t: Translate }) {
  const run = r.runs[0]
  if (!run) return <span className="font-sans text-[12.5px] text-ink-muted">{t('neverRan')}</span>
  const tone = runTone(run)
  const Icon = tone === 'ok' ? CircleCheck : tone === 'bad' ? CircleAlert : Clock3
  const label = tone === 'ok' ? madeLabel(run, t) : outcomeLabel(run, t)
  const sub = tone === 'bad' ? `${runStamp(run.dueAt ?? run.firedAt, r.cadence.timezone, locale)} · ${shortReason(run, t)}` : runStamp(run.startedAt ?? run.firedAt ?? run.dueAt, r.cadence.timezone, locale)
  return (
    <span className="flex flex-col gap-0.5 min-w-0">
      <span className={cn('flex items-center gap-1.5 font-sans text-[12.5px]', tone === 'bad' ? 'text-danger' : 'text-ink')}>
        <Icon className={cn('w-3.5 h-3.5 shrink-0', tone === 'ok' ? 'text-[#22A06B]' : tone === 'bad' ? 'text-danger' : 'text-[#E8A23A]')} aria-hidden />
        <span className="truncate">{label}</span>
      </span>
      <span className="font-mono text-[10.5px] text-ink-muted truncate">{sub}</span>
    </span>
  )
}

function RunsInCell({ routine: r, t }: { routine: PublicRoutine; t: Translate }) {
  const ai = routineAi(r, t)
  return (
    <span className="flex items-center gap-2 min-w-0">
      {ai.logo ? <AiLogo ai={{ logo: ai.logo, invert: ai.invert }} size={16} /> : <Wand2 className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden />}
      <span className="flex flex-col min-w-0">
        <span className="font-sans text-[12.5px] text-ink truncate">{ai.name}</span>
        <span className="font-mono text-[10px] text-ink-muted truncate">{ai.antwork ? t('list.antworkStarts') : t('list.ownSchedule')}</span>
      </span>
    </span>
  )
}

function TableRow(props: {
  routine: PublicRoutine
  href: string
  busy: boolean
  locale: string
  t: Translate
  platformOf: (id: string) => string | undefined
  onOpen: () => void
  onToggle: () => void
  menu: React.ReactNode
}) {
  const { routine: r, t, locale } = props
  const on = r.status === 'active'
  const problem = !!problemRun(r)
  return (
    <div
      onClick={props.onOpen}
      className={cn(COLS, 'px-4 py-3 min-h-[56px] border-b border-rule last:border-b-0 cursor-pointer transition-colors', problem ? 'bg-[#FDF5F2] hover:bg-[#FBEDE8]' : 'hover:bg-band/60')}
    >
      <RoutineSwitch on={on} disabled={props.busy} onToggle={props.onToggle} label={on ? t('form.pause') : t('form.resume')} />
      <span className="flex flex-col gap-0.5 min-w-0">
        <Link href={props.href} onClick={(e) => e.stopPropagation()} className={cn('font-sans text-[13.5px] font-medium truncate hover:underline', on ? 'text-ink' : 'text-ink-soft')}>
          {r.name}
        </Link>
        <span className="font-sans text-[12.5px] text-ink-soft truncate">{modeLine(r, t)}</span>
      </span>
      <span className="flex items-center gap-1.5 min-w-0 overflow-hidden">
        {routinePlatforms(r.accountIds, props.platformOf).map((p) => (
          <PlatformIcon key={p} platform={p} size={15} />
        ))}
      </span>
      <span className={cn('font-mono text-[11.5px] truncate', on ? 'text-ink' : 'text-ink-muted')}>{shortCadence(r.cadence, locale, t)}</span>
      <RunsInCell routine={r} t={t} />
      <RunDotStrip runs={r.runs} label={t('list.columns.lastRuns')} size={7} />
      <LastRunCell routine={r} locale={locale} t={t} />
      <span className={cn('font-mono text-[11.5px]', !on ? 'text-ink-muted font-sans text-[12.5px]' : problem ? 'text-danger' : 'text-ink')}>
        {on ? nextShort(r.nextDueAt, r.cadence.timezone, locale, t) || t('noNextDue') : t('status.paused')}
      </span>
      <span onClick={(e) => e.stopPropagation()}>{props.menu}</span>
    </div>
  )
}

function MobileRow(props: {
  routine: PublicRoutine
  href: string
  busy: boolean
  locale: string
  t: Translate
  platformOf: (id: string) => string | undefined
  onToggle: () => void
}) {
  const { routine: r, t, locale } = props
  const on = r.status === 'active'
  const problem = !!problemRun(r)
  const ai = routineAi(r, t)
  return (
    <div className="flex flex-col gap-1.5 py-3.5 border-b border-rule">
      <div className="flex items-center justify-between gap-3">
        <Link href={props.href} className={cn('font-sans text-[15px] font-medium truncate', on ? 'text-ink' : 'text-ink-soft')}>
          {r.name}
        </Link>
        <RoutineSwitch on={on} disabled={props.busy} onToggle={props.onToggle} label={on ? t('form.pause') : t('form.resume')} />
      </div>
      <Link href={props.href} className="flex flex-col gap-1.5">
        <span className="font-sans text-[13px] text-ink-soft truncate">
          {[shortCadence(r.cadence, locale, t), ai.name, t(`list.modeShort.${r.mode}`)].join(' · ')}
        </span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 shrink-0">
            {routinePlatforms(r.accountIds, props.platformOf).map((p) => (
              <PlatformIcon key={p} platform={p} size={14} />
            ))}
          </span>
          <RunDotStrip runs={r.runs} label={t('list.columns.lastRuns')} size={6} />
          <span className={cn('ml-auto font-mono text-[11px] shrink-0', !on ? 'text-ink-muted' : problem ? 'text-danger' : 'text-ink')}>
            {on ? nextShort(r.nextDueAt, r.cadence.timezone, locale, t) || t('noNextDue') : t('status.paused')}
          </span>
        </span>
      </Link>
    </div>
  )
}

function RowMenu(props: {
  routine: PublicRoutine
  busy: boolean
  t: Translate
  onRunNow: () => void
  editHref: string
  setupHref: string
  onDelete: () => void
}) {
  const { t } = props
  const router = useRouter()
  const on = props.routine.status === 'active'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={t('menu.label')} className="p-1 -m-1 rounded-[4px] text-ink-muted hover:text-ink">
        <Ellipsis className="w-4 h-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem disabled={!on || props.busy} title={on ? undefined : t('menu.runNowPaused')} onSelect={props.onRunNow}>
          <Play className="w-3.5 h-3.5" />
          {t('menu.runNow')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(props.editHref)}>
          <Pencil className="w-3.5 h-3.5" />
          {t('menu.edit')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(props.setupHref)}>
          <Wand2 className="w-3.5 h-3.5" />
          {t('menu.setup')}
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={props.onDelete}>
          <Trash2 className="w-3.5 h-3.5" />
          {t('form.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The first visit (Pencil CcT87): what a routine is, the two ways to make one, and suggestions. */
function EmptyAutopilot(props: { t: Translate; newHref: string; suggestions: React.ReactNode }) {
  const { t } = props
  const [copied, setCopied] = useState(false)
  const prompt = t('emptyState.ask.prompt')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // error-reporting: log-only — a browser that refuses the clipboard; the prompt is on screen to copy by hand.
    }
  }
  const steps = [
    { key: 'plan', icon: ListChecks },
    { key: 'runs', icon: Wand2 },
    { key: 'control', icon: ShieldCheck },
  ] as const
  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="w-full max-w-[760px] mx-auto px-4 sm:px-6 pt-10 md:pt-[68px] pb-12 flex flex-col gap-8">
          <div className="flex flex-col gap-3">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-flame">{t('emptyState.eyebrow')}</span>
            <h1 className="font-ibm-plex font-light text-[30px] leading-[1.15] tracking-[-0.01em] text-ink">{t('emptyState.title')}</h1>
            <p className="font-sans text-[14px] leading-[1.6] text-ink-soft">{t('emptyState.body')}</p>
          </div>

          <ol className="grid sm:grid-cols-3 gap-6 pt-6 border-t border-rule">
            {steps.map((s, i) => (
              <li key={s.key} className="flex flex-col gap-2">
                <span className="flex items-center gap-2 font-mono text-[11px] text-ink-soft">
                  {String(i + 1).padStart(2, '0')}
                  <s.icon className="w-3.5 h-3.5" aria-hidden />
                </span>
                <span className="font-sans text-[13.5px] font-semibold text-ink">{t(`emptyState.steps.${s.key}.title`)}</span>
                <span className="font-sans text-[12.5px] leading-[1.55] text-ink-soft">{t(`emptyState.steps.${s.key}.body`)}</span>
              </li>
            ))}
          </ol>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-3 p-4 bg-white border border-rule rounded-[8px]">
              <div className="flex items-center justify-between gap-3">
                <span className="font-sans text-[13.5px] font-semibold text-ink">{t('emptyState.ask.title')}</span>
                <span className="flex items-center gap-1.5">
                  <AiLogo ai={{ logo: '/claude-logo.png' }} size={16} />
                  <AiLogo ai={{ logo: '/mcp-clients/chatgpt-logo.png', invert: true }} size={16} />
                  <AiLogo ai={{ logo: '/mcp-clients/grok-logo.png' }} size={16} />
                </span>
              </div>
              <p className="font-sans text-[12.5px] leading-[1.55] text-ink-soft">{t('emptyState.ask.body')}</p>
              <code className="px-3 py-2.5 rounded-[6px] bg-ink font-mono text-[11.5px] leading-[1.6] text-paper whitespace-pre-wrap break-words">
                <span className="text-flame">❯ </span>
                {prompt}
              </code>
              <div>
                <button type="button" onClick={copy} className={flatButtonClass()}>
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? t('setup.copied') : t('setup.copy')}
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-3 p-4 bg-white border border-rule rounded-[8px]">
              <span className="font-sans text-[13.5px] font-semibold text-ink">{t('emptyState.build.title')}</span>
              <p className="font-sans text-[12.5px] leading-[1.55] text-ink-soft flex-1">{t('emptyState.build.body')}</p>
              <div className="flex flex-wrap items-center gap-3">
                <Link href={props.newHref} className={flatButtonClass('primary')}>
                  <Plus className="w-3.5 h-3.5" />
                  {t('new')}
                </Link>
                <Link href="/docs/autopilot" className="font-sans text-[12.5px] text-ink-soft hover:text-ink">
                  {t('docsLink')} →
                </Link>
              </div>
            </div>
          </div>

          {props.suggestions}
        </div>
      </div>
    </PageShell>
  )
}
