'use client'

import { useState } from 'react'
import { AlarmClock, BellRing, Bot, Check, Copy, X } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { flatButtonClass } from '@/components/ui/flat-button'
import { cn } from '@/lib/utils'
import type { PublicRoutine } from '@/lib/routines/routines'
import type { RoutineTriggerKind } from '@/lib/routines/trigger'
import { cadencePhrase } from './routine-sentence'
import { AiLogo } from './routine-visuals'
import { SETUP_TABS, setupTabFor, type SetupAi, type SetupTabId } from './routine-panels'

type Translate = (key: string, values?: Record<string, string | number>) => string

export function DeleteRoutineDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void; t: Translate }) {
  const { t } = props
  return (
    <AlertDialog open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('form.delete')}</AlertDialogTitle>
          <AlertDialogDescription>{t('form.confirmDelete')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('form.cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={props.onConfirm}>{t('form.delete')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function useCopy() {
  const [copied, setCopied] = useState(false)
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // error-reporting: log-only — a browser that refuses the clipboard; the text is on screen to copy by hand.
    }
  }
  return { copied, copy }
}

function PromptBlock({ text, t }: { text: string; t: Translate }) {
  const { copied, copy } = useCopy()
  return (
    <div className="flex flex-col items-start gap-2.5">
      <code className="w-full px-4 py-3 rounded-[6px] bg-ink font-mono text-[12px] leading-[1.65] text-paper whitespace-pre-wrap break-words">{text}</code>
      <button type="button" onClick={() => void copy(text)} className={flatButtonClass()}>
        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        {copied ? t('setup.copied') : t('setup.copy')}
      </button>
    </div>
  )
}

const TRIGGER_AI: Record<Exclude<RoutineTriggerKind, 'own_scheduler'>, string | null> = {
  claude_routine: 'Claude',
  chatgpt_events: 'ChatGPT',
  webhook: null,
}

/**
 * "Set it up in your AI" (Pencil wP8rO): what to do on the AI's side so the
 * routine runs. For a routine the AI runs on its own schedule, a tab per AI
 * (opened on the one the user chose) and four numbered steps: where to create
 * the task, the connector, the schedule, the prompt. For one Antwork starts,
 * what Antwork does at each run time and the prompt the AI side needs.
 * `justSaved` is the hand-off right after "Save routine".
 */
export function RoutineSetupDialog(props: {
  routine: PublicRoutine | null
  open: boolean
  onOpenChange: (open: boolean) => void
  ai?: SetupAi | null
  justSaved?: boolean
  locale: string
  /** Where "Change token" goes, for a Claude-started routine. */
  changeTokenHref?: string
  t: Translate
}) {
  const r = props.routine
  if (!r) return null
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="w-[640px] max-w-[calc(100vw-2rem)] sm:max-w-[640px] max-h-[calc(100vh-2rem)] p-0 gap-0 overflow-hidden bg-paper border border-rule rounded-[10px] shadow-xl [&>button]:hidden">
        <SetupBody {...props} routine={r} />
      </DialogContent>
    </Dialog>
  )
}

function SetupBody(props: {
  routine: PublicRoutine
  onOpenChange: (open: boolean) => void
  ai?: SetupAi | null
  justSaved?: boolean
  locale: string
  changeTokenHref?: string
  t: Translate
}) {
  const { routine: r, t, ai } = props
  const kind: RoutineTriggerKind = r.trigger?.kind ?? 'own_scheduler'
  const [tab, setTab] = useState<SetupTabId>(() => setupTabFor(ai?.id))
  // "Other" carries the chosen AI's own name and logo when it has no tab of its own.
  const otherAi = ai && setupTabFor(ai.id) === 'other' ? ai : null
  const tabLabel = (id: SetupTabId) => (id === 'other' && otherAi ? otherAi.name : t(`setup.tabs.${id}`))
  const own = kind === 'own_scheduler'
  const aiLabel = own ? tabLabel(tab) : TRIGGER_AI[kind] ?? t('sentence.yourAutomation')
  const eyebrow = props.justSaved ? t('setupDialog.eyebrowSaved', { name: r.name }) : r.name
  const docs = own ? SETUP_TABS.find((x) => x.id === tab)?.docs ?? '' : kind === 'claude_routine' ? 'claude' : kind === 'chatgpt_events' ? 'chatgpt' : 'webhook'

  return (
    <div className="flex flex-col min-w-0 max-h-[calc(100vh-2rem)]">
      <div className="flex items-start justify-between gap-5 px-6 pt-5 pb-4 shrink-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-flame truncate">{eyebrow}</span>
          <DialogTitle className="font-ibm-plex font-light text-[24px] leading-[1.2] text-ink">
            {kind === 'webhook' ? t('setupDialog.titleWebhook') : t('setupDialog.title', { ai: aiLabel })}
          </DialogTitle>
          <DialogDescription className="font-sans text-[13.5px] leading-[1.55] text-ink-soft">
            {own ? t('setupDialog.lead', { ai: aiLabel }) : t(`triggerSetup.${kind}`)}
          </DialogDescription>
        </div>
        <button
          type="button"
          onClick={() => props.onOpenChange(false)}
          aria-label={t('setupDialog.close')}
          className="p-1 -m-1 shrink-0 rounded-[4px] text-ink-muted hover:text-ink"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {own && (
        <div role="tablist" className="flex gap-5 px-6 border-b border-rule overflow-x-auto [scrollbar-width:none] shrink-0">
          {SETUP_TABS.map((x) => {
            const on = tab === x.id
            const logo = x.id === 'other' && otherAi ? otherAi.logo : x.logo
            return (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(x.id)}
                className={cn(
                  'flex items-center gap-1.5 pb-2.5 pt-1 -mb-px border-b-2 font-sans text-[13px] whitespace-nowrap transition-colors',
                  on ? 'border-ink text-ink font-semibold' : 'border-transparent text-ink-soft hover:text-ink',
                )}
              >
                {logo ? <AiLogo ai={{ logo, invert: x.id === 'other' ? otherAi?.invert : false }} size={14} /> : <Bot className="w-3.5 h-3.5 text-ink-muted" aria-hidden />}
                {tabLabel(x.id)}
              </button>
            )
          })}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-6">
        {own ? <OwnSchedulerSteps routine={r} tab={tab} otherAi={otherAi} locale={props.locale} t={t} /> : <AntworkStarted routine={r} kind={kind} changeTokenHref={props.changeTokenHref} t={t} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 bg-band border-t border-rule shrink-0">
        <span className="flex items-center gap-2 font-sans text-[12.5px] text-ink-soft">
          <BellRing className="w-3.5 h-3.5 shrink-0" aria-hidden />
          {t('howItRuns.ownNext2')}
        </span>
        <span className="flex items-center gap-2">
          <Link href={`/docs/autopilot${docs ? `#${docs}` : ''}`} className={flatButtonClass()}>
            {t('setup.docsLink')}
          </Link>
          <button type="button" onClick={() => props.onOpenChange(false)} className={flatButtonClass('primary')}>
            {t('setupDialog.done')}
          </button>
        </span>
      </div>
    </div>
  )
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[32px_minmax(0,1fr)] gap-3 py-4 border-b border-rule last:border-b-0">
      <span className="font-mono text-[12px] text-ink-soft pt-[2px]">{String(n).padStart(2, '0')}</span>
      <div className="flex flex-col gap-3 min-w-0 font-sans text-[14px] leading-[1.55] text-ink">{children}</div>
    </li>
  )
}

function OwnSchedulerSteps(props: { routine: PublicRoutine; tab: SetupTabId; otherAi: SetupAi | null; locale: string; t: Translate }) {
  const { routine: r, tab, t } = props
  const connectorKey = tab === 'chatgpt' || tab === 'grok' || tab === 'codex' ? tab : 'default'
  return (
    <ol className="flex flex-col">
      <Step n={1}>{tab === 'other' ? t('setup.where.other', { ai: props.otherAi?.name ?? t('setup.yourAi') }) : t(`setup.where.${tab}`)}</Step>
      <Step n={2}>{t(`setup.connector.${connectorKey}`)}</Step>
      <Step n={3}>
        <span>{t('setup.scheduleStep')}</span>
        <span className="flex items-center gap-2 w-fit px-3 py-2 bg-white border border-rule rounded-[6px] font-mono text-[12px] text-ink">
          <AlarmClock className="w-3.5 h-3.5 text-ink-muted" aria-hidden />
          {cadencePhrase(r.cadence, props.locale, t)} · {r.cadence.timezone}
        </span>
      </Step>
      <Step n={4}>
        <span>{t('setup.pasteStep')}</span>
        <PromptBlock text={t('setup.promptText', { name: r.name, id: r.id })} t={t} />
      </Step>
    </ol>
  )
}

function AntworkStarted(props: { routine: PublicRoutine; kind: Exclude<RoutineTriggerKind, 'own_scheduler'>; changeTokenHref?: string; t: Translate }) {
  const { routine: r, kind, t } = props
  // A Claude routine treats the text Antwork sends as data, so its own prompt has to say to follow it.
  const prompt = kind === 'chatgpt_events' ? t('triggerSetup.chatgptPrompt', { id: r.id }) : kind === 'claude_routine' ? t('triggerSetup.claudePrompt') : null
  return (
    <div className="flex flex-col gap-4 py-5">
      {kind === 'claude_routine' && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {r.trigger.tokenLast4 && <span className="font-sans text-[13px] text-ink-soft">{t('triggerSetup.tokenSaved', { last4: r.trigger.tokenLast4 })}</span>}
          {props.changeTokenHref && (
            <Link href={props.changeTokenHref} className="font-sans text-[13px] font-medium text-ink underline underline-offset-2 hover:text-flame">
              {t('triggerSetup.changeToken')}
            </Link>
          )}
        </div>
      )}
      {prompt && <PromptBlock text={prompt} t={t} />}
    </div>
  )
}
