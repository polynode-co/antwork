'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowUpRight, Check, ClipboardCopy } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { mostRecentlyActive } from '@/components/onboarding/setup-complete-prompt'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TimeField } from '@/components/workspace/compose/date-time-picker'
import { aiChatUrl } from '@/lib/ai-chat-url'
import { activation } from '@/lib/analytics'
import {
  DEFAULT_MANAGER_SETTINGS,
  MANAGER_BUDGETS,
  MANAGER_DAYS,
  isAutopilotClient,
  managerRunPrompt,
  managerSetupPrompt,
  type AutopilotClient,
  type ManagerDay,
} from '@/lib/manager/manager-prompt'
import { managerClientOptions, type ManagerClient } from '@/lib/manager/manager-clients'
import { cn } from '@/lib/utils'

export type { ManagerClient }

/**
 * The AI the manager is set up in: the client the user called a tool from
 * most recently by default, and any other connected one on request.
 */
export function useManagerClient(): { client: ManagerClient; options: ManagerClient[]; choose: (id: ManagerClient['id']) => void } {
  const { userProfile } = useAuth()
  const clients = useConnectedClientsPolling('authenticated', !userProfile?.aiOptOutAt)
  const [chosen, choose] = useState<ManagerClient['id'] | null>(null)
  const options = clients?.length ? managerClientOptions(clients) : []
  const client = options.find((o) => o.id === chosen) ?? options[0] ?? { id: 'other' as const, name: null }
  return { client, options, choose }
}

/**
 * Sets up the always-on manager, in whichever AI the user has.
 *
 * - **Claude and Claude Code** can run it by themselves: the user hands their
 *   AI one prompt and it creates a scheduled task that drafts on their own
 *   subscription.
 *
 * Lives in the footer of Home's This week strip, opened on demand. The
 * controls are the app's own: one day in the Pulse range's segmented style,
 * compose's clock for the time, and the design system's Select for the budget.
 */
export function ManagerSetupForm() {
  const t = useTranslations('home.manager')
  const locale = useLocale() === 'es' ? 'es' : 'en'
  const { client, options, choose } = useManagerClient()
  const clientName = client.name ?? t('yourAi')
  const autopilot = isAutopilotClient(client.id) ? (client.id as AutopilotClient) : null

  const [days, setDays] = useState<ManagerDay[]>(DEFAULT_MANAGER_SETTINGS.days)
  const [time, setTime] = useState<string>(DEFAULT_MANAGER_SETTINGS.time)
  const [budget, setBudget] = useState<number>(DEFAULT_MANAGER_SETTINGS.budget)

  // One run a week: each run drafts the whole coming week, so "drafts per
  // week" is exactly one run's budget. Several days split the budget across
  // runs, which was harder to explain and added nothing (Iker, 2026-10-15).
  const dayList = days

  const budgetSelect = (
    <Select value={String(budget)} onValueChange={(v) => setBudget(Number(v))}>
      <SelectTrigger className="w-[88px]" aria-label={t(autopilot ? 'draftsPerWeek' : 'drafts')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {MANAGER_BUDGETS.map((b) => (
          <SelectItem key={b} value={String(b)}>
            {b}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  const clientPicker =
    options.length > 1 ? (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 font-sans text-[13px] text-ink">
        <span className="w-14 shrink-0 text-ink-soft">{t('in')}</span>
        <div className="flex flex-wrap p-[3px] gap-0.5 border border-[#D8D3C9] rounded-[4px]" role="radiogroup" aria-label={t('clientLabel')}>
          {options.map((o) => {
            const on = o.id === client.id
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => choose(o.id)}
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-[5px] rounded-[3px] font-sans text-[12px] font-semibold transition-colors',
                  on ? 'bg-ink text-white' : 'text-ink-soft hover:text-ink',
                )}
              >
                {o.logo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={o.logo} alt="" width={14} height={14} className={cn('h-3.5 w-3.5 object-contain', o.invert && on && 'invert')} />
                )}
                {o.name}
              </button>
            )
          })}
        </div>
      </div>
    ) : null

  if (!autopilot) {
    return (
      <div className="flex flex-col gap-4">
        {clientPicker}
        <p className="font-sans text-[13px] leading-[19px] text-ink-soft max-w-[640px]">
          {t('runNow.intro', { client: clientName })}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 font-sans text-[13px] text-ink">
          {budgetSelect}
          <span className="text-ink-soft">{t('drafts')}</span>
        </div>
        <RunNow client={client} clientName={clientName} budget={budget} locale={locale} />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {clientPicker}
      <div className="flex flex-col gap-3 font-sans text-[13px] text-ink">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="w-14 shrink-0 text-ink-soft">{t('every')}</span>
          <div className="flex flex-wrap p-[3px] gap-0.5 border border-[#D8D3C9] rounded-[4px]" role="radiogroup" aria-label={t('daysLabel')}>
            {MANAGER_DAYS.map((d) => {
              const on = days.includes(d)
              return (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={t(`days.${d}`)}
                  onClick={() => setDays([d])}
                  className={cn(
                    'min-w-[44px] px-2.5 py-[5px] rounded-[3px] font-sans text-[12px] font-semibold transition-colors',
                    on ? 'bg-ink text-white' : 'text-ink-soft hover:text-ink',
                  )}
                >
                  {t(`daysShort.${d}`)}
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="w-14 shrink-0 text-ink-soft">{t('at')}</span>
          <TimeField value={time} onChange={setTime} className="flex-none w-[140px]" />
          {budgetSelect}
          <span className="text-ink-soft">{t('draftsPerWeek')}</span>
        </div>
      </div>
      <AutopilotSetup client={autopilot} clientName={clientName} days={dayList} time={time} budget={budget} locale={locale} />
    </div>
  )
}

function AutopilotSetup({
  client,
  clientName,
  days,
  time,
  budget,
  locale,
}: {
  client: AutopilotClient
  clientName: string
  days: ManagerDay[]
  time: string
  budget: number
  locale: 'en' | 'es'
}) {
  const t = useTranslations('home.manager')
  const [copied, setCopied] = useState(false)
  const prompt = managerSetupPrompt({ days, time, budget }, locale, client)
  const openUrl = aiChatUrl(client, prompt)

  const copy = async (action: 'copy' | 'open_app') => {
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; the
      // open link still carries the prompt in its URL.
      if (action === 'copy') return
    }
    activation.managerSetupCopied({ action, days: days.join(','), budget, client_id: client })
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

  return (
    <>
      <ol className="flex flex-col gap-1 font-sans text-[13px] leading-[19px] text-ink-soft list-decimal pl-5">
        <li>{t(`steps.${client}.copy`)}</li>
        <li>{t(`steps.${client}.paste`)}</li>
        <li>{t(`steps.${client}.schedule`)}</li>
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
        {openUrl && (
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void copy('open_app')}
            className="inline-flex items-center justify-center gap-1.5 py-1 font-sans text-[13px] font-semibold text-ink underline decoration-rule underline-offset-4 hover:text-flame"
          >
            {t('open', { client: clientName })}
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden />
          </a>
        )}
      </div>
      <p className="font-sans text-[12px] leading-[17px] text-ink-muted">{t(`fineprint.${client}`)}</p>
    </>
  )
}

/**
 * The one-off for AIs that cannot schedule: the manager's instructions, run
 * once now. Opens the AI with the prompt in the chat and copies it too; a
 * client with no such link (VS Code, Codex…) gets the copy alone.
 */
function RunNow({
  client,
  clientName,
  budget,
  locale,
}: {
  client: ManagerClient
  clientName: string
  budget: number
  locale: 'en' | 'es'
}) {
  const t = useTranslations('home.manager')
  const [copied, setCopied] = useState(false)
  // One run covering the next 7 days.
  const prompt = managerRunPrompt({ days: ['monday'], budget }, locale)
  const openUrl = aiChatUrl(client.id, prompt)

  const copy = async (action: 'copy' | 'open_app') => {
    activation.managerRunOpened({ action, client_id: client.id })
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; the
      // open link still carries the prompt in its URL.
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
        {openUrl ? (
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void copy('open_app')}
            className={raisedButtonClass('primary', 'md', 'justify-center sm:self-start')}
          >
            {t('runNow.open', { client: clientName })}
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => void copy('copy')}
            className={raisedButtonClass('primary', 'md', 'justify-center sm:self-start')}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
            {copied ? t('copied') : t('runNow.copy')}
          </button>
        )}
      </div>
      <p className="font-sans text-[12px] leading-[17px] text-ink-muted">{t('runNow.fineprint')}</p>
    </>
  )
}

