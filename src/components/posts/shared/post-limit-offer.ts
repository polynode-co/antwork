import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { billingHref } from '@/lib/billing/billing-link'

/** The monthly post limit's refusal, from `/api/posts/update` (`code`) and `/api/posts/retry` (`error`). */
export const POST_QUOTA_CODE = 'post_quota_exceeded'

/**
 * Whether an answer is the monthly post limit: one post's (`code`, or the
 * retry route's `error`), or a `postIds` call with any version refused for it
 * (`results[].code`).
 */
export function isPostLimitRefusal(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false
  const b = body as { code?: unknown; error?: unknown; results?: unknown }
  if (b.code === POST_QUOTA_CODE || b.error === POST_QUOTA_CODE) return true
  return (
    Array.isArray(b.results) &&
    b.results.some((r) => !!r && typeof r === 'object' && (r as { code?: unknown }).code === POST_QUOTA_CODE)
  )
}

/** Where the refusal sends the person: the composer's link, Settings · Plan & billing on Pro, saying why. */
export function postLimitHref(workspaceId?: string | null): string {
  return billingHref({ plan: 'builder', reason: 'post_limit', workspaceId })
}

/**
 * The refusal's toast, with the way out the composer takes for it
 * (`postLimitHref`). Before this the schedule dialog, the post's page, the
 * Posts list and the calendar said "Upgrade" with nothing to press (#3484).
 * `label` is `posts.details.postLimitUpgrade`; `workspaceId` the refused
 * post's, so the link opens that workspace's billing.
 */
export function offerPostLimitUpgrade(opts: {
  message: string
  description?: ReactNode
  workspaceId?: string | null
  label: string
}): void {
  const { message, description, workspaceId, label } = opts
  const href = postLimitHref(workspaceId)
  toast.error(message, {
    ...(description ? { description } : {}),
    duration: 20000,
    action: { label, onClick: () => window.location.assign(href) },
  })
}
