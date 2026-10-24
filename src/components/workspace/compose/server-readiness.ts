import type { DraftAssessment } from '@/lib/posts/post-readiness'
import type { PublishVerdict } from '@/lib/posts/publish-verdict'
import type { DraftSaveRequest, DraftSaveResult, WireDraft } from './draft-saver'

/**
 * The server's readiness for what the composer saved, held against what the
 * composer shows now.
 *
 * Every draft save answers with `assessPost`'s draft-phase readiness, the same
 * engine MCP and the REST API refuse with, and `publish`, what would stop a
 * send of that state now (`publish-verdict.ts`). The validation bar shows both
 * for an account while the account's post, as the composer would save it now,
 * is the post the answer judged. Between an edit and the answer to the save it
 * triggers, the two differ and the bar falls back to its own checks; once the
 * answer lands, the server's verdict is what it shows.
 *
 * Pure, so the matching is tested without a composer.
 */

/** One account's answer: the draft phase, and the send verdict beside it. */
export type ServerReadiness = DraftAssessment & {
  /** Null when the route could not judge the send (a lookup failed). */
  publish: PublishVerdict | null
}

/** One save's answer and the state it was given for. */
export interface SavedReadiness {
  state: string
  readiness: ServerReadiness
}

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

/** postId -> the latest answer. A save whose readiness failed drops the old one. */
export function recordSavedReadiness(
  saved: Record<string, SavedReadiness>,
  req: DraftSaveRequest,
  result: Extract<DraftSaveResult, { ok: true }>,
): Record<string, SavedReadiness> {
  const next = { ...saved }
  if (result.readiness) {
    next[result.postId] = {
      state: readinessState(req.draft),
      readiness: { ...result.readiness, publish: result.publish ?? null },
    }
  } else {
    delete next[result.postId]
  }
  return next
}

export interface ReadinessTarget {
  accountId: string | undefined
  postId: string
  /** The post as the composer would save it now. */
  draft: WireDraft
}

/** accountId -> the server's readiness, for each target whose saved state is current. */
export function liveReadiness(
  saved: Record<string, SavedReadiness>,
  targets: readonly ReadinessTarget[],
): Record<string, ServerReadiness> {
  const live: Record<string, ServerReadiness> = {}
  for (const target of targets) {
    const entry = saved[target.postId]
    if (!entry || !target.accountId) continue
    if (entry.state === readinessState(target.draft)) live[target.accountId] = entry.readiness
  }
  return live
}
