import { isMediaRequired } from '@/lib/platforms/common/media-specs'
import { resolveMcpClient, type McpClientMeta } from '@/lib/mcp-install'
import { MAX_ROUTINE_ACCOUNTS } from '@/lib/routines/cadence'
import type { RoutineTriggerKind } from '@/lib/routines/trigger'
import type { Draft } from './routine-panels'

/**
 * Ready-made routines for the Autopilot page, from what the user already has:
 * the AIs connected to their account and the accounts in this workspace.
 *
 * Each one is a whole draft for the New routine form (name and brief come from
 * the page's translations), so a click opens the form filled in and nothing is
 * saved until the user saves it.
 *
 * Only what a run really does: a routine run writes posts (`MODE_INSTRUCTIONS`
 * in src/lib/routines/routines.ts) and skips a platform that needs a photo or
 * video when it has none to attach, so suggestions use text-friendly accounts
 * only. Every one starts as drafts the user approves.
 */

/** Every suggestion, also the values `?suggestion=` accepts on `/home?to=routines` (an email's link). */
export const SUGGESTION_KEYS = ['weeklyRecap', 'linkedinRhythm', 'xWeekdays', 'bestPostAgain', 'monthlyNews'] as const
export type SuggestionKey = (typeof SUGGESTION_KEYS)[number]

export interface RoutineSuggestion {
  key: SuggestionKey
  accountIds: string[]
  draft: Pick<Draft, 'accountIds' | 'cadenceKind' | 'days' | 'everyDays' | 'time' | 'mode' | 'maxPostsPerRun'>
}

/** The AI a suggestion is set up for, and how Antwork starts it there. */
export interface SuggestedAi {
  id: string
  name: string
  logo: string
  invert?: boolean
  trigger: RoutineTriggerKind
}

type Account = { id: string; platform: string }

/** At most this many suggestions show at once. */
export const MAX_SUGGESTIONS = 4

/**
 * How a routine runs in this AI. Claude and ChatGPT can be started by Antwork
 * (`claude_routine`, `chatgpt_events` in src/lib/routines/trigger.ts); the rest
 * run it from their own scheduled tasks.
 */
export function triggerFor(clientId: string): RoutineTriggerKind {
  if (clientId === 'claude-code' || clientId === 'claude-desktop') return 'claude_routine'
  // ChatGPT runs it from its own scheduled task for now. Its Antwork start
  // (`chatgpt_events`) needs a ChatGPT Work chat to subscribe, and without one
  // a run fails with `no_subscriptions` (Codex, for one, cannot subscribe).
  // Offer it again once a subscription is known to fire.
  return 'own_scheduler'
}

/**
 * The user's connected AIs, most recently used first, one per app (Claude Code
 * and claude.ai count separately: they run routines differently). Input is
 * what `GET /api/user/mcp-clients` returns, already sorted by last activity.
 */
export function connectedAis(clients: Array<{ clientName: string; surface?: string | null }>): SuggestedAi[] {
  const seen = new Set<string>()
  const out: SuggestedAi[] = []
  for (const c of clients) {
    const meta: McpClientMeta | undefined = resolveMcpClient(c)
    if (!meta || seen.has(meta.id)) continue
    // Automation tools are not an AI that runs a routine from a brief.
    if (meta.id === 'n8n' || meta.id === 'make') continue
    seen.add(meta.id)
    out.push({ id: meta.id, name: meta.name, logo: meta.logo, invert: meta.invert, trigger: triggerFor(meta.id) })
  }
  return out
}

/** Accounts a run can post to without a file: X, LinkedIn, Threads, Facebook and the like. */
export function textAccounts(accounts: Account[]): Account[] {
  return accounts.filter((a) => !isMediaRequired(a.platform))
}

const ids = (list: Account[]) => list.slice(0, MAX_ROUTINE_ACCOUNTS).map((a) => a.id)

/**
 * The suggestions for these accounts, best first, leaving out any whose name
 * matches a routine the user already has (`existingNames`, lowercased), and
 * at most `MAX_SUGGESTIONS`.
 */
export function suggestRoutines(input: {
  accounts: Account[]
  nameOf: (key: SuggestionKey) => string
  existingNames: string[]
}): RoutineSuggestion[] {
  const text = textAccounts(input.accounts)
  if (text.length === 0) return []
  const linkedin = text.filter((a) => a.platform === 'linkedin')
  const x = text.filter((a) => a.platform === 'x' || a.platform === 'twitter')
  const all = ids(text)
  const perRun = (n: number) => Math.max(1, Math.min(n, 5))

  const candidates: RoutineSuggestion[] = [
    {
      key: 'weeklyRecap',
      accountIds: all,
      draft: { accountIds: all, cadenceKind: 'weekly', days: [5], everyDays: 7, time: '16:00', mode: 'draft', maxPostsPerRun: perRun(all.length) },
    },
  ]
  if (linkedin.length) {
    const li = ids(linkedin)
    candidates.push({
      key: 'linkedinRhythm',
      accountIds: li,
      draft: { accountIds: li, cadenceKind: 'weekly', days: [1, 3], everyDays: 2, time: '09:00', mode: 'draft', maxPostsPerRun: perRun(li.length) },
    })
  }
  if (x.length) {
    const xs = ids(x)
    candidates.push({
      key: 'xWeekdays',
      accountIds: xs,
      draft: { accountIds: xs, cadenceKind: 'weekly', days: [1, 2, 3, 4, 5], everyDays: 1, time: '12:00', mode: 'draft', maxPostsPerRun: perRun(xs.length) },
    })
  }
  candidates.push(
    {
      key: 'bestPostAgain',
      accountIds: all,
      draft: { accountIds: all, cadenceKind: 'weekly', days: [2], everyDays: 7, time: '10:00', mode: 'draft', maxPostsPerRun: perRun(Math.min(all.length, 3)) },
    },
    {
      key: 'monthlyNews',
      accountIds: all,
      draft: { accountIds: all, cadenceKind: 'interval', days: [1, 3, 5], everyDays: 30, time: '11:00', mode: 'draft', maxPostsPerRun: perRun(all.length) },
    },
  )

  const taken = new Set(input.existingNames.map((n) => n.trim().toLowerCase()))
  return candidates.filter((s) => !taken.has(input.nameOf(s.key).trim().toLowerCase())).slice(0, MAX_SUGGESTIONS)
}
