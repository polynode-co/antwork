import { adminDb } from '@/lib/firebase-admin'
import { findNextPostingSlot, readPostingSettings } from '@/lib/posts/daily-cap'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import { zonedParts, type PostingSlot } from '@/lib/posts/posting-settings'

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

/**
 * How a `next_slot` was answered for an account with no posting slots of its
 * own (`fallback: true`): the workspace's preferred times as daily slots, else
 * the soonest time its daily limits and gaps allow. `message` says which.
 */
export interface NextSlotFallback {
  source: 'workspace_preferred_times' | 'soonest_free_time'
  message: string
}

export type NextSlotResolution =
  | { ok: true; at: Date; slot: UsedSlot; fallback?: NextSlotFallback }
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
  /**
   * An account with no slots of its own still gets a time (`NextSlotFallback`)
   * instead of `no_posting_slots`: MCP `schedule_post` and the API, whose
   * callers ask for "the next slot" meaning "when it can go", and the composer's "Next posting slot", which names the
   * people were refused). The composer and the evergreen queue keep the refusal.
   */
  fallback?: boolean
}): Promise<NextSlotResolution> {
  const { workspaceId, accountId, platform } = input
  if (!accountId || !platform) {
    return { ok: false, code: 'not_bound', message: 'This post is not bound to an account, so it has no posting slots.' }
  }
  const workspace = (await adminDb.collection('workspaces').doc(workspaceId).get()).data() ?? {}
  const ownerId = typeof workspace.ownerId === 'string' ? workspace.ownerId : ''
  const schedule = (workspace.settings as { defaultPostingSchedule?: { timezone?: unknown; preferredTimes?: unknown } } | undefined)
    ?.defaultPostingSchedule
  const tz = schedule?.timezone
  const workspaceTimeZone = typeof tz === 'string' && tz ? tz : null
  const base = {
    accountId,
    workspaceId,
    platform,
    ownerId,
    horizonMs: MAX_SCHEDULE_DAYS * 24 * 60 * 60 * 1000 - 60 * 60 * 1000,
    workspaceTimeZone,
    ...(input.postId ? { excludeId: input.postId } : {}),
  }
  const outcome = await findNextPostingSlot(base)
  if (outcome.ok) return { ok: true, at: outcome.at, slot: usedSlot(outcome.slot, outcome.timezone, outcome.at) }
  if (!input.fallback || outcome.code !== 'no_posting_slots') return outcome

  const times = preferredTimes(schedule?.preferredTimes)
  if (times.length) {
    const posting = await readPostingSettings(accountId)
    const timezone = posting?.timezone ?? workspaceTimeZone ?? 'UTC'
    const slots = [1, 2, 3, 4, 5, 6, 7].flatMap((day) => times.map((time) => ({ day, time })))
    const daily = await findNextPostingSlot({ ...base, posting: { ...(posting ?? {}), slots, timezone } })
    if (daily.ok) {
      return {
        ok: true,
        at: daily.at,
        slot: usedSlot(daily.slot, daily.timezone, daily.at),
        fallback: {
          source: 'workspace_preferred_times',
          message:
            `This account has no posting slots, so this used the workspace's preferred times (${times.join(', ')}, ` +
            `${daily.timezone}): the next one free under its daily limits. Tell the user which time it went to.`,
        },
      }
    }
  }
  if (outcome.soonestAt) {
    const at = new Date(outcome.soonestAt)
    const timezone = workspaceTimeZone ?? 'UTC'
    const parts = zonedParts(at.getTime(), timezone)
    const time = `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`
    return {
      ok: true,
      at,
      slot: usedSlot({ day: parts.weekday, time }, timezone, at),
      fallback: {
        source: 'soonest_free_time',
        message:
          'This account has no posting slots and the workspace no preferred times, so this used the soonest time ' +
          "its daily limits and gaps allow. Tell the user which time it went to; slots are set in the account's posting settings.",
      },
    }
  }
  return outcome
}

function usedSlot(slot: PostingSlot, timezone: string, at: Date): UsedSlot {
  return { day: slot.day, time: slot.time, timezone, at: at.toISOString() }
}

/** The workspace's `preferredTimes` that are valid `HH:MM`, deduplicated. */
function preferredTimes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const valid = raw.filter((t): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
  return [...new Set(valid)].sort()
}
