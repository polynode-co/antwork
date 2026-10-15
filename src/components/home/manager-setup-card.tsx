'use client'

import { useState, useSyncExternalStore } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowUpRight, Check, ClipboardCopy, X } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { activation } from '@/lib/analytics'
import {
  DEFAULT_MANAGER_SETTINGS,
  MANAGER_BUDGETS,
  MANAGER_DAYS,
  claudeNewChatUrl,
  managerSetupPrompt,
  type ManagerBudget,
  type ManagerDay,
} from '@/lib/manager/manager-prompt'
import { homeCard, homeCardHead, homeCardTitle } from '@/components/home/card'

const DISMISS_KEY = 'antwork:manager-card-dismissed'
const TIMES = ['07:07', '08:07', '09:07', '10:07', '12:07', '17:07', '19:07'] as const

/** Covers a browser that blocks storage: hidden for the rest of the visit. */
let dismissedThisVisit = false

function readDismissed(): boolean {
  if (dismissedThisVisit) return true
  try {
    return window.localStorage.getItem(DISMISS_KEY) === '1'
  } catch {
    // error-reporting: log-only — storage can be blocked; show the card.
    return false
  }
}

/** localStorage has no change event within a tab, so dismissing notifies by hand. */
const listeners = new Set<() => void>()
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const selectClass =
  'h-8 px-2 rounded-[3px] border border-rule bg-paper font-sans text-[13px] text-ink focus:outline-none focus:border-ink'

/**
 * Sets up the always-on manager: a scheduled task in the user's own Claude that
 * drafts the week's posts through Antwork, on their subscription. The only
 * thing to do here is choose when and how much, then hand Claude one prompt;
 * Claude creates the task itself and the user clicks Schedule.
 *
 * Copy is the primary action. "Open in Claude" prefills the chat but Claude
 * shows a caution banner above any prefilled prompt, which reads as alarming
 * on a setup step, so it is the second option and the card says why.
 *
 * Dismissable per browser; nothing is stored server-side, since the
 * configuration lives in the task the user creates.
 */
export function ManagerSetupCard({ accountCount }: { accountCount: number }) {
  const t = useTranslations('home.manager')
  const locale = useLocale() === 'es' ? 'es' : 'en'
  const [day, setDay] = useState<ManagerDay>(DEFAULT_MANAGER_SETTINGS.day)
  const [time, setTime] = useState<string>(DEFAULT_MANAGER_SETTINGS.time)
  const [budget, setBudget] = useState<ManagerBudget>(DEFAULT_MANAGER_SETTINGS.budget)
  const [copied, setCopied] = useState(false)
  // Hidden on the server render, read from storage on the client.
  const dismissed = useSyncExternalStore(subscribe, readDismissed, () => true)

  if (accountCount === 0 || dismissed) return null

  const prompt = managerSetupPrompt({ day, time, budget }, locale)

  const copy = async (action: 'copy' | 'open_app') => {
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; "Open
      // in Claude" still carries the prompt in its URL.
      if (action === 'copy') return
    }
    activation.managerSetupCopied({ action, day, budget })
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

  const dismiss = () => {
    dismissedThisVisit = true
    try {
      window.localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // error-reporting: log-only — storage blocked; hidden for this visit only.
    }
    listeners.forEach((l) => l())
  }

  return (
    <section aria-labelledby="manager-setup-title" className={homeCard}>
      <div className={homeCardHead}>
        <span className={homeCardTitle}>{t('eyebrow')}</span>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('dismiss')}
          className="p-1 text-ink-muted hover:text-ink"
        >
          <X className="w-3.5 h-3.5" aria-hidden />
        </button>
      </div>
      <div className="flex flex-col gap-4 p-[18px]">
        <div className="flex flex-col gap-1.5">
          <h2 id="manager-setup-title" className="font-sans text-[16px] font-semibold leading-[22px] text-ink">
            {t('title')}
          </h2>
          <p className="font-sans text-[13.5px] leading-[20px] text-ink-soft max-w-[680px]">{t('body')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 font-sans text-[13px] text-ink">
          <label className="flex items-center gap-2">
            {t('every')}
            <select value={day} onChange={(e) => setDay(e.target.value as ManagerDay)} className={selectClass}>
              {MANAGER_DAYS.map((d) => (
                <option key={d} value={d}>
                  {t(`days.${d}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            {t('at')}
            <select value={time} onChange={(e) => setTime(e.target.value)} className={selectClass}>
              {TIMES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <select
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value) as ManagerBudget)}
              className={selectClass}
            >
              {MANAGER_BUDGETS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            {t('draftsPerWeek')}
          </label>
        </div>

        <ol className="flex flex-col gap-1 font-sans text-[13px] leading-[19px] text-ink-soft list-decimal pl-5">
          <li>{t('steps.copy')}</li>
          <li>{t('steps.paste')}</li>
          <li>{t('steps.schedule')}</li>
        </ol>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={() => void copy('copy')}
            className={raisedButtonClass('primary', 'md', 'justify-center sm:self-start')}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
            {copied ? t('copied') : t('copy')}
          </button>
          <a
            href={claudeNewChatUrl(prompt)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void copy('open_app')}
            className="inline-flex items-center justify-center gap-1.5 py-1 font-sans text-[13px] font-semibold text-ink underline decoration-rule underline-offset-4 hover:text-flame"
          >
            {t('open')}
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden />
          </a>
        </div>
        <p className="font-sans text-[12px] leading-[17px] text-ink-muted">{t('fineprint')}</p>
      </div>
    </section>
  )
}
