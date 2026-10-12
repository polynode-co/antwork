'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check, ChevronDown, ChevronUp } from 'lucide-react'

import { useAuth } from '@/components/auth/auth-context'
import { cn } from '@/lib/utils'
import {
  ACTIVE_SOCIALS,
  AI_TOOL_CLIENT,
  AI_TOOLS,
  FOUND_VIA,
  FOUND_VIA_OTHER_MAX,
  ONBOARDING_AI_CLIENT_KEY,
  type ActiveSocial,
  type AiTool,
  type FoundVia,
} from '@/lib/onboarding-questionnaire'

/**
 * Three questions a new account answers once, before Connections — one per
 * screen, full-screen over the app (design: `antwork.pen`, "App - Onboarding
 * Q1–Q3").
 *
 * The answers are the point: where people hear about us (self-reported, which
 * no referrer can tell us — an AI answer or a friend leaves no trace), which AI
 * they already use, and where they post, including networks Antwork does not
 * publish to yet. They go to PostHog through `api/user/onboarding`; see
 * `src/lib/onboarding-questionnaire.ts`.
 *
 * Keyboard: the letter on each option toggles it, Enter is OK, and ↑/↓ move
 * between questions, the same as the chevrons. A question must be answered to
 * move past it; "Skip for now" is always there, because a form you cannot
 * leave loses the people who would have answered one question.
 */

type StepKey = 'foundVia' | 'aiTools' | 'activeSocials'
const STEPS: StepKey[] = ['foundVia', 'aiTools', 'activeSocials']
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export function OnboardingQuestionnaire() {
  const t = useTranslations('onboarding.questionnaire')
  const { user, userProfile, refreshUserProfile } = useAuth()
  // Someone who answered the source question on the MCP consent screen is not
  // asked it twice; the route accepts a completed set without it for them.
  const steps: StepKey[] = userProfile?.foundViaAnsweredAt ? STEPS.slice(1) : STEPS

  const [step, setStep] = useState(0)
  const [foundVia, setFoundVia] = useState<FoundVia | null>(null)
  // Free text for each question's "other" option, keyed by question.
  const [otherText, setOtherText] = useState<Record<StepKey, string>>({
    foundVia: '',
    aiTools: '',
    activeSocials: '',
  })
  const [aiTools, setAiTools] = useState<AiTool[]>([])
  const [activeSocials, setActiveSocials] = useState<ActiveSocial[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const key = steps[step]
  const last = step === steps.length - 1
  const answered =
    key === 'foundVia' ? foundVia !== null : key === 'aiTools' ? aiTools.length > 0 : activeSocials.length > 0

  const options: readonly string[] =
    key === 'foundVia' ? FOUND_VIA : key === 'aiTools' ? AI_TOOLS : ACTIVE_SOCIALS
  const isSelected = (value: string) =>
    key === 'foundVia'
      ? foundVia === value
      : key === 'aiTools'
        ? aiTools.includes(value as AiTool)
        : activeSocials.includes(value as ActiveSocial)

  const toggle = useCallback(
    (value: string) => {
      if (key === 'foundVia') {
        setFoundVia(value as FoundVia)
      } else if (key === 'aiTools') {
        const tool = value as AiTool
        // "None" and a tool cannot both be true, so picking one clears the other.
        setAiTools((prev) => {
          if (prev.includes(tool)) return prev.filter((x) => x !== tool)
          if (tool === 'none') return ['none']
          return [...prev.filter((x) => x !== 'none'), tool]
        })
      } else {
        const social = value as ActiveSocial
        setActiveSocials((prev) =>
          prev.includes(social) ? prev.filter((x) => x !== social) : [...prev, social]
        )
      }
    },
    [key]
  )

  const submit = useCallback(
    async (outcome: 'completed' | 'skipped') => {
      if (!user || busy) return
      setBusy(true)
      setFailed(false)
      try {
        const token = await user.getIdToken()
        const res = await fetch('/api/user/onboarding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          // A skip sends what was answered so far too. It used to send only the
          // outcome, so "Google search" picked on question one vanished the
          // moment someone skipped question two; the route records each
          // answered question and leaves the rest absent.
          body: JSON.stringify({
            outcome,
            answers: {
              foundVia,
              foundViaOther: otherText.foundVia,
              aiTools,
              aiToolsOther: otherText.aiTools,
              activeSocials,
              activeSocialsOther: otherText.activeSocials,
            },
          }),
        })
        if (!res.ok) throw new Error(`onboarding ${res.status}`)
        // Hand the first AI they named to Connections, which opens its install
        // steps. Only on a real answer: a skip opens nothing.
        const client = outcome === 'completed' ? aiTools.map((a) => AI_TOOL_CLIENT[a]).find(Boolean) : undefined
        if (client) {
          try {
            window.sessionStorage.setItem(ONBOARDING_AI_CLIENT_KEY, client)
          } catch {
            // error-reporting: log-only — storage blocked; the panel simply
            // opens with nothing selected, as it did before.
          }
        }
        // Connections replaces this once the profile carries the stamp.
        await refreshUserProfile()
      } catch {
        // error-reporting: log-only — the route reports its own failures, and a
        // network blip here leaves the user on the form with a retry, which is
        // the whole recovery.
        setFailed(true)
        setBusy(false)
      }
    },
    [user, busy, foundVia, otherText, aiTools, activeSocials, refreshUserProfile]
  )

  const next = useCallback(() => {
    if (!answered || busy) return
    if (last) void submit('completed')
    else setStep((s) => s + 1)
  }, [answered, last, busy, submit])

  const previous = useCallback(() => setStep((s) => Math.max(0, s - 1)), [])

  // Keyboard, Typeform-style. Ignored while typing in an "other" box,
  // except Enter, so a letter typed there does not also toggle an option.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const typing = e.target instanceof HTMLInputElement
      if (e.key === 'Enter') {
        // Enter on an option is OK, not a toggle — clicking one leaves focus on
        // it, and "press Enter" has to work after a mouse pick. Space still
        // toggles. Other buttons (Skip, the chevrons) keep their own Enter.
        if (e.target instanceof HTMLButtonElement && !e.target.dataset.option) return
        e.preventDefault()
        next()
        return
      }
      if (typing) return
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        previous()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        next()
      } else if (e.key.length === 1) {
        const index = LETTERS.indexOf(e.key.toUpperCase())
        if (index >= 0 && index < options.length) {
          // Swallow the keystroke: picking "other" mounts and focuses its text
          // box within this same event, and the letter would land in it.
          e.preventDefault()
          toggle(options[index])
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next, previous, toggle, options])

  // Each question starts at the top, and keyboard focus moves with it.
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: false })
  }, [step])

  const titleId = `onboarding-q-${key}`
  const multi = key !== 'foundVia'
  const twoColumns = key !== 'aiTools'

  return (
    // `data-captures-keys`: this screen answers with letter keys, so app-wide
    // shortcuts (the sidebar's "C" for New post) stand down while it is up.
    <div data-captures-keys className="fixed inset-0 z-50 flex flex-col bg-paper">
      <div className="h-1 w-full shrink-0 bg-rule" aria-hidden>
        <div
          className="h-full bg-flame transition-[width] duration-300"
          style={{ width: `${((step + 1) / steps.length) * 100}%` }}
        />
      </div>

      <div className="flex shrink-0 items-center justify-between px-4 py-5 sm:px-8">
        <span className="font-ibm-plex text-[16px] font-bold text-ink">antwork</span>
        <button
          type="button"
          onClick={() => submit('skipped')}
          disabled={busy}
          className="font-sans text-[13px] text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
        >
          {t('skip')}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-auto px-4 sm:px-8">
        <div className="mx-auto my-auto flex w-full max-w-[720px] flex-col gap-7 py-8">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-1.5 text-flame" aria-hidden>
              <span className="font-mono text-[14px]">{step + 1}</span>
              <ArrowRight className="h-[13px] w-[13px]" />
            </div>
            <h1
              id={titleId}
              ref={headingRef}
              tabIndex={-1}
              className="font-ibm-plex text-[28px] font-bold leading-[34px] text-ink outline-none sm:text-[38px] sm:leading-[44px]"
            >
              {t(`${key}.title`)}
            </h1>
            {multi && <p className="font-sans text-[14px] text-ink-muted">{t('pickAll')}</p>}
          </div>

          <div
            role={multi ? 'group' : 'radiogroup'}
            aria-labelledby={titleId}
            // Questions 1 and 3 have 10–11 options, which ran past the fold on a
            // laptop. Two columns from `sm` up, filled top-to-bottom so the
            // letters still read A, B, C down the left column first.
            style={twoColumns ? ({ '--rows': Math.ceil(options.length / 2) } as React.CSSProperties) : undefined}
            className={cn(
              'grid w-full gap-[9px]',
              twoColumns
                ? 'sm:grid-flow-col sm:grid-cols-2 sm:[grid-template-rows:repeat(var(--rows),auto)]'
                : 'max-w-[560px]'
            )}
          >
            {options.map((value, i) => (
              <Option
                key={value}
                letter={LETTERS[i]}
                label={t(`${key}.options.${value}`)}
                selected={isSelected(value)}
                multi={multi}
                onClick={() => toggle(value)}
              />
            ))}
          </div>

          {isSelected('other') && (
            <input
              key={key}
              type="text"
              autoFocus
              value={otherText[key]}
              maxLength={FOUND_VIA_OTHER_MAX}
              onChange={(e) => setOtherText((prev) => ({ ...prev, [key]: e.target.value }))}
              placeholder={t(`${key}.otherPlaceholder`)}
              aria-label={t(`${key}.otherPlaceholder`)}
              className={cn(
                'w-full rounded-[4px] border-[1.5px] border-rule-strong bg-white px-3 py-2.5 font-sans text-[16px] text-ink placeholder:text-ink-warm focus:border-ink focus:outline-none',
                !twoColumns && 'max-w-[560px]'
              )}
            />
          )}

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={next}
                disabled={!answered || busy}
                className="inline-flex items-center gap-2 rounded-[4px] border-[1.5px] border-ink bg-flame px-5 py-[11px] font-sans text-[15px] font-semibold text-white shadow-[0_3px_0_0_theme(colors.lift)] transition-[transform,box-shadow] duration-100 hover:-translate-y-[1px] hover:shadow-[0_4px_0_0_theme(colors.lift)] active:translate-y-[3px] active:shadow-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-[0_3px_0_0_theme(colors.lift)]"
              >
                {last ? t('finish') : t('ok')}
                <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden />
              </button>
              <span className="hidden font-mono text-[12px] text-ink-warm sm:inline" aria-hidden>
                {t('pressEnter')}
              </span>
            </div>
            {failed && (
              <p role="alert" className="font-sans text-[12.5px] text-danger">
                {t('failed')}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between px-4 py-5 sm:px-8">
        <span className="font-mono text-[12px] text-ink-muted">
          {t('stepOf', { current: step + 1, total: steps.length })}
        </span>
        <div className="flex gap-1.5">
          <NavButton label={t('previous')} onClick={previous} disabled={step === 0}>
            <ChevronUp className="h-4 w-4" />
          </NavButton>
          <NavButton label={t('next')} onClick={next} disabled={!answered || last || busy}>
            <ChevronDown className="h-4 w-4" />
          </NavButton>
        </div>
      </div>
    </div>
  )
}

function Option({
  letter,
  label,
  selected,
  multi,
  onClick,
}: {
  letter: string
  label: string
  selected: boolean
  multi: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role={multi ? 'checkbox' : 'radio'}
      aria-checked={selected}
      data-option
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-[4px] border-[1.5px] px-3 py-[9px] text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper',
        selected ? 'border-flame bg-flame-tint' : 'border-rule-strong bg-white hover:border-ink'
      )}
    >
      <span
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border font-mono text-[12px]',
          selected ? 'border-flame bg-flame text-white' : 'border-rule-strong text-ink-warm'
        )}
        aria-hidden
      >
        {letter}
      </span>
      <span className="flex-1 font-sans text-[16px] text-ink">{label}</span>
      {selected && <Check className="h-4 w-4 shrink-0 text-flame" strokeWidth={2.5} aria-hidden />}
    </button>
  )
}

function NavButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-[30px] w-9 items-center justify-center rounded-[4px] border-[1.5px] border-ink bg-white text-ink shadow-[0_2px_0_0_theme(colors.lift)] transition-[transform,box-shadow] duration-100 active:translate-y-[2px] active:shadow-none disabled:cursor-not-allowed disabled:opacity-40 disabled:active:translate-y-0 disabled:active:shadow-[0_2px_0_0_theme(colors.lift)]"
    >
      {children}
    </button>
  )
}
