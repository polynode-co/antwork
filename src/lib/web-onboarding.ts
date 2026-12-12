/**
 * Web onboarding v2: the full-page flow a website signup goes through on
 * Connections, behind the PostHog flag `web-onboarding-v2`
 * (`src/components/onboarding/web-onboarding-flow.tsx`).
 *
 * Built on Meerko's onboarding (polynode-co/meerko `apps/web/src/lib/onboarding-flow.ts`):
 * questions first, one per page, then setup pages that use the answers instead
 * of asking again. Everything here is pure, so the order, the resume rule, the
 * validation and the first-post prompt are tested without a browser
 * (`test/unit/web-onboarding.test.ts`).
 *
 * Where the answers go:
 * - the user document's `onboardingFlow` (step and answers), so a person who
 *   leaves mid-way resumes at the same page on any device;
 * - the workspace (name, website, timezone, preferred times) through the one
 *   workspace edit, `PATCH /api/workspace/[id]`, so the settings page and the
 *   AI's `get_post_context` already show them;
 * - PostHog, as `onboarding_answer_saved` and person properties
 *   (`api/user/onboarding`, `outcome: 'progress'`).
 *
 * The one-line "what you post" is not stored on the workspace: workspace
 * identity is name, website and logo only (AGENTS.md). It reaches the AI in the
 * first-post prompt the last page hands over.
 */

import { AI_TOOL_CLIENT, AI_TOOLS, FOUND_VIA, FOUND_VIA_OTHER_MAX, type AiTool, type FoundVia } from '@/lib/onboarding-questionnaire'
import { CONNECT_PLATFORMS, type ConnectPlatform } from '@/lib/connections/connect-intent'
import { MCP_CLIENTS, type McpClientId, type McpClientMeta } from '@/lib/mcp-install'

/** The PostHog flag that puts this flow in place of the three-question questionnaire. */
export const WEB_ONBOARDING_V2_FLAG = 'web-onboarding-v2'

/** On for `true` (a boolean rollout) or `test` (an experiment's variant). */
export function webOnboardingV2On(value: string | boolean | undefined | null): boolean {
  return value === true || value === 'test'
}

/** The pages in order. `done` is not counted in "Step n of N". */
export const FLOW = [
  'found_via',
  'about',
  'networks',
  'ai',
  'cadence',
  'connect_ai',
  'connect_socials',
  'first_post',
  'done',
] as const
export type FlowStep = (typeof FLOW)[number]

/** Pages that ask something. The rest set something up from the answers. */
export const QUESTION_STEPS: readonly FlowStep[] = ['found_via', 'about', 'networks', 'ai', 'cadence']

export function isFlowStep(value: unknown): value is FlowStep {
  return typeof value === 'string' && (FLOW as readonly string[]).includes(value)
}

/**
 * The pages this person sees. Someone who answered the source question on the
 * MCP consent screen is not asked it twice.
 */
export function flowFor(input: { foundViaAnswered: boolean }): FlowStep[] {
  return input.foundViaAnswered ? FLOW.filter((s) => s !== 'found_via') : [...FLOW]
}

export const ACCOUNT_KINDS = ['business', 'personal'] as const
export type AccountKind = (typeof ACCOUNT_KINDS)[number]

/** Posts a week. */
export const POSTS_PER_WEEK = [1, 3, 5, 7, 14] as const
export type PostsPerWeek = (typeof POSTS_PER_WEEK)[number]

/** Times of day offered, each one of the workspace's preferred posting times. */
export const POSTING_SLOTS = { morning: '09:00', midday: '13:00', evening: '18:00' } as const
export type PostingSlot = keyof typeof POSTING_SLOTS
const SLOT_KEYS = Object.keys(POSTING_SLOTS) as PostingSlot[]

export const DESCRIPTION_MAX = 160
export const NAME_MAX = 60
export const WEBSITE_MAX = 200

export interface FlowAnswers {
  foundVia?: FoundVia
  foundViaOther?: string
  kind?: AccountKind
  /** The workspace name: the business, or the person's own. */
  name?: string
  /** One line: what they post about and for whom. */
  description?: string
  website?: string
  networks?: ConnectPlatform[]
  ai?: AiTool
  postsPerWeek?: PostsPerWeek
  slots?: PostingSlot[]
  timezone?: string
}

/** What the user document keeps, and what this browser keeps between visits. */
export interface FlowProgress {
  step: FlowStep
  answers: FlowAnswers
  /** Pages passed with Skip, so the summary does not claim them. */
  skipped: FlowStep[]
  /** Milliseconds, to pick the newer of this browser's copy and the server's. */
  at: number
}

export const EMPTY_PROGRESS: FlowProgress = { step: 'found_via', answers: {}, skipped: [], at: 0 }

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    // error-reporting: log-only — an unknown zone is the answer "not valid".
    return false
  }
}

/**
 * The answers, each one kept only if valid. Unlike the questionnaire's parser,
 * one bad field does not reject the rest: every page is optional, and a stale
 * value from an older build should cost that answer, not the person's place.
 */
export function parseFlowAnswers(input: unknown): FlowAnswers {
  if (!input || typeof input !== 'object') return {}
  const raw = input as Record<string, unknown>
  const out: FlowAnswers = {}

  if (typeof raw.foundVia === 'string' && (FOUND_VIA as readonly string[]).includes(raw.foundVia)) {
    out.foundVia = raw.foundVia as FoundVia
    const other = out.foundVia === 'other' ? text(raw.foundViaOther, FOUND_VIA_OTHER_MAX) : ''
    if (other) out.foundViaOther = other
  }
  if (typeof raw.kind === 'string' && (ACCOUNT_KINDS as readonly string[]).includes(raw.kind)) {
    out.kind = raw.kind as AccountKind
  }
  const name = text(raw.name, NAME_MAX)
  if (name) out.name = name
  const description = text(raw.description, DESCRIPTION_MAX)
  if (description) out.description = description
  const website = text(raw.website, WEBSITE_MAX)
  if (website && websiteHost(website)) out.website = website

  if (Array.isArray(raw.networks)) {
    const networks = raw.networks.filter(
      (n): n is ConnectPlatform => typeof n === 'string' && (CONNECT_PLATFORMS as readonly string[]).includes(n)
    )
    if (networks.length) out.networks = Array.from(new Set(networks))
  }
  if (typeof raw.ai === 'string' && (AI_TOOLS as readonly string[]).includes(raw.ai)) {
    out.ai = raw.ai as AiTool
  }
  if (typeof raw.postsPerWeek === 'number' && (POSTS_PER_WEEK as readonly number[]).includes(raw.postsPerWeek)) {
    out.postsPerWeek = raw.postsPerWeek as PostsPerWeek
  }
  if (Array.isArray(raw.slots)) {
    const slots = SLOT_KEYS.filter((s) => (raw.slots as unknown[]).includes(s))
    if (slots.length) out.slots = slots
  }
  if (typeof raw.timezone === 'string' && raw.timezone && isTimeZone(raw.timezone)) {
    out.timezone = raw.timezone
  }
  return out
}

export function parseFlowProgress(input: unknown): FlowProgress | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  if (!isFlowStep(raw.step)) return null
  const skipped = Array.isArray(raw.skipped) ? raw.skipped.filter(isFlowStep) : []
  const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0
  return { step: raw.step, answers: parseFlowAnswers(raw.answers), skipped: Array.from(new Set(skipped)), at }
}

/**
 * Where a returning person starts: the newer of this browser's copy and the
 * user document's, at the page they left, or the first page they see when
 * neither has one. A page they cannot see (the source question, answered on
 * the consent screen since) moves on to the next one.
 */
export function resumeProgress(
  local: FlowProgress | null,
  server: FlowProgress | null,
  steps: readonly FlowStep[]
): FlowProgress {
  const newer = local && server ? (local.at >= server.at ? local : server) : (local ?? server)
  if (!newer) return { ...EMPTY_PROGRESS, step: steps[0] }
  if (steps.includes(newer.step)) return newer
  const next = FLOW.slice(FLOW.indexOf(newer.step)).find((s) => steps.includes(s)) ?? steps[0]
  return { ...newer, step: next }
}

export function nextStep(step: FlowStep, steps: readonly FlowStep[]): FlowStep {
  const i = steps.indexOf(step)
  return steps[Math.min(i + 1, steps.length - 1)]
}

export function previousStep(step: FlowStep, steps: readonly FlowStep[]): FlowStep {
  const i = steps.indexOf(step)
  return steps[Math.max(i - 1, 0)]
}

/** A website as typed ("https://www.acme.com/") down to its host ("acme.com"), or "" when it isn't one. */
export function websiteHost(site: string): string {
  const s = site.trim()
  if (!s) return ''
  try {
    const host = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '').toLowerCase()
    return host.includes('.') ? host : ''
  } catch {
    // error-reporting: log-only — not a URL is the answer "no host".
    return ''
  }
}

/** The website as the workspace stores it: https, as `validateIdentity` requires. */
export function websiteUrl(site: string): string {
  const s = site.trim()
  if (!websiteHost(s)) return ''
  return /^https?:\/\//i.test(s) ? s.replace(/^http:/i, 'https:') : `https://${s}`
}

/** A name to suggest from a website: "acme-studio.com" → "Acme Studio". */
export function nameFromWebsite(site: string): string {
  const host = websiteHost(site)
  if (!host) return ''
  const label = host.split('.')[0]
  return label
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, NAME_MAX)
}

/** The workspace's preferred times, from the slots picked; the morning when none was. */
export function preferredTimes(slots: readonly PostingSlot[] | undefined): string[] {
  const picked = SLOT_KEYS.filter((s) => slots?.includes(s))
  return (picked.length ? picked : (['morning'] as PostingSlot[])).map((s) => POSTING_SLOTS[s])
}

/** The browser's own timezone, or UTC where it cannot say. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    // error-reporting: log-only — an old engine; UTC is the safe default.
    return 'UTC'
  }
}

/**
 * How the AI connect page connects the chosen AI:
 * - `one_click`: a link that opens the client with Antwork filled in;
 * - `steps`: the client's written steps (a config to paste, a command);
 * - `prompt`: no client of ours to name ("other"), so the copyable setup
 *   prompt that already exists, which the AI follows itself.
 */
export type AiConnectPlan =
  | { kind: 'one_click'; client: McpClientMeta }
  | { kind: 'steps'; client: McpClientMeta }
  | { kind: 'prompt' }

export function aiConnectPlan(ai: AiTool | undefined): AiConnectPlan {
  const id: McpClientId | undefined = ai ? AI_TOOL_CLIENT[ai] : undefined
  const client = id ? MCP_CLIENTS.find((c) => c.id === id) : undefined
  if (!client) return { kind: 'prompt' }
  const oneClick = client.install.kind === 'deeplink' || client.install.kind === 'deeplink-copy'
  return { kind: oneClick ? 'one_click' : 'steps', client }
}

/**
 * The network the first post goes to: the first one picked that is connected,
 * else the first connected one, else the first picked.
 */
export function firstPostNetwork(
  picked: readonly ConnectPlatform[] | undefined,
  connected: readonly string[]
): ConnectPlatform | null {
  const inPicked = (picked ?? []).find((p) => connected.includes(p))
  if (inPicked) return inPicked
  const any = connected.find((p): p is ConnectPlatform => (CONNECT_PLATFORMS as readonly string[]).includes(p))
  return any ?? picked?.[0] ?? null
}

/** A post that counts as the first one done: on its way out, or out. */
export function isFirstPostDone(status: string | undefined): boolean {
  return status === 'scheduled' || status === 'published' || status === 'pending_approval' || status === 'waiting_in_app'
}

/**
 * The page a step's state ends on, for `onboarding_answer_saved`: the answer
 * itself, without the free text (a name or a description is the person's own
 * words, and not a funnel property).
 */
export function answerEventValue(step: FlowStep, answers: FlowAnswers): Record<string, unknown> | null {
  switch (step) {
    case 'found_via':
      return answers.foundVia ? { value: answers.foundVia } : null
    case 'about':
      return answers.kind || answers.description || answers.website
        ? {
            value: answers.kind ?? null,
            has_description: Boolean(answers.description),
            has_website: Boolean(answers.website),
          }
        : null
    case 'networks':
      return answers.networks?.length ? { value: answers.networks } : null
    case 'ai':
      return answers.ai ? { value: answers.ai } : null
    case 'cadence':
      return answers.postsPerWeek || answers.slots
        ? {
            value: answers.postsPerWeek ?? null,
            slots: answers.slots ?? [],
            timezone: answers.timezone ?? null,
          }
        : null
    default:
      return null
  }
}
