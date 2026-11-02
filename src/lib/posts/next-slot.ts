import { adminDb } from '@/lib/firebase-admin'
import { findNextPostingSlot } from '@/lib/posts/daily-cap'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import type { PostingSlot } from '@/lib/posts/posting-settings'

/** What a caller passes as the time to mean "the account's next free posting slot". */
export const NEXT_SLOT = 'next_slot'

export function isNextSlot(value: unknown): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === NEXT_SLOT
}

export interface UsedSlot {
  day: PostingSlot['day']
  time: string
  timezone: string
  at: string
}

export type NextSlotResolution =
  | { ok: true; at: Date; slot: UsedSlot }
  | { ok: false; code: 'no_posting_slots' | 'no_free_slot' | 'not_bound'; message: string; soonestAt?: string }

/**
 * The time `scheduledFor: "next_slot"` means for this post: its account's next
 * free weekly slot (`findNextPostingSlot`), in the account's zone, else the
 * workspace's. One resolver for MCP `schedule_post`, `POST /api/v1/posts/{id}/schedule`
 * and the web's "Add to queue" (GET /api/socials/[accountId]/next-slot).
 */
export async function resolveNextSlot(input: {
  workspaceId: string
  accountId: string | undefined
  platform: string | undefined
  /** Set when rescheduling a post that may already hold a slot. */
  postId?: string
}): Promise<NextSlotResolution> {
  const { workspaceId, accountId, platform } = input
  if (!accountId || !platform) {
    return { ok: false, code: 'not_bound', message: 'This post is not bound to an account, so it has no posting slots.' }
  }
  const workspace = (await adminDb.collection('workspaces').doc(workspaceId).get()).data() ?? {}
  const ownerId = typeof workspace.ownerId === 'string' ? workspace.ownerId : ''
  const tz = (workspace.settings as { defaultPostingSchedule?: { timezone?: unknown } } | undefined)?.defaultPostingSchedule?.timezone
  const outcome = await findNextPostingSlot({
    accountId,
    workspaceId,
    platform,
    ownerId,
    horizonMs: MAX_SCHEDULE_DAYS * 24 * 60 * 60 * 1000 - 60 * 60 * 1000,
    workspaceTimeZone: typeof tz === 'string' && tz ? tz : null,
    ...(input.postId ? { excludeId: input.postId } : {}),
  })
  if (!outcome.ok) return outcome
  return {
    ok: true,
    at: outcome.at,
    slot: { day: outcome.slot.day, time: outcome.slot.time, timezone: outcome.timezone, at: outcome.at.toISOString() },
  }
}
