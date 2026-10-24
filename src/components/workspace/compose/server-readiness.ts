import type { DraftAssessment } from '@/lib/posts/post-readiness'
import type { PublishVerdict } from '@/lib/posts/publish-verdict'
import type { DraftSaveRequest, DraftSaveResult, WireDraft } from './draft-saver'

/**
 * The server's verdicts on the composer's posts, held against what the
 * composer shows now.
 *
 * Two sources answer with the same pair, `assessPost`'s draft phase and
 * `publish` (what would stop a send now, `publish-verdict.ts`):
 *
 * - every draft save (`/api/posts/draft`), for the state it wrote;
 * - the live check (`/api/posts/check`, `post-checker.ts`), for the state on
 *   screen about 600 ms after the last change, saved or not.
 *
 * Answers are kept per account with the state they judged; the newest few, so
 * one that lands late (a save sent before a check) cannot push out a fresher
 * one. The validation bar uses, per account, the newest answer whose state is
 * the post as the composer would send it now:
 *
 * - **the whole state matches**: every verdict applies;
 * - **only the text (or its mention tags) moved**: the verdicts that do not
 *   read the text still apply (media, the TikTok audience and rules, the
 *   Pinterest board, the daily cap), so they hold steady while the user types
 *   and the next check catches up. The text verdicts (characters, empty text,
 *   mentions, the YouTube title) are left to the bar's own count until then.
 *
 * Anything else (another account, other media, other options) matches
 * nothing, and the bar shows no server verdict until the next answer.
 *
 * Pure, so the matching is tested without a composer.
 */

/** One account's answer: the draft phase, and the send verdict beside it. */
export type ServerReadiness = DraftAssessment & {
  /** Null when the route could not judge the send (a lookup failed). */
  publish: PublishVerdict | null
}

/** An answer that applies to the post on screen. */
export type LiveReadiness = ServerReadiness & {
  /**
   * The answer judged this exact text. False: it judged other text with the
   * same account, media and options, and its text verdicts are not to be used.
   */
  textCurrent: boolean
}

/** One answer and the state it was given for. */
export interface StateAnswer {
  state: string
  /** The state without the text: what the non-text verdicts read. */
  settings: string
  readiness: ServerReadiness
}

/** accountId -> its answers, newest first. */
export type AnswerBook = Record<string, StateAnswer[]>

/** Answers kept per account. */
const KEEP = 4

/** Send-verdict codes that read the text; dropped from an answer for other text. */
const TEXT_BLOCKERS = new Set(['text_required', 'over_character_limit'])

/**
 * What readiness depends on: the account, the content and the account's
 * options. Not the time, which moves on its own and changes no verdict.
 * Both sides are built by `buildTargetDraftPayload`, so key order agrees.
 */
export function readinessState(draft: WireDraft): string {
  return JSON.stringify({
    accountId: draft.accountId ?? null,
    content: draft.content,
    platformMetadata: draft.platformMetadata ?? null,
  })
}

/** `readinessState` without the text and its mention tags. */
export function settingsState(draft: WireDraft): string {
  return JSON.stringify({
    accountId: draft.accountId ?? null,
    mediaUrls: draft.content.mediaUrls,
    platformMetadata: draft.platformMetadata ?? null,
  })
}

/** The book with `readiness` recorded as the newest answer for `draft`'s account. */
export function recordAnswer(
  book: AnswerBook,
  draft: WireDraft,
  readiness: ServerReadiness | null,
): AnswerBook {
  const accountId = draft.accountId
  // No account: nothing is shown for it. No readiness: nothing was judged.
  if (!accountId || !readiness) return book
  const state = readinessState(draft)
  const kept = (book[accountId] ?? []).filter((answer) => answer.state !== state)
  return {
    ...book,
    [accountId]: [{ state, settings: settingsState(draft), readiness }, ...kept].slice(0, KEEP),
  }
}

/** A landed draft save's answer, for the state it sent. */
export function recordSavedReadiness(
  book: AnswerBook,
  req: DraftSaveRequest,
  result: Extract<DraftSaveResult, { ok: true }>,
): AnswerBook {
  return recordAnswer(
    book,
    req.draft,
    result.readiness ? { ...result.readiness, publish: result.publish ?? null } : null,
  )
}

export interface ReadinessTarget {
  accountId: string | undefined
  /** The post as the composer would send it now. */
  draft: WireDraft
}

/** The answer with the verdicts that read the text taken out. */
function withoutTextVerdicts(readiness: ServerReadiness): LiveReadiness {
  return {
    ...readiness,
    publish: readiness.publish
      ? { ...readiness.publish, blockers: readiness.publish.blockers.filter((b) => !TEXT_BLOCKERS.has(b.code)) }
      : null,
    textCurrent: false,
  }
}

/** accountId -> the newest answer that applies to the target as it is now. */
export function liveReadiness(
  book: AnswerBook,
  targets: readonly ReadinessTarget[],
): Record<string, LiveReadiness> {
  const live: Record<string, LiveReadiness> = {}
  for (const target of targets) {
    if (!target.accountId) continue
    const answers = book[target.accountId]
    if (!answers?.length) continue
    const state = readinessState(target.draft)
    const exact = answers.find((answer) => answer.state === state)
    if (exact) {
      live[target.accountId] = { ...exact.readiness, textCurrent: true }
      continue
    }
    const settings = settingsState(target.draft)
    const sameSettings = answers.find((answer) => answer.settings === settings)
    if (sameSettings) live[target.accountId] = withoutTextVerdicts(sameSettings.readiness)
  }
  return live
}
