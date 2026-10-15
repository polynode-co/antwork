'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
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
  managerSetupPrompt,
  scheduleText,
  type AutopilotClient,
  type ManagerDay,
} from '@/lib/manager/manager-prompt'
import { resolveMcpClient, type McpClientId } from '@/lib/mcp-install'
import { cn } from '@/lib/utils'

export interface ManagerClient {
  id: McpClientId | 'other'
  /** The app's name, or null when no AI is connected yet. */
  name: string | null
}

/**
 * The AI the manager is set up in: the client the user called a tool from
 * most recently, resolved by app (`resolveMcpClient`), so a Claude Code user
 * gets Claude Code's setup and not claude.ai's.
 */
export function useManagerClient(): ManagerClient {
  const { userProfile } = useAuth()
  const clients = useConnectedClientsPolling('authenticated', !userProfile?.aiOptOutAt)
  if (!clients?.length) return { id: 'other', name: null }
  const meta = resolveMcpClient(mostRecentlyActive(clients))
  return { id: meta?.id ?? 'other', name: meta?.name ?? null }
}

type Mode = 'autopilot' | 'reminder'

/**
 * Sets up the always-on manager, in whichever AI the user has.
 *
 * - **Runs by itself** (Claude, Claude Code): the user hands their AI one
 *   prompt and it creates a scheduled task that drafts on their subscription.
 * - **Reminder** (every client, and the only mode for the rest): Antwork keeps
 *   the schedule and, on the chosen days, emails a link that opens the AI with
 *   the run prompt ready (`src/lib/manager/nudge.ts`).
 *
 * Lives in the footer of Home's This week strip, opened on demand. The
 * controls are the app's own: day chips in the Pulse range's segmented style,
 * compose's clock for the time, and the design system's Select for the budget.
 */
export function ManagerSetupForm() {
  const t = useTranslations('home.manager')
  const locale = useLocale() === 'es' ? 'es' : 'en'
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { user, userProfile, refreshUserProfile } = useAuth()
  const client = useManagerClient()
  const clientName = client.name ?? t('yourAi')
  const autopilot = isAutopilotClient(client.id) ? (client.id as AutopilotClient) : null
  const saved = userProfile?.managerNudge

  const [mode, setMode] = useState<Mode>(saved || !autopilot ? 'reminder' : 'autopilot')
  const [days, setDays] = useState<ManagerDay[]>(saved?.days ?? DEFAULT_MANAGER_SETTINGS.days)
  const [time, setTime] = useState<string>(saved?.time ?? DEFAULT_MANAGER_SETTINGS.time)
  const [budget, setBudget] = useState<number>(saved?.budget ?? DEFAULT_MANAGER_SETTINGS.budget)
  const effectiveMode: Mode = autopilot ? mode : 'reminder'

  // At least one day stays on: a schedule that never runs is not a setting.
  const toggleDay = (d: ManagerDay) =>
    setDays((cur) => (cur.includes(d) ? (cur.length > 1 ? cur.filter((x) => x !== d) : cur) : [...cur, d]))
  const dayList = MANAGER_DAYS.filter((d) => days.includes(d))

  return (
    <div className="flex flex-col gap-4">
      {autopilot && (
        <Segmented
          label={t('modesLabel')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'autopilot', label: t('modes.autopilot') },
            { value: 'reminder', label: t('modes.reminder') },
          ]}
        />
      )}

      <div className="flex flex-col gap-3 font-sans text-[13px] text-ink">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="w-14 shrink-0 text-ink-soft">{t('every')}</span>
          <div className="flex flex-wrap p-[3px] gap-0.5 border border-[#D8D3C9] rounded-[4px]" role="group" aria-label={t('daysLabel')}>
            {MANAGER_DAYS.map((d) => {
              const on = days.includes(d)
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-label={t(`days.${d}`)}
                  onClick={() => toggleDay(d)}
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
          <Select value={String(budget)} onValueChange={(v) => setBudget(Number(v))}>
            <SelectTrigger className="w-[88px]" aria-label={t('draftsPerWeek')}>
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
          <span className="text-ink-soft">{t('draftsPerWeek')}</span>
        </div>
      </div>

      {effectiveMode === 'autopilot' && autopilot ? (
        <AutopilotSetup client={autopilot} clientName={clientName} days={dayList} time={time} budget={budget} locale={locale} />
      ) : (
        <ReminderSetup
          client={client}
          clientName={clientName}
          days={dayList}
          time={time}
          budget={budget}
          locale={locale}
          workspaceId={workspaceId}
          saved={saved ?? null}
          getToken={() => user?.getIdToken()}
          onSaved={refreshUserProfile}
        />
      )}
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

function ReminderSetup({
  client,
  clientName,
  days,
  time,
  budget,
  locale,
  workspaceId,
  saved,
  getToken,
  onSaved,
}: {
  client: ManagerClient
  clientName: string
  days: ManagerDay[]
  time: string
  budget: number
  locale: 'en' | 'es'
  workspaceId: string
  saved: { days: ManagerDay[]; time: string } | null
  getToken: () => Promise<string> | undefined
  onSaved: () => Promise<void>
}) {
  const t = useTranslations('home.manager.reminder')
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const opens = aiChatUrl(client.id, 'x') !== null

  const send = async (method: 'POST' | 'DELETE') => {
    setState('saving')
    try {
      const token = await getToken()
      if (!token) throw new Error('signed out')
      const res = await fetch('/api/user/manager-nudge', {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body:
          method === 'POST'
            ? JSON.stringify({
                days,
                time,
                budget,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                clientId: client.id,
                workspaceId,
                locale,
              })
            : undefined,
      })
      if (!res.ok) throw new Error(`status ${res.status}`)
      activation.managerNudgeSet(
        method === 'POST'
          ? { enabled: true, days: days.join(','), budget, client_id: client.id }
          : { enabled: false, client_id: client.id },
      )
      await onSaved()
      setState('saved')
      setTimeout(() => setState('idle'), 2400)
    } catch {
      // error-reporting: log-only — the route reports its own failures; here
      // the user sees the error line and can retry.
      setState('error')
    }
  }

  return (
    <>
      <p className="font-sans text-[13px] leading-[19px] text-ink-soft max-w-[640px]">
        {t(opens ? 'introOpen' : 'introCopy', { client: clientName })}
      </p>
      {saved && (
        <p className="font-sans text-[12.5px] font-semibold text-ink">
          {t('on', { when: scheduleText(saved.days, locale), time: saved.time })}
        </p>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
        <button
          type="button"
          disabled={state === 'saving'}
          onClick={() => void send('POST')}
          className={raisedButtonClass('primary', 'md', 'justify-center sm:self-start')}
        >
          {state === 'saved' ? <Check className="w-3.5 h-3.5" /> : null}
          {state === 'saved' ? t('saved') : saved ? t('save') : t('turnOn')}
        </button>
        {saved && (
          <button
            type="button"
            disabled={state === 'saving'}
            onClick={() => void send('DELETE')}
            className="inline-flex items-center justify-center py-1 font-sans text-[13px] font-semibold text-ink underline decoration-rule underline-offset-4 hover:text-flame"
          >
            {t('turnOff')}
          </button>
        )}
      </div>
      {state === 'error' && <p className="font-sans text-[12px] text-danger">{t('error')}</p>}
    </>
  )
}

function Segmented<V extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: V
  onChange: (v: V) => void
  options: { value: V; label: string }[]
}) {
  return (
    <div className="flex self-start p-[3px] gap-0.5 border border-[#D8D3C9] rounded-[4px]" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'px-3 py-[5px] rounded-[3px] font-sans text-[12px] font-semibold transition-colors',
            value === o.value ? 'bg-ink text-white' : 'text-ink-soft hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
