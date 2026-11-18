import type { RoutineCadence, RoutineMode } from '@/lib/routines/cadence'
import type { PublicRoutine } from '@/lib/routines/routines'
import type { RoutineTriggerKind } from '@/lib/routines/trigger'

/**
 * The routine as the form edits it (`Draft`), to and from what the routines
 * API takes, and the AIs the setup steps know by name. Shared by the New /
 * Edit routine page, the suggestions and the "Set it up in your AI" dialog.
 */

export type Draft = {
  name: string
  brief: string
  accountIds: string[]
  cadenceKind: 'weekly' | 'interval'
  days: number[]
  everyDays: number
  time: string
  timezone: string
  mode: RoutineMode
  maxPostsPerRun: number
  triggerKind: RoutineTriggerKind
  fireUrl: string
  /** Only what the user types; empty on an edit keeps the saved token. */
  token: string
  tokenLast4: string | null
}

export function draftFrom(r: PublicRoutine | null, zone: string): Draft {
  if (!r) {
    return { name: '', brief: '', accountIds: [], cadenceKind: 'weekly', days: [1, 3, 5], everyDays: 2, time: '09:00', timezone: zone, mode: 'draft', maxPostsPerRun: 3, triggerKind: 'own_scheduler', fireUrl: '', token: '', tokenLast4: null }
  }
  const c = r.cadence
  return {
    name: r.name,
    brief: r.brief,
    accountIds: r.accountIds,
    cadenceKind: c.kind,
    days: c.kind === 'weekly' ? c.days : [1, 3, 5],
    everyDays: c.kind === 'interval' ? c.everyDays : 2,
    time: c.time,
    timezone: c.timezone,
    mode: r.mode,
    maxPostsPerRun: r.maxPostsPerRun,
    triggerKind: r.trigger?.kind ?? 'own_scheduler',
    fireUrl: r.trigger?.fireUrl ?? '',
    token: '',
    tokenLast4: r.trigger?.tokenLast4 ?? null,
  }
}

export function triggerOf(d: Draft) {
  if (d.triggerKind !== 'claude_routine') return { kind: d.triggerKind }
  return { kind: d.triggerKind, fireUrl: d.fireUrl.trim(), ...(d.token.trim() ? { token: d.token.trim() } : {}) }
}

export function cadenceOf(d: Draft): RoutineCadence {
  return d.cadenceKind === 'weekly'
    ? { kind: 'weekly', days: d.days, time: d.time, timezone: d.timezone }
    : { kind: 'interval', everyDays: d.everyDays, time: d.time, timezone: d.timezone }
}

export type SetupTabId = 'claude' | 'claudecode' | 'chatgpt' | 'grok' | 'codex' | 'other'

/** The AI a routine is being set up for (`SuggestedAi`), when the page knows it. */
export type SetupAi = { id: string; name: string; logo: string; invert?: boolean }

export const SETUP_TABS: { id: SetupTabId; logo: string | null; docs: string }[] = [
  { id: 'claude', logo: '/claude-logo.png', docs: 'claude' },
  { id: 'chatgpt', logo: '/mcp-clients/chatgpt-logo.png', docs: 'chatgpt' },
  { id: 'grok', logo: '/mcp-clients/grok-logo.png', docs: 'grok' },
  { id: 'codex', logo: '/mcp-clients/codex-logo.png', docs: 'codex' },
  { id: 'claudecode', logo: '/claude-code-bot-icon.png', docs: 'codex' },
  { id: 'other', logo: null, docs: '' },
]

/** The tab for an MCP client id (`mcp-install.ts`); any other AI gets "Other", under its own name. */
export function setupTabFor(aiId: string | null | undefined): SetupTabId {
  switch (aiId) {
    case 'claude-desktop':
    case 'claude-duet':
      return 'claude'
    case 'claude-code':
      return 'claudecode'
    case 'chatgpt':
    case 'openai-dots':
      return 'chatgpt'
    case 'grok':
    case 'grok-bot':
      return 'grok'
    case 'codex':
      return 'codex'
    case null:
    case undefined:
      return 'claude'
    default:
      return 'other'
  }
}

/** The trigger Antwork can start this AI with, or null when it runs on its own schedule only. */
export function antworkTriggerFor(tab: SetupTabId): RoutineTriggerKind | null {
  if (tab === 'claude' || tab === 'claudecode') return 'claude_routine'
  // ChatGPT runs it from its own scheduled task for now. Its Antwork start
  // (`chatgpt_events`) needs a ChatGPT Work chat to subscribe, and without one
  // a run fails with `no_subscriptions` (Codex, for one, cannot subscribe).
  // Offer it again once a subscription is known to fire.
  return null
}
