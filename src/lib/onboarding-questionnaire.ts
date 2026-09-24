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
  'friend',
  'other',
] as const
export type FoundVia = (typeof FOUND_VIA)[number]

/** AI tools in use. Several. `none` is exclusive in the form. */
export const AI_TOOLS = [
  'claude',
  'chatgpt',
  'gemini',
  'cursor',
  'copilot',
  'other',
  'none',
] as const
export type AiTool = (typeof AI_TOOLS)[number]

/**
 * Social networks the user is active on. Several.
 *
 * Deliberately wider than what Antwork can publish to: `bluesky` and `reddit`
 * are here so demand for a platform we do not support yet shows up somewhere.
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
 * The answers, validated, or null if anything is off.
 *
 * All three questions are required. Values outside the lists are rejected
 * rather than dropped: the form cannot produce them, so one arriving means the
 * form and this list have drifted and the whole submission is suspect.
 */
export function parseQuestionnaireAnswers(input: unknown): QuestionnaireAnswers | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>

  const foundVia = raw.foundVia
  if (typeof foundVia !== 'string' || !(FOUND_VIA as readonly string[]).includes(foundVia)) return null

  const list = <T extends string>(value: unknown, allowed: readonly T[]): T[] | null => {
    if (!Array.isArray(value) || value.length === 0) return null
    if (!value.every((v) => typeof v === 'string' && (allowed as readonly string[]).includes(v))) return null
    return Array.from(new Set(value as T[]))
  }
  const aiTools = list(raw.aiTools, AI_TOOLS)
  const activeSocials = list(raw.activeSocials, ACTIVE_SOCIALS)
  if (!aiTools || !activeSocials) return null
  // "None" next to a tool is a contradiction, not an answer.
  if (aiTools.includes('none') && aiTools.length > 1) return null

  // Kept only when "other" was actually picked for that question, so a value
  // typed and then un-picked does not survive into PostHog.
  const otherText = (picked: boolean, value: unknown) =>
    picked && typeof value === 'string' ? value.trim().slice(0, FOUND_VIA_OTHER_MAX) : ''
  const foundViaOther = otherText(foundVia === 'other', raw.foundViaOther)
  const aiToolsOther = otherText(aiTools.includes('other'), raw.aiToolsOther)
  const activeSocialsOther = otherText(activeSocials.includes('other'), raw.activeSocialsOther)

  return {
    foundVia: foundVia as FoundVia,
    ...(foundViaOther ? { foundViaOther } : {}),
    aiTools,
    ...(aiToolsOther ? { aiToolsOther } : {}),
    activeSocials,
    ...(activeSocialsOther ? { activeSocialsOther } : {}),
  }
}
