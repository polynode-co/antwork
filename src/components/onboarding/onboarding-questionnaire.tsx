'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check } from 'lucide-react'

import { useAuth } from '@/components/auth/auth-context'
import { RaisedButton } from '@/components/ui/raised-button'
import { PageShell } from '@/components/ui/app-page'
import { cn } from '@/lib/utils'
import {
  ACTIVE_SOCIALS,
  AI_TOOLS,
  FOUND_VIA,
  FOUND_VIA_OTHER_MAX,
  type ActiveSocial,
  type AiTool,
  type FoundVia,
} from '@/lib/onboarding-questionnaire'

/**
 * Three questions a new account answers once, before Connections.
 *
 * Replaced the step-by-step setup (#1330) on 2026-09-24. The answers are the
 * point: where people hear about us (self-reported, which no referrer can
 * tell us — an AI answer or a friend leaves no trace), which AI they already
 * use, and where they post, including networks Antwork does not publish to
 * yet. They go to PostHog through `api/user/onboarding`; see
 * `src/lib/onboarding-questionnaire.ts`.
 *
 * All three are required to continue, and "Skip" is always there: a form you
 * cannot leave loses the people who would have answered one question.
 */
export function OnboardingQuestionnaire() {
  const t = useTranslations('onboarding.questionnaire')
  const { user, refreshUserProfile } = useAuth()

  const [foundVia, setFoundVia] = useState<FoundVia | null>(null)
  const [foundViaOther, setFoundViaOther] = useState('')
  const [aiTools, setAiTools] = useState<AiTool[]>([])
  const [activeSocials, setActiveSocials] = useState<ActiveSocial[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const complete = foundVia !== null && aiTools.length > 0 && activeSocials.length > 0

  // "None" and a tool cannot both be true, so picking one clears the other.
  const toggleAi = (tool: AiTool) =>
    setAiTools((prev) => {
      if (prev.includes(tool)) return prev.filter((x) => x !== tool)
      if (tool === 'none') return ['none']
      return [...prev.filter((x) => x !== 'none'), tool]
    })

  const toggleSocial = (social: ActiveSocial) =>
    setActiveSocials((prev) =>
      prev.includes(social) ? prev.filter((x) => x !== social) : [...prev, social]
    )

  const submit = async (outcome: 'completed' | 'skipped') => {
    if (!user || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const token = await user.getIdToken()
      const res = await fetch('/api/user/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(
          outcome === 'skipped'
            ? { outcome }
            : { outcome, answers: { foundVia, foundViaOther, aiTools, activeSocials } }
        ),
      })
      if (!res.ok) throw new Error(`onboarding ${res.status}`)
      // The page swaps to Connections once the profile carries the stamp.
      await refreshUserProfile()
    } catch {
      // error-reporting: log-only — the route reports its own failures, and a
      // network blip here leaves the user on the form with a retry, which is
      // the whole recovery.
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="mx-auto w-full max-w-[720px] px-4 sm:px-6 py-8 sm:py-12 flex flex-col gap-8">
          <div className="flex flex-col gap-2">
            <h1 className="font-ibm-plex text-[26px] leading-tight font-bold text-ink">{t('title')}</h1>
            <p className="font-sans text-[14px] leading-[22px] text-ink-soft">{t('intro')}</p>
          </div>

          <Question number={1} title={t('foundVia.title')}>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('foundVia.title')}>
              {FOUND_VIA.map((key) => (
                <Chip
                  key={key}
                  role="radio"
                  selected={foundVia === key}
                  onClick={() => setFoundVia(key)}
                  label={t(`foundVia.options.${key}`)}
                />
              ))}
            </div>
            {foundVia === 'other' && (
              <input
                type="text"
                value={foundViaOther}
                maxLength={FOUND_VIA_OTHER_MAX}
                onChange={(e) => setFoundViaOther(e.target.value)}
                placeholder={t('foundVia.otherPlaceholder')}
                aria-label={t('foundVia.otherPlaceholder')}
                className="mt-3 w-full max-w-md rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper px-3 py-2 font-sans text-[14px] text-ink placeholder:text-[#8C857D] focus:border-ink focus:outline-none"
              />
            )}
          </Question>

          <Question number={2} title={t('aiTools.title')} hint={t('pickAll')}>
            <div className="flex flex-wrap gap-2">
              {AI_TOOLS.map((key) => (
                <Chip
                  key={key}
                  selected={aiTools.includes(key)}
                  onClick={() => toggleAi(key)}
                  label={t(`aiTools.options.${key}`)}
                />
              ))}
            </div>
          </Question>

          <Question number={3} title={t('activeSocials.title')} hint={t('pickAll')}>
            <div className="flex flex-wrap gap-2">
              {ACTIVE_SOCIALS.map((key) => (
                <Chip
                  key={key}
                  selected={activeSocials.includes(key)}
                  onClick={() => toggleSocial(key)}
                  label={t(`activeSocials.options.${key}`)}
                />
              ))}
            </div>
          </Question>

          <div className="flex flex-col gap-3 border-t border-[#D8D3C9] pt-6 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => submit('skipped')}
              disabled={busy}
              className="self-start font-sans text-[13px] text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
            >
              {t('skip')}
            </button>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <RaisedButton
                variant="primary"
                onClick={() => submit('completed')}
                disabled={!complete || busy}
                className="px-6 py-2.5 rounded-[4px] font-sans text-[14px] font-semibold"
              >
                {t('continue')}
              </RaisedButton>
              {failed && (
                <p role="alert" className="font-sans text-[12.5px] text-red-700">
                  {t('failed')}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  )
}

function Question({
  number,
  title,
  hint,
  children,
}: {
  number: number
  title: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline gap-3">
        <span className="font-ibm-plex text-[18px] font-bold text-flame tabular-nums">
          {String(number).padStart(2, '0')}
        </span>
        <h2 className="font-sans text-[16px] font-semibold text-ink">{title}</h2>
        {hint && <span className="font-sans text-[12.5px] text-[#8C857D]">{hint}</span>}
      </div>
      <div>{children}</div>
    </section>
  )
}

function Chip({
  label,
  selected,
  onClick,
  role,
}: {
  label: string
  selected: boolean
  onClick: () => void
  role?: 'radio'
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={role === 'radio' ? selected : undefined}
      aria-pressed={role === 'radio' ? undefined : selected}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-2 rounded-[4px] border-[1.5px] px-3 py-2 font-sans text-[13px] transition-colors',
        selected
          ? 'border-ink bg-flame-tint text-ink font-semibold'
          : 'border-[#D8D3C9] bg-paper text-ink-soft hover:border-ink hover:text-ink'
      )}
    >
      {label}
      {selected && <Check className="h-3.5 w-3.5 text-flame" strokeWidth={3} aria-hidden />}
    </button>
  )
}
