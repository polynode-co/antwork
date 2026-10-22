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
  // Added 2026-10-18, so these are not typed into `other`.
  'instagram',
  'friend',
  'other',
] as const
export type FoundVia = (typeof FOUND_VIA)[number]

/** AI tools in use. Several. `none` is exclusive in the form. */
export const AI_TOOLS = [
  'claude',
  // Added 2026-10-13. Claude Code users connect through the claude.ai
  // connector, so analytics counted them as Claude.
  // Without the option nobody could say so here either.
  'claude_code',
  'chatgpt',
  'codex',
  'gemini',
  'cursor',
  'copilot',
  'other',
  'none',
] as const
export type AiTool = (typeof AI_TOOLS)[number]

/**
 * The install steps an AI-tools answer points at, so Connections can open them
 * straight away. Without it a ChatGPT user on 2026-10-10 skipped the ChatGPT
 * tile, copied the generic setup prompt (which ChatGPT cannot act on) and left
 * for the troubleshooting page. Unmapped answers (`other`, `none`) open nothing.
 */
export const AI_TOOL_CLIENT: Partial<Record<AiTool, string>> = {
  claude: 'claude-desktop',
  claude_code: 'claude-code',
  chatgpt: 'chatgpt',
  codex: 'codex',
  cursor: 'cursor',
  copilot: 'vscode',
  gemini: 'gemini-cli',
}

/** Session-scoped handoff from the questionnaire to Connections' install panel.
 *  A per-viewer convenience: if storage is blocked, nothing opens, as before. */
export const ONBOARDING_AI_CLIENT_KEY = 'antwork:onboarding-ai-client'

/**
 * Social networks the user is active on. Several.
 *
 * Deliberately wider than what Antwork can publish to: `reddit` is here so
 * demand for a platform we do not support yet shows up somewhere. (`bluesky`
 * was too, until it became the ninth publishing platform.)
 */
export const ACTIVE_SOCIALS = [
  'linkedin',
  'x',
  'instagram',
  'threads',
  'facebook',
  'tiktok',
  'youtube',
  'pinterest',
  'bluesky',
  'reddit',
  'other',
] as const
export type ActiveSocial = (typeof ACTIVE_SOCIALS)[number]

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
  // "None" next to a tool is a contradiction, not an answer.
  if (aiTools?.includes('none') && aiTools.length > 1) return null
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
