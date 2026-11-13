import { ACCESS_LISTS } from '@/lib/access-lists'

/**
 * Who may still connect a platform held as "coming soon" (`connect-intent.ts`):
 * the users in `ACCESS_LISTS.connectIntentUids`, to test the flow. Server only
 * (#2891).
 */
const COMING_SOON_EXEMPT_USER_IDS: ReadonlySet<string> = new Set(ACCESS_LISTS.connectIntentUids)

export function isComingSoonExempt(userId: string | null | undefined): boolean {
  return !!userId && COMING_SOON_EXEMPT_USER_IDS.has(userId)
}
