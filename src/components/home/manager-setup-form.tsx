'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowUpRight, Check, ClipboardCopy } from 'lucide-react'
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

const TIMES = ['07:07', '08:07', '09:07', '10:07', '12:07', '17:07', '19:07'] as const

const selectClass =
  'h-8 px-2 rounded-[3px] border border-rule bg-paper font-sans text-[13px] text-ink focus:outline-none focus:border-ink'

/**
 * Sets up the always-on manager: a scheduled task in the user's own Claude that
 * drafts the week's posts through Antwork, on their subscription. The user
 * chooses when and how much, then hands Claude one prompt; Claude creates the
 * task itself and the user clicks Schedule.
 *
 * Lives in the footer of Home's This week strip, opened on demand, so it is
 * never a card to dismiss. Copy is the primary action; "Open in Claude"
 * prefills the chat but Claude shows a caution banner above prefilled prompts,
 * so the fine print says so.
 */
export function ManagerSetupForm() {
  const t = useTranslations('home.manager')
  const locale = useLocale() === 'es' ? 'es' : 'en'
  const [day, setDay] = useState<ManagerDay>(DEFAULT_MANAGER_SETTINGS.day)
  const [time, setTime] = useState<string>(DEFAULT_MANAGER_SETTINGS.time)
  const [budget, setBudget] = useState<ManagerBudget>(DEFAULT_MANAGER_SETTINGS.budget)
  const [copied, setCopied] = useState(false)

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

  return (
    <div className="flex flex-col gap-4">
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
  )
}
