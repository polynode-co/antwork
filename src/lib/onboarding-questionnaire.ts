/**
 * The three questions a new account answers before anything else.
 *
 * Shared by the form and by `api/user/onboarding`, which refuses any value not
 * listed here, so a person property in PostHog can only ever hold one of these
 * keys. Labels live in `onboarding.questionnaire.*` in the message files.
 *
 * The answers are not stored in Firestore. They go to PostHog as properties on
 * `onboarding_finished` and on the person, next to the acquisition data that
 * already lives there — the user document keeps only the stamp that says the
 * questionnaire was answered.
 */

import { MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install'
import { getPlatformLogo } from '@/lib/platform-utils'

/** Where the user heard about Antwork. One answer. */
export const FOUND_VIA = [
  'google',
  'ai_assistant',
  'claude_directory',
  'directory',
  'reddit',
  'linkedin',
  'x',
  'youtube',
  // Its own option, so it is not typed into `other` in variants ("Insta",
  // "imstagram").
  'instagram',
  'friend',
  'other',
] as const
export type FoundVia = (typeof FOUND_VIA)[number]

/**
 * AI tools in use. Several. Seven tools and "other". There is no "None
 * yet"; "other" takes it.
 */
export const AI_TOOLS = [
  'claude',
  'chatgpt',
  'gemini',
  'claude_code',
  'codex',
  'cursor',
  'grok',
  'other',
] as const
export type AiTool = (typeof AI_TOOLS)[number]

/**
 * The install steps an AI-tools answer points at, so Connections can open them
 * straight away. Without it a ChatGPT user on 2026-10-10 skipped the ChatGPT
 * tile, copied the generic setup prompt (which ChatGPT cannot act on) and left
 * for the troubleshooting page. `other` opens nothing.
 */
export const AI_TOOL_CLIENT: Partial<Record<AiTool, McpClientId>> = {
  claude: 'claude-desktop',
  claude_code: 'claude-code',
  chatgpt: 'chatgpt',
  codex: 'codex',
  cursor: 'cursor',
  // The Gemini app, not the CLI: Google moved personal-account CLI users to
  // Antigravity.
  gemini: 'gemini-app',
  grok: 'grok',
}

/**
 * The AI-tools answer for the client someone is connecting from, so the
 * consent screen records it without asking. `null` for a client with no
 * option of its own; the caller sends it as `other` with the client's name.
 */
export function aiToolForClient(clientId: McpClientId | undefined): AiTool | null {
  if (!clientId) return null
  const match = (Object.entries(AI_TOOL_CLIENT) as Array<[AiTool, McpClientId]>).find(([, id]) => id === clientId)
  return match ? match[0] : null
}

/** Session-scoped handoff from the questionnaire to Connections' install panel.
 *  A per-viewer convenience: if storage is blocked, nothing opens, as before. */
export const ONBOARDING_AI_CLIENT_KEY = 'antwork:onboarding-ai-client'

/**
 * The browser's own record that this account finished the questionnaire, so
 * it is never put up a second time while the profile still says otherwise.
 *
 * The profile's `onboardingCompletedAt` is the truth, but each tab holds its
 * own copy, read once at sign-in. On 2026-10-29 a dev email-link signup had
 * two tabs (the one that asked for the link, the one the link opened), each
 * on its own Connections, and answered the questionnaire in both: the second
 * tab's profile predated the first tab's submit. The same gap opens inside a
 * tab between a submit and the profile refresh that follows it. So a submit
 * also writes here: localStorage, because it is shared by every tab and
 * raises a `storage` event in the others, and keyed by account, because two
 * people can share a browser.
 */
export const onboardingDoneKey = (userId: string) => `antwork:onboarding-done:${userId}`

/** Same-tab twin of the `storage` event, which only fires in other tabs. */
export const ONBOARDING_DONE_EVENT = 'antwork:onboarding-done'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export function rememberOnboardingDone(userId: string, storage: StorageLike): void {
  try {
    storage.setItem(onboardingDoneKey(userId), '1')
  } catch {
    // error-reporting: log-only — storage blocked; the profile refresh that
    // follows the submit still hides the questionnaire, as it did before.
  }
}

export function onboardingDoneLocally(userId: string | null | undefined, storage: StorageLike | null): boolean {
  if (!userId || !storage) return false
  try {
    return storage.getItem(onboardingDoneKey(userId)) === '1'
  } catch {
    // error-reporting: log-only — storage blocked reads as "not recorded here",
    // which leaves the profile to decide.
    return false
  }
}

/**
 * Whether Connections puts the questionnaire up: a loaded profile without the
 * stamp, not mid finish flow (see the page), and not once this browser has
 * seen the account finish it.
 */
export function needsOnboardingQuestionnaire(input: {
  profileLoaded: boolean
  completedAt: unknown
  inFinishFlow: boolean
  doneLocally: boolean
}): boolean {
  return input.profileLoaded && !input.completedAt && !input.inFinishFlow && !input.doneLocally
}

/**
 * Social networks the user is active on. Several. Seven and "other". The
 * "other" text is also where demand for platforms we do not publish to yet
 * shows up.
 *
 */
export const ACTIVE_SOCIALS = [
  'instagram',
  'facebook',
  'youtube',
  'tiktok',
  'linkedin',
  'x',
  'pinterest',
  'other',
] as const
export type ActiveSocial = (typeof ACTIVE_SOCIALS)[number]

/**
 * The real mark shown on each option. AI tools take the logo of the client they
 * open and socials the app's platform logo, so the questionnaire shows the same
 * files as the rest of the product. Sources without a brand (an AI answer, a
 * directory, a friend, `other`) get an icon in the form instead.
 */
export const OPTION_LOGOS: Partial<Record<FoundVia | AiTool | ActiveSocial, string>> = {
  google: '/google-logo.png',
  claude_directory: '/claude-logo.png',
  reddit: '/reddit-logo.svg',
  ...Object.fromEntries(
    Object.entries(AI_TOOL_CLIENT).map(([tool, client]) => [tool, MCP_CLIENTS.find((c) => c.id === client)?.logo])
  ),
  ...Object.fromEntries(ACTIVE_SOCIALS.map((social) => [social, getPlatformLogo(social) ?? undefined])),
}

export interface QuestionnaireAnswers {
  foundVia: FoundVia
  /** Free text, only when `foundVia` is `other`. */
  foundViaOther?: string
  aiTools: AiTool[]
  /** Free text, only when `aiTools` includes `other`. */
  aiToolsOther?: string
  activeSocials: ActiveSocial[]
  /** Free text, only when `activeSocials` includes `other`. */
  activeSocialsOther?: string
}

/** Cap for every "other" free-text answer. */
export const FOUND_VIA_OTHER_MAX = 120

/**
 * Whatever was answered before "Skip for now", validated.
 *
 * Skipping used to send no answers at all, so someone who picked "Google
 * search" on the first question and skipped the other two was recorded with no
 * source — and skips undercount every channel the same way. A question left
 * unanswered (no pick, or an empty list) is simply absent here. A value outside
 * the lists still rejects the whole set, for the same reason as below: the
 * form cannot produce one.
 */
export function parsePartialQuestionnaireAnswers(input: unknown): Partial<QuestionnaireAnswers> | null {
  if (input == null) return {}
  if (typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  const out: Partial<QuestionnaireAnswers> = {}

  const foundVia = raw.foundVia
  if (foundVia != null && foundVia !== '') {
    if (typeof foundVia !== 'string' || !(FOUND_VIA as readonly string[]).includes(foundVia)) return null
    out.foundVia = foundVia as FoundVia
  }

  const list = <T extends string>(value: unknown, allowed: readonly T[]): T[] | null | undefined => {
    if (value == null || (Array.isArray(value) && value.length === 0)) return undefined
    if (!Array.isArray(value)) return null
    if (!value.every((v) => typeof v === 'string' && (allowed as readonly string[]).includes(v))) return null
    return Array.from(new Set(value as T[]))
  }
  const aiTools = list(raw.aiTools, AI_TOOLS)
  const activeSocials = list(raw.activeSocials, ACTIVE_SOCIALS)
  if (aiTools === null || activeSocials === null) return null
  if (aiTools) out.aiTools = aiTools
  if (activeSocials) out.activeSocials = activeSocials

  // Kept only when "other" was actually picked for that question, so a value
  // typed and then un-picked does not survive into PostHog.
  const otherText = (picked: boolean | undefined, value: unknown) =>
    picked && typeof value === 'string' ? value.trim().slice(0, FOUND_VIA_OTHER_MAX) : ''
  const foundViaOther = otherText(out.foundVia === 'other', raw.foundViaOther)
  const aiToolsOther = otherText(out.aiTools?.includes('other'), raw.aiToolsOther)
  const activeSocialsOther = otherText(out.activeSocials?.includes('other'), raw.activeSocialsOther)
  if (foundViaOther) out.foundViaOther = foundViaOther
  if (aiToolsOther) out.aiToolsOther = aiToolsOther
  if (activeSocialsOther) out.activeSocialsOther = activeSocialsOther

  return out
}

/**
 * The answers, validated, or null if anything is off.
 *
 * All three questions are required. Values outside the lists are rejected
 * rather than dropped: the form cannot produce them, so one arriving means the
 * form and this list have drifted and the whole submission is suspect.
 */
export function parseQuestionnaireAnswers(input: unknown): QuestionnaireAnswers | null {
  if (!input || typeof input !== 'object') return null
  const partial = parsePartialQuestionnaireAnswers(input)
  if (!partial?.foundVia || !partial.aiTools || !partial.activeSocials) return null
  return partial as QuestionnaireAnswers
}
