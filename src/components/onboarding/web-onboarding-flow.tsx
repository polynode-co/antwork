'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Moon,
  Sun,
  Sunrise,
  User as UserIcon,
} from 'lucide-react'

import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { InstallInstructions } from '@/components/onboarding/install-instructions'
import { SetupPromptCard } from '@/components/onboarding/setup-prompt-card'
import { Option, OPTION_ICONS } from '@/components/onboarding/onboarding-questionnaire'
import { InstagramAccountCheck, instagramCheckNeeded } from '@/components/socials/instagram-account-check'
import { DatabaseService } from '@/services/database-service'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { cn } from '@/lib/utils'
import { reportClientFailure } from '@/lib/client-failure'
import { fetchConnectTicket } from '@/lib/socials/connect-ticket-client'
import { markConnectStarted } from '@/lib/connections/pending-connect'
import { CONNECT_PLATFORMS, isConnectComingSoon, type ConnectPlatform } from '@/lib/connections/connect-intent'
import { canUsePlatform } from '@/lib/platforms/gated'
import { getPlatformLogo } from '@/lib/platform-utils'
import { matchMcpClient } from '@/lib/mcp-install'
import { recordInstallAttempt } from '@/lib/install-attempt'
import { isPlaceholderWorkspaceName } from '@/lib/workspace-name-limit'
import {
  AI_TOOLS,
  FOUND_VIA,
  FOUND_VIA_OTHER_MAX,
  ONBOARDING_DONE_EVENT,
  OPTION_LOGOS,
  rememberOnboardingDone,
  type AiTool,
  type FoundVia,
} from '@/lib/onboarding-questionnaire'
import {
  ACCOUNT_KINDS,
  aiConnectPlan,
  browserTimeZone,
  firstPostNetwork,
  flowFor,
  isFirstPostDone,
  nameFromWebsite,
  nextStep,
  parseFlowProgress,
  POSTING_SLOTS,
  POSTS_PER_WEEK,
  preferredTimes,
  previousStep,
  QUESTION_STEPS,
  resumeProgress,
  websiteUrl,
  WEBSITE_MAX,
  type AccountKind,
  type FlowAnswers,
  type FlowProgress,
  type FlowStep,
  type PostingSlot,
  type PostsPerWeek,
} from '@/lib/web-onboarding'

/**
 * Web onboarding v2: questions whose answers set up the workspace, the AI, the
 * networks and the first post, one page at a time, full-screen over
 * Connections (flag `web-onboarding-v2`; the logic is `src/lib/web-onboarding.ts`).
 *
 * The pattern is Meerko's onboarding (polynode-co/meerko `apps/web/src/app/onboarding/flow.tsx`),
 * which was itself built on this app's questionnaire: the progress bar, the
 * lettered option tiles, Back, Continue and "press Enter". Later pages read
 * the earlier answers instead of asking again: the AI page shows only the
 * chosen AI's steps, the networks page only the chosen networks, and the last
 * page writes the first prompt from all of it.
 *
 * Everything is skippable: each setup page has "Skip this step", and "Skip for
 * now" in the header leaves the flow for the app (stamped like the
 * questionnaire's skip, so it does not come back).
 *
 * Social connects leave the page for the provider and come back to
 * Connections, which mounts this flow again; the saved progress puts it back on
 * the networks page. A provider that needs an account picked (LinkedIn,
 * Facebook, YouTube) opens the picker over it (Connections renders it), and an
 * outcome with advice (an error, a notice) is shown by `outcomeAdvice`, which
 * the page passes in: the account manager's own handling, unchanged.
 */

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const POSTS_POLL_MS = 5000
/** How long a save may stay pending before Continue offers a retry. */
const SLOW_SAVE_MS = 8000

const localKey = (uid: string) => `antwork:onboarding-flow:${uid}`

function readLocal(uid: string): FlowProgress | null {
  try {
    const raw = window.localStorage.getItem(localKey(uid))
    return raw ? parseFlowProgress(JSON.parse(raw)) : null
  } catch {
    // error-reporting: log-only — storage blocked or bad JSON: the server's
    // copy, or the first page, as if new.
    return null
  }
}

function writeLocal(uid: string, progress: FlowProgress) {
  try {
    window.localStorage.setItem(localKey(uid), JSON.stringify(progress))
  } catch {
    // error-reporting: log-only — storage blocked; the server's copy still resumes.
  }
}

const KIND_ICONS: Record<AccountKind, typeof Briefcase> = { business: Briefcase, personal: UserIcon }
const SLOT_ICONS: Record<PostingSlot, typeof Sun> = { morning: Sunrise, midday: Sun, evening: Moon }

export function WebOnboardingFlow({ outcomeAdvice }: { outcomeAdvice?: ReactNode }) {
  const t = useTranslations('onboarding.flow')
  const tQ = useTranslations('onboarding.questionnaire')
  const tPlatforms = useTranslations('firstAccount.platforms')
  const locale = useLocale()
  const { user, userProfile, refreshUserProfile, access } = useAuth()
  const { currentWorkspace, scheduledPosts, refreshPosts, refreshData } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()

  const steps = useMemo(
    () => flowFor({ foundViaAnswered: Boolean(userProfile?.foundViaAnsweredAt) }),
    [userProfile?.foundViaAnsweredAt]
  )
  // Counted pages: every one but `done`.
  const counted = steps.length - 1

  // Resume: the newer of this browser's copy and the user document's. Read
  // once: Connections mounts this only with the user and profile loaded.
  const [progress, setProgress] = useState<FlowProgress | null>(() =>
    user && typeof window !== 'undefined'
      ? resumeProgress(readLocal(user.uid), parseFlowProgress(userProfile?.onboardingFlow), steps)
      : null
  )

  const step: FlowStep = progress?.step ?? steps[0]
  const answers: FlowAnswers = progress?.answers ?? {}
  const index = steps.indexOf(step)

  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // A page's answers on their way to the workspace: `slow` once the save has
  // been pending for SLOW_SAVE_MS, when Continue becomes a retry.
  const [saving, setSaving] = useState<'saving' | 'slow' | null>(null)
  // Only the newest save may move the flow on. A retry, an edited answer or
  // leaving the page makes an older one stale.
  const saveAttempt = useRef(0)
  const dropPendingSave = useCallback(() => {
    saveAttempt.current += 1
    setSaving(null)
  }, [])

  const setAnswers = useCallback(
    (patch: Partial<FlowAnswers>) => {
      dropPendingSave()
      setProgress((p) => (p ? { ...p, answers: { ...p.answers, ...patch } } : p))
    },
    [dropPendingSave]
  )

  /** Saves where they are, here and on the user document; `saved` names an answer just given. */
  const persist = useCallback(
    async (next: FlowProgress, saved?: FlowStep) => {
      if (!user) return
      writeLocal(user.uid, next)
      try {
        const token = await user.getIdToken()
        await fetch('/api/user/onboarding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ flow: 'v2', outcome: 'progress', progress: next, ...(saved ? { saved } : {}) }),
        })
      } catch {
        // error-reporting: log-only — the route reports its own failures; this
        // browser's copy still resumes, and the next page saves again.
      }
    },
    [user]
  )

  const go = useCallback(
    (to: FlowStep, mark?: { skipped?: FlowStep; saved?: FlowStep }) => {
      setFailed(false)
      dropPendingSave()
      setProgress((p) => {
        if (!p) return p
        const skipped = mark?.skipped
          ? Array.from(new Set([...p.skipped, mark.skipped]))
          : p.skipped.filter((s) => s !== mark?.saved)
        const next = { ...p, step: to, skipped, at: Date.now() }
        void persist(next, mark?.saved)
        return next
      })
    },
    [persist, dropPendingSave]
  )

  // A plain connect success needs nothing beyond the list's green tick, so the
  // callback's params go now; left in the address bar, the account manager
  // would toast them again once the flow ends.
  const hasAdvice = Boolean(outcomeAdvice)
  useEffect(() => {
    if (hasAdvice) return
    const params = new URLSearchParams(window.location.search)
    if (!params.has('success')) return
    for (const key of ['success', 'platform', 'details', 'already', 'alreadyVia']) params.delete(key)
    const search = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (search ? `?${search}` : ''))
  }, [hasAdvice])

  // `onboarding_step_viewed`, once per page shown.
  const viewed = useRef<FlowStep | null>(null)
  useEffect(() => {
    if (!progress || viewed.current === step) return
    viewed.current = step
    trackEvent(EVENTS.ONBOARDING_STEP_VIEWED, { flow: 'v2', step, step_number: index + 1 })
  }, [progress, step, index])

  // Each page starts at the top with focus on its heading.
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: false })
  }, [step])

  const complete = useCallback(
    (extra: Record<string, unknown> = {}) => {
      trackEvent(EVENTS.ONBOARDING_STEP_COMPLETED, { flow: 'v2', step, step_number: index + 1, ...extra })
      go(nextStep(step, steps), { saved: step })
    },
    [go, step, steps, index]
  )
  const skip = useCallback(
    (via: 'skip_step' | 'continue_unanswered') => {
      trackEvent(EVENTS.ONBOARDING_SKIPPED, { flow: 'v2', step, step_number: index + 1, via })
      go(nextStep(step, steps), { skipped: step })
    },
    [go, step, steps, index]
  )
  const back = useCallback(() => go(previousStep(step, steps)), [go, step, steps])

  /** Ends the flow: stamps it like the questionnaire, so Connections shows the app. */
  const finish = useCallback(
    async (outcome: 'completed' | 'skipped') => {
      if (!user || !progress || busy) return
      setBusy(true)
      setFailed(false)
      dropPendingSave()
      if (outcome === 'skipped') {
        trackEvent(EVENTS.ONBOARDING_SKIPPED, { flow: 'v2', step, step_number: index + 1, via: 'skip_for_now' })
      } else {
        trackEvent(EVENTS.ONBOARDING_STEP_COMPLETED, { flow: 'v2', step: 'done', step_number: steps.length })
      }
      try {
        const token = await user.getIdToken()
        const res = await fetch('/api/user/onboarding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ flow: 'v2', outcome, progress: { ...progress, at: Date.now() } }),
        })
        if (!res.ok) throw new Error(`onboarding ${res.status}`)
        try {
          rememberOnboardingDone(user.uid, window.localStorage)
          window.localStorage.removeItem(localKey(user.uid))
          window.dispatchEvent(new Event(ONBOARDING_DONE_EVENT))
        } catch {
          // error-reporting: log-only — storage blocked; the profile refresh
          // below still ends the flow.
        }
        await refreshUserProfile()
      } catch {
        // error-reporting: log-only — the route reports its own failures; a
        // network blip leaves the person here with a retry.
        setFailed(true)
        setBusy(false)
      }
    },
    [user, progress, busy, step, index, steps.length, refreshUserProfile, dropPendingSave]
  )

  // ---- What the setup pages wait for -------------------------------------------------------------------------------

  const clients = useConnectedClientsPolling('authenticated', step === 'connect_ai')
  // Green on the first MCP call: a client that registered but never called a
  // tool has not connected yet.
  const activeClient = clients?.find((c) => c.lastActiveAt)
  const aiConnected = Boolean(activeClient)

  const connectedPlatforms = useMemo(() => socialAccounts.map((a) => a.platform as string), [socialAccounts])

  useEffect(() => {
    if (step !== 'first_post') return
    const id = window.setInterval(() => void refreshPosts({ quiet: true }), POSTS_POLL_MS)
    return () => window.clearInterval(id)
  }, [step, refreshPosts])
  const firstPost = scheduledPosts.find((p) => isFirstPostDone(p.status))

  // ---- Continue, per page ------------------------------------------------------------------------------------------

  // The saves do not wait for `refreshData`: it reads every workspace and post
  // again, no later page needs that to open, and it reports its own failures.

  const saveAbout = useCallback(async () => {
    if (!currentWorkspace) return
    const website = answers.website ? websiteUrl(answers.website) : ''
    // The website names a workspace still called the placeholder, never one
    // the person already named.
    const name = isPlaceholderWorkspaceName(currentWorkspace.name) ? nameFromWebsite(website) : ''
    const edit: { name?: string; website?: string } = {}
    if (name && name !== currentWorkspace.name) edit.name = name
    if (website && website !== currentWorkspace.website) edit.website = website
    if (!Object.keys(edit).length) return
    await DatabaseService.updateWorkspace(currentWorkspace.id, edit)
    void refreshData()
  }, [answers.website, currentWorkspace, refreshData])

  const saveCadence = useCallback(async () => {
    if (!currentWorkspace) return
    await DatabaseService.updateWorkspace(currentWorkspace.id, {
      timezone: answers.timezone ?? browserTimeZone(),
      preferredTimes: preferredTimes(answers.slots),
    })
    void refreshData()
  }, [answers.timezone, answers.slots, currentWorkspace, refreshData])

  const withSave = useCallback(
    async (save: () => Promise<void>, extra: Record<string, unknown>) => {
      const attempt = ++saveAttempt.current
      const current = () => saveAttempt.current === attempt
      setFailed(false)
      setSaving('saving')
      const slow = window.setTimeout(() => {
        if (current()) setSaving('slow')
      }, SLOW_SAVE_MS)
      try {
        await save()
        if (current()) complete(extra)
      } catch (error) {
        reportClientFailure(error, 'web_onboarding.save_answers', { step })
        if (current()) {
          setSaving(null)
          setFailed(true)
        }
      } finally {
        window.clearTimeout(slow)
      }
    },
    [complete, step]
  )

  const plan = aiConnectPlan(answers.ai)
  const aiName = plan.kind === 'prompt' ? t('yourAi') : plan.client.name

  const saveLabel = saving === 'saving' ? t('saving') : saving === 'slow' ? t('retry') : t('continue')

  // `unlocks` says what enables a Continue that waits on the outside world (shown beside it while disabled).
  const primary: { label: string; icon: 'arrow' | 'check'; disabled: boolean; run: () => void; unlocks?: string } = (() => {
    switch (step) {
      case 'found_via':
        return {
          label: t('continue'),
          icon: 'arrow',
          disabled: busy,
          run: () => (answers.foundVia ? complete({ value: answers.foundVia }) : skip('continue_unanswered')),
        }
      case 'about':
        return {
          label: saveLabel,
          icon: 'arrow',
          disabled: busy || saving === 'saving',
          run: () =>
            answers.kinds?.length || answers.website
              ? void withSave(saveAbout, { value: answers.kinds ?? [] })
              : skip('continue_unanswered'),
        }
      case 'networks':
        return {
          label: t('continue'),
          icon: 'arrow',
          disabled: busy,
          run: () =>
            answers.networks?.length ? complete({ value: answers.networks }) : skip('continue_unanswered'),
        }
      case 'ai':
        return {
          label: t('continue'),
          icon: 'arrow',
          disabled: busy,
          run: () => (answers.ai ? complete({ value: answers.ai }) : skip('continue_unanswered')),
        }
      case 'cadence':
        return {
          label: saveLabel,
          icon: 'arrow',
          disabled: busy || saving === 'saving',
          run: () => void withSave(saveCadence, { value: answers.postsPerWeek ?? null }),
        }
      case 'connect_ai':
        return {
          label: t('continue'),
          icon: 'arrow',
          disabled: !aiConnected,
          unlocks: t('connectAi.unlocks', { ai: aiName }),
          run: () => complete({ client: activeClient?.clientName }),
        }
      case 'connect_socials':
        return {
          label: t('continue'),
          icon: 'arrow',
          disabled: socialAccounts.length === 0,
          run: () => complete({ connected: connectedPlatforms }),
        }
      case 'first_post':
        return {
          label: t('continue'),
          icon: 'arrow',
          disabled: !firstPost,
          unlocks: t('firstPost.unlocks'),
          run: () => complete({ status: firstPost?.status }),
        }
      case 'done':
        return { label: t('done.cta'), icon: 'check', disabled: busy, run: () => void finish('completed') }
    }
  })()

  const canSkipStep =
    (step === 'connect_ai' && !aiConnected) ||
    (step === 'connect_socials' && socialAccounts.length === 0) ||
    (step === 'first_post' && !firstPost)

  // ---- Keyboard: letters pick, Enter continues ---------------------------------------------------------------------

  const letterOptions: (() => void)[] = useMemo(() => {
    const toggleIn = <T,>(list: T[] | undefined, v: T) =>
      list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v]
    if (step === 'found_via') return FOUND_VIA.map((v) => () => setAnswers({ foundVia: v }))
    if (step === 'about') return ACCOUNT_KINDS.map((v) => () => setAnswers({ kinds: toggleIn(answers.kinds, v) }))
    if (step === 'networks')
      return offeredNetworks(access).map((v) => () => setAnswers({ networks: toggleIn(answers.networks, v) }))
    if (step === 'ai') return AI_TOOLS.map((v) => () => setAnswers({ ai: v }))
    if (step === 'cadence') return POSTS_PER_WEEK.map((v) => () => setAnswers({ postsPerWeek: v }))
    return []
  }, [step, setAnswers, answers.networks, answers.kinds, access])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const typing =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      if (e.key === 'Enter') {
        // Enter on an option is Continue, not a toggle; other buttons keep their own Enter.
        if ((e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement) && !(e.target as HTMLElement).dataset.option) return
        if (e.target instanceof HTMLTextAreaElement) return
        e.preventDefault()
        if (!primary.disabled) primary.run()
        return
      }
      if (typing || e.key.length !== 1 || saving === 'saving') return
      const i = LETTERS.indexOf(e.key.toUpperCase())
      if (i >= 0 && i < letterOptions.length) {
        e.preventDefault()
        letterOptions[i]()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [primary, letterOptions, saving])

  if (!progress || !currentWorkspace) return null

  // ---- Pages -------------------------------------------------------------------------------------------------------

  const networkFor = firstPostNetwork(answers.networks, connectedPlatforms)

  let page: ReactNode
  switch (step) {
    case 'found_via':
      page = (
        <Question n={index + 1} total={counted} title={tQ('foundVia.title')} sub={tQ('foundVia.subtitle')} headingRef={headingRef}>
          <Tiles label={tQ('foundVia.title')} multi={false}>
            {FOUND_VIA.map((v, i) => (
              <Option
                key={v}
                letter={LETTERS[i]}
                label={tQ(`foundVia.options.${v}`)}
                logo={OPTION_LOGOS[v]}
                icon={OPTION_ICONS[v]}
                selected={answers.foundVia === v}
                multi={false}
                onClick={() => setAnswers({ foundVia: v as FoundVia })}
              />
            ))}
          </Tiles>
          {answers.foundVia === 'other' && (
            <TextField
              value={answers.foundViaOther ?? ''}
              max={FOUND_VIA_OTHER_MAX}
              placeholder={tQ('foundVia.otherPlaceholder')}
              onChange={(v) => setAnswers({ foundViaOther: v })}
              autoFocus
            />
          )}
        </Question>
      )
      break
    case 'about':
      page = (
        <Question n={index + 1} total={counted} title={t('about.title')} sub={t('about.sub')} headingRef={headingRef}>
          <Tiles label={t('about.title')} multi>
            {ACCOUNT_KINDS.map((v, i) => (
              <Option
                key={v}
                letter={LETTERS[i]}
                label={t(`about.kind.${v}`)}
                icon={KIND_ICONS[v]}
                selected={Boolean(answers.kinds?.includes(v))}
                multi
                onClick={() =>
                  setAnswers({
                    kinds: answers.kinds?.includes(v)
                      ? answers.kinds.filter((x) => x !== v)
                      : ACCOUNT_KINDS.filter((k) => k === v || answers.kinds?.includes(k)),
                  })
                }
              />
            ))}
          </Tiles>
          <Labelled label={t('about.websiteLabel')}>
            <TextField
              value={answers.website ?? ''}
              max={WEBSITE_MAX}
              placeholder="example.com"
              inputMode="url"
              onChange={(v) => setAnswers({ website: v })}
            />
          </Labelled>
        </Question>
      )
      break
    case 'networks':
      page = (
        <Question n={index + 1} total={counted} title={t('networks.title')} sub={t('networks.sub')} headingRef={headingRef}>
          <Tiles label={t('networks.title')} multi>
            {offeredNetworks(access).map((v, i) => (
              <Option
                key={v}
                letter={LETTERS[i]}
                label={tPlatforms(`${v}.name`)}
                logo={getPlatformLogo(v) ?? undefined}
                selected={Boolean(answers.networks?.includes(v))}
                multi
                onClick={() =>
                  setAnswers({
                    networks: answers.networks?.includes(v)
                      ? answers.networks.filter((x) => x !== v)
                      : [...(answers.networks ?? []), v],
                  })
                }
              />
            ))}
          </Tiles>
        </Question>
      )
      break
    case 'ai':
      page = (
        <Question n={index + 1} total={counted} title={t('ai.title')} sub={t('ai.sub')} headingRef={headingRef}>
          <Tiles label={t('ai.title')} multi={false}>
            {AI_TOOLS.map((v, i) => (
              <Option
                key={v}
                letter={LETTERS[i]}
                label={tQ(`aiTools.options.${v}`)}
                logo={OPTION_LOGOS[v]}
                icon={OPTION_ICONS[v]}
                selected={answers.ai === v}
                multi={false}
                onClick={() => setAnswers({ ai: v as AiTool })}
              />
            ))}
          </Tiles>
        </Question>
      )
      break
    case 'cadence':
      page = (
        <Question n={index + 1} total={counted} title={t('cadence.title')} sub={t('cadence.sub')} headingRef={headingRef}>
          <div role="radiogroup" aria-label={t('cadence.title')} className="grid grid-cols-5 gap-2 sm:gap-2.5">
            {POSTS_PER_WEEK.map((v, i) => {
              const on = answers.postsPerWeek === v
              return (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={t('cadence.perWeek', { count: v })}
                  data-option
                  onClick={() => setAnswers({ postsPerWeek: v as PostsPerWeek })}
                  className={cn(
                    'relative flex flex-col items-center gap-0.5 rounded-[6px] border-[1.5px] px-1 py-3 outline-none transition-[border-color,background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper',
                    on
                      ? 'border-flame bg-flame-tint shadow-[0_3px_0_0_theme(colors.flame.DEFAULT)]'
                      : 'border-rule-strong bg-white hover:border-ink'
                  )}
                >
                  <span className="absolute right-1.5 top-1.5 hidden font-mono text-[10px] text-ink-warm sm:inline" aria-hidden>
                    {LETTERS[i]}
                  </span>
                  <span className="font-ibm-plex text-[24px] font-bold leading-none text-ink">{v}</span>
                  <span className="font-sans text-[11.5px] text-ink-soft">{t('cadence.aWeek')}</span>
                </button>
              )
            })}
          </div>
          <Labelled label={t('cadence.whenLabel')}>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="group" aria-label={t('cadence.whenLabel')}>
              {(Object.keys(POSTING_SLOTS) as PostingSlot[]).map((slot) => {
                const on = (answers.slots ?? ['morning']).includes(slot)
                const Icon = SLOT_ICONS[slot]
                return (
                  <button
                    key={slot}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => {
                      const current = answers.slots ?? ['morning']
                      setAnswers({ slots: on ? current.filter((s) => s !== slot) : [...current, slot] })
                    }}
                    className={cn(
                      'flex items-center gap-2.5 rounded-[6px] border-[1.5px] px-3.5 py-3 text-left font-sans text-[14px] text-ink transition-colors',
                      on ? 'border-flame bg-flame-tint font-semibold' : 'border-rule-strong bg-white hover:border-ink'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden />
                    <span className="flex-1">{t(`cadence.slot.${slot}`)}</span>
                    <span className="font-mono text-[12px] text-ink-warm">{POSTING_SLOTS[slot]}</span>
                  </button>
                )
              })}
            </div>
          </Labelled>
          <Labelled label={t('cadence.timezoneLabel')}>
            <TimeZoneSelect value={answers.timezone ?? browserTimeZone()} onChange={(v) => setAnswers({ timezone: v })} />
          </Labelled>
        </Question>
      )
      break
    case 'connect_ai':
      page = (
        <Question n={index + 1} total={counted} title={t('connectAi.title', { ai: aiName })} sub={t(`connectAi.sub.${plan.kind}`, { ai: aiName })} headingRef={headingRef}>
          <LiveStatus
            done={aiConnected}
            waiting={t('connectAi.unlocks', { ai: aiName })}
            doneText={t('connectAi.connected', {
              ai: activeClient ? (matchMcpClient(activeClient.clientName)?.name ?? activeClient.clientName) : aiName,
            })}
          />
          {plan.kind === 'prompt' ? (
            <SetupPromptCard />
          ) : (
            <div className="rounded-[6px] border-[1.5px] border-rule-strong bg-white px-4 py-5 sm:px-6">
              <InstallInstructions
                client={plan.client}
                onAttempt={(method) => recordInstallAttempt(plan.client, method, 'app_onboarding')}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => go('ai')}
            className="self-start font-sans text-[13px] font-semibold text-ink-soft underline underline-offset-2 hover:text-ink"
          >
            {t('connectAi.another')}
          </button>
        </Question>
      )
      break
    case 'connect_socials':
      page = (
        <Question n={index + 1} total={counted} title={t('connectSocials.title')} sub={t('connectSocials.sub')} headingRef={headingRef}>
          <NetworkConnectList picked={answers.networks} />
          {outcomeAdvice}
        </Question>
      )
      break
    case 'first_post':
      page = (
        <Question n={index + 1} total={counted} title={t('firstPost.title')} sub={t('firstPost.sub', { ai: aiName })} headingRef={headingRef}>
          <LiveStatus
            done={Boolean(firstPost)}
            waiting={t('firstPost.unlocks')}
            doneText={
              firstPost?.status === 'published'
                ? t('firstPost.published')
                : firstPost?.status === 'pending_approval'
                  ? t('firstPost.pendingApproval')
                  : t('firstPost.scheduled')
            }
          />
          <PromptBox
            prompt={firstPostPrompt(t, {
              network: networkFor ? tPlatforms(`${networkFor}.name`) : null,
              time: preferredTimes(answers.slots)[0],
              timezone: answers.timezone ?? browserTimeZone(),
            })}
            copyLabel={t('firstPost.copy')}
            copiedLabel={t('firstPost.copied')}
            onCopy={() => trackEvent(EVENTS.ONBOARDING_STEP_COMPLETED, { flow: 'v2', step: 'first_post_prompt_copied', step_number: index + 1, locale })}
          />
        </Question>
      )
      break
    case 'done': {
      const doneItems = (['about', 'connect_ai', 'connect_socials', 'first_post'] as FlowStep[]).map((s) => ({
        s,
        ok:
          s === 'connect_socials'
            ? socialAccounts.length > 0
            : s === 'first_post'
              ? Boolean(firstPost)
              : !progress.skipped.includes(s),
      }))
      // "Set up" only when it is; otherwise say what is left and where.
      const allDone = doneItems.every((i) => i.ok)
      page = (
        <div className="flex flex-col gap-6">
          <CheckCircle2 className={cn('h-10 w-10', allDone ? 'text-ok' : 'text-ink-warm')} aria-hidden />
          <div className="flex flex-col gap-3">
            <h1 ref={headingRef} tabIndex={-1} className="font-ibm-plex text-[30px] font-bold leading-[1.1] text-ink outline-none sm:text-[40px]">
              {allDone ? t('done.title') : t('done.titlePartial')}
            </h1>
            <p className="font-sans text-[15px] leading-[1.45] text-ink-soft">
              {allDone ? t('done.sub') : t('done.subPartial')}
            </p>
          </div>
          <ul className="flex flex-col gap-2">
            {doneItems.map(({ s, ok }) => {
              return (
                <li key={s} className="flex items-center gap-2.5 font-sans text-[14.5px] text-ink">
                  <span className={cn('flex h-5 w-5 items-center justify-center rounded-full', ok ? 'bg-ok' : 'border border-rule-strong bg-white')}>
                    {ok && <Check className="h-3 w-3 text-white" strokeWidth={3} aria-hidden />}
                  </span>
                  <span className={cn(!ok && 'text-ink-soft')}>{t(`done.items.${s}`)}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )
      break
    }
  }

  const isQuestion = QUESTION_STEPS.includes(step)

  return (
    // `data-captures-keys`: this screen answers with letter keys, so app-wide
    // shortcuts stand down while it is up.
    <div data-captures-keys className="fixed inset-0 z-50 flex flex-col bg-paper">
      <div className="flex shrink-0 gap-1.5 px-4 pt-6 sm:px-12" aria-hidden>
        {steps.slice(0, counted).map((s, i) => (
          <div key={s} className={cn('h-1 flex-1 rounded-full transition-colors duration-300', i <= index ? 'bg-flame' : 'bg-rule')} />
        ))}
      </div>

      <div className="flex shrink-0 items-center justify-between px-4 py-[18px] sm:px-12">
        <span className="font-ibm-plex text-[17px] font-bold text-ink">antwork</span>
        {step !== 'done' && (
          <button
            type="button"
            onClick={() => void finish('skipped')}
            disabled={busy}
            className="font-sans text-[13px] font-medium text-ink-soft underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
          >
            {t('skipForNow')}
          </button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-auto px-4 sm:px-8">
        <div className="mx-auto my-auto flex w-full max-w-[760px] flex-col gap-8 py-8">
          {/* The answers being saved cannot change under the save. */}
          <div inert={saving === 'saving'}>{page}</div>
          {saving === 'slow' && (
            <p role="status" className="font-sans text-[12.5px] text-ink-soft">
              {t('slow')}
            </p>
          )}
          {failed && (
            <p role="alert" className="font-sans text-[12.5px] text-danger">
              {t('failed')}
            </p>
          )}
        </div>
      </div>

      {primary.disabled && primary.unlocks && (
        <p id="onboarding-continue-unlocks" className="shrink-0 px-4 pt-4 text-right font-sans text-[13px] text-ink-soft sm:px-12">
          {primary.unlocks}
        </p>
      )}
      <div className={cn('flex shrink-0 items-center gap-3.5 px-4 pb-7 sm:px-12', primary.disabled && primary.unlocks ? 'pt-2' : 'pt-5')}>
        {index > 0 && step !== 'done' && (
          <button
            type="button"
            onClick={back}
            className="inline-flex items-center gap-1.5 rounded-[4px] border-[1.5px] border-rule-strong bg-white px-3.5 py-2.5 font-sans text-[14px] font-medium text-ink hover:border-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">{tQ('previous')}</span>
          </button>
        )}
        <span className="flex-1" />
        {canSkipStep && (
          <button
            type="button"
            onClick={() => skip('skip_step')}
            className="font-sans text-[14px] font-medium text-ink-soft underline-offset-2 hover:text-ink hover:underline"
          >
            {t('skipStep')}
          </button>
        )}
        {isQuestion && (
          <span className="hidden font-mono text-[12px] text-ink-warm sm:inline" aria-hidden>
            {tQ('pressEnter')}
          </span>
        )}
        <button
          type="button"
          onClick={primary.run}
          disabled={primary.disabled}
          aria-busy={saving === 'saving'}
          aria-describedby={primary.disabled && primary.unlocks ? 'onboarding-continue-unlocks' : undefined}
          className={cn(
            'inline-flex items-center gap-2 rounded-[4px] border-[1.5px] border-ink bg-flame px-[22px] py-3 font-sans text-[15px] font-semibold text-ink shadow-[0_3px_0_0_theme(colors.ink.DEFAULT)] transition-[transform,box-shadow] duration-100 hover:-translate-y-[1px] hover:shadow-[0_4px_0_0_theme(colors.ink.DEFAULT)] active:translate-y-[3px] active:shadow-none disabled:hover:translate-y-0 disabled:hover:shadow-[0_3px_0_0_theme(colors.ink.DEFAULT)]',
            saving === 'saving' ? 'disabled:cursor-wait' : 'disabled:cursor-not-allowed disabled:opacity-50'
          )}
        >
          {primary.label}
          {saving === 'saving' ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.5} aria-hidden />
          ) : primary.icon === 'check' ? (
            <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden />
          ) : (
            <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
          )}
        </button>
      </div>
    </div>
  )
}

/** Networks offered: every connect platform this account may use. */
function offeredNetworks(access: Parameters<typeof canUsePlatform>[1]): ConnectPlatform[] {
  return CONNECT_PLATFORMS.filter((p) => canUsePlatform(p, access))
}

type FlowT = (key: string, values?: Record<string, string | number>) => string

/** The first prompt, written from the answers, in the page's language. */
function firstPostPrompt(
  t: FlowT,
  input: { network: string | null; time: string; timezone: string }
): string {
  const network = input.network ?? t('firstPost.anyNetwork')
  return t('firstPost.prompt', { network, time: input.time, timezone: input.timezone })
}

function Question({
  n,
  total,
  title,
  sub,
  headingRef,
  children,
}: {
  n: number
  total: number
  title: string
  sub: string
  headingRef: React.RefObject<HTMLHeadingElement | null>
  children: ReactNode
}) {
  const t = useTranslations('onboarding.flow')
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.13em] text-flame">
          {t('stepOf', { current: n, total })}
        </span>
        <h1 ref={headingRef} tabIndex={-1} className="font-ibm-plex text-[30px] font-bold leading-[1.1] text-ink outline-none sm:text-[40px]">
          {title}
        </h1>
        <p className="font-sans text-[15px] leading-[1.45] text-ink-soft">{sub}</p>
      </div>
      {children}
    </div>
  )
}

function Tiles({
  label,
  multi,
  columns,
  children,
}: {
  label: string
  multi: boolean
  columns?: number
  children: ReactNode[]
}) {
  const rows = Math.ceil(children.length / 2)
  return (
    <div
      role={multi ? 'group' : 'radiogroup'}
      aria-label={label}
      style={{ '--rows': rows } as React.CSSProperties}
      className={cn(
        'grid w-full gap-2.5',
        columns && columns <= 5
          ? 'grid-cols-1 sm:grid-cols-5'
          : 'sm:grid-flow-col sm:grid-cols-2 sm:[grid-template-rows:repeat(var(--rows),auto)]'
      )}
    >
      {children}
    </div>
  )
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-warm">{label}</span>
      {children}
    </label>
  )
}

function TextField({
  value,
  max,
  placeholder,
  onChange,
  autoFocus,
  inputMode,
}: {
  value: string
  max: number
  placeholder: string
  onChange: (value: string) => void
  autoFocus?: boolean
  inputMode?: 'url' | 'text'
}) {
  return (
    <input
      type="text"
      value={value}
      maxLength={max}
      autoFocus={autoFocus}
      inputMode={inputMode}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-[6px] border-[1.5px] border-rule-strong bg-white px-3.5 py-3 font-sans text-[16px] text-ink placeholder:text-ink-warm focus:border-ink focus:outline-none"
    />
  )
}

function TimeZoneSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const zones = useMemo(() => {
    try {
      const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []
      return all.includes(value) ? all : [value, ...all]
    } catch {
      // error-reporting: log-only — an engine without the list offers the browser's own zone.
      return [value]
    }
  }, [value])
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-[6px] border-[1.5px] border-rule-strong bg-white px-3 py-3 font-sans text-[15px] text-ink focus:border-ink focus:outline-none"
    >
      {zones.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, ' ')}
        </option>
      ))}
    </select>
  )
}

/**
 * The live check: a pulsing wait that turns green when the thing lands. The wait
 * is plain text, since a box around it reads as a button or a field. Its border
 * is transparent so the line keeps its height when the green box appears.
 */
function LiveStatus({ done, waiting, doneText }: { done: boolean; waiting: string; doneText: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-2.5 rounded-[6px] border-[1.5px] py-3 font-sans text-[14px]',
        done ? 'border-ok bg-[#E8F3EC] px-3.5 font-semibold text-ink' : 'border-transparent text-ink-soft'
      )}
    >
      {done ? (
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ok">
          <Check className="h-3 w-3 text-white" strokeWidth={3} aria-hidden />
        </span>
      ) : (
        <span className="relative flex h-2.5 w-2.5" aria-hidden>
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-flame opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-flame" />
        </span>
      )}
      {done ? doneText : waiting}
    </div>
  )
}

function PromptBox({
  prompt,
  copyLabel,
  copiedLabel,
  onCopy,
}: {
  prompt: string
  copyLabel: string
  copiedLabel: string
  onCopy: () => void
}) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      onCopy()
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; the
      // prompt stays on screen to select by hand.
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="whitespace-pre-wrap rounded-[6px] border-[1.5px] border-ink bg-white px-4 py-3.5 font-sans text-[15px] leading-[1.5] text-ink">
        {prompt}
      </p>
      <button
        type="button"
        onClick={() => void copy()}
        className="inline-flex items-center gap-2 self-start font-sans text-[14px] font-semibold text-flame hover:text-ink"
      >
        {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        {copied ? copiedLabel : copyLabel}
      </button>
    </div>
  )
}

/**
 * One connect button per network picked, in the order picked; every network
 * when none was. The same start the first-account step and the account manager
 * make: a short-lived connect ticket, then the platform's own connect route.
 */
function NetworkConnectList({ picked }: { picked: ConnectPlatform[] | undefined }) {
  const t = useTranslations('onboarding.flow.connectSocials')
  const tFirst = useTranslations('firstAccount')
  const tPlatforms = useTranslations('firstAccount.platforms')
  const { user, access } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const [starting, setStarting] = useState<ConnectPlatform | null>(null)
  const [instagramCheckOpen, setInstagramCheckOpen] = useState(false)

  const offered = offeredNetworks(access)
  const list = picked?.length ? picked.filter((p) => offered.includes(p)) : offered

  const start = async (platform: ConnectPlatform) => {
    if (!user || !currentWorkspace || starting) return
    setStarting(platform)
    trackEvent(EVENTS.ONBOARDING_STEP_COMPLETED, { flow: 'v2', step: 'connect_socials_started', platform })
    const url = new URL(`/api/socials/${platform}/connect`, window.location.origin)
    url.searchParams.set('workspaceId', currentWorkspace.id)
    url.searchParams.set('userId', user.uid)
    try {
      url.searchParams.set('ticket', await fetchConnectTicket(user, currentWorkspace.id))
    } catch (error) {
      reportClientFailure(error, 'web_onboarding.connect_ticket', { platform })
      setStarting(null)
      return
    }
    markConnectStarted(platform)
    window.location.assign(url.toString())
  }

  return (
    <div className="flex flex-col gap-2.5">
      {list.map((platform) => {
        const account = socialAccounts.find((a) => a.platform === platform)
        const comingSoon = isConnectComingSoon(platform, access.comingSoonExempt)
        return (
          <div
            key={platform}
            className={cn(
              'flex items-center gap-3 rounded-[6px] border-[1.5px] bg-white px-3.5 py-3',
              account ? 'border-ok' : 'border-rule-strong'
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a 24px mark */}
            <img src={getPlatformLogo(platform) ?? ''} alt="" width={24} height={24} className="h-6 w-6 shrink-0 object-contain" />
            <span className="min-w-0 flex-1">
              <span className="block font-sans text-[15px] font-semibold text-ink">{tPlatforms(`${platform}.name`)}</span>
              <span className="block truncate font-sans text-[12.5px] text-ink-soft">
                {account
                  ? t('connectedAs', { handle: account.accountHandle || account.accountName || tPlatforms(`${platform}.name`) })
                  : comingSoon
                    ? tFirst('pick.comingSoon')
                    : tPlatforms(`${platform}.hint`)}
              </span>
            </span>
            {account ? (
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ok">
                <Check className="h-3.5 w-3.5 text-white" strokeWidth={3} aria-hidden />
              </span>
            ) : (
              <button
                type="button"
                disabled={starting !== null || comingSoon}
                onClick={() => {
                  if (platform === 'instagram' && instagramCheckNeeded(false)) {
                    setInstagramCheckOpen(true)
                    return
                  }
                  void start(platform)
                }}
                className="inline-flex items-center gap-1.5 rounded-[4px] border-[1.5px] border-ink bg-flame px-3.5 py-2 font-sans text-[13.5px] font-semibold text-ink shadow-[0_2px_0_0_theme(colors.ink.DEFAULT)] hover:-translate-y-[1px] disabled:opacity-50"
              >
                {starting === platform ? t('opening') : t('connect')}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>
        )
      })}
      {instagramCheckOpen && (
        <InstagramAccountCheck
          surface="connections"
          onContinue={() => {
            setInstagramCheckOpen(false)
            void start('instagram')
          }}
          onCancel={() => setInstagramCheckOpen(false)}
        />
      )}
    </div>
  )
}
