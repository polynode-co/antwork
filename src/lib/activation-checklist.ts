import type { ScheduledPost } from '@/types/database'

/**
 * The activation funnel as a user sees it: five facts about their workspace,
 * in the order most people meet them.
 *
 * Every step is derived from data the app already holds, never stored. A step
 * done on another device, through the AI, or before this shipped is already
 * ticked, and nothing can drift out of sync with what actually happened.
 *
 * Not sequential. An account can be connected before an AI, and a post
 * written in Compose is a draft whether or not an AI exists, so each step is
 * checked on its own and `next` is only the first one still open.
 *
 * The finish line is `results`, not `ship`. Setup is not the point; a published
 * post that has come back with numbers is the first moment the product has done
 * its job.
 */
export const ACTIVATION_STEPS = ['ai', 'account', 'draft', 'ship', 'results'] as const

export type ActivationStep = (typeof ACTIVATION_STEPS)[number]

export interface ActivationProgress {
  done: Record<ActivationStep, boolean>
  doneCount: number
  /** The first open step, or null once all five are done. */
  next: ActivationStep | null
}

export function activationProgress({
  aiSettled,
  accountCount,
  posts,
}: {
  /** An AI client is connected, or the user has said they will not use one. */
  aiSettled: boolean
  accountCount: number
  posts: ReadonlyArray<Pick<ScheduledPost, 'status' | 'metricsUpdatedAt'>>
}): ActivationProgress {
  // `scheduled` covers both "at a time" and "now": publish-now writes
  // `scheduled` too and goes through the same Cloud Task. A `failed` post did
  // not go out, so it does not count, however close it came.
  const shipped = posts.filter((p) => p.status === 'scheduled' || p.status === 'published')

  const done: Record<ActivationStep, boolean> = {
    ai: aiSettled,
    account: accountCount > 0,
    draft: posts.length > 0,
    ship: shipped.length > 0,
    results: posts.some((p) => p.status === 'published' && Boolean(p.metricsUpdatedAt)),
  }

  const doneCount = ACTIVATION_STEPS.filter((s) => done[s]).length
  const next = ACTIVATION_STEPS.find((s) => !done[s]) ?? null

  return { done, doneCount, next }
}
