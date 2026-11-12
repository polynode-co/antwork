import { toast } from 'sonner'
import { ApiResponseError } from '@/lib/client-failure'
import { billingHref } from '@/lib/billing/billing-link'

/**
 * The browser's side of the media storage limit (`storage-limit.ts`): an
 * upload our routes refused with `storage_limit_reached`, and the toast that
 * says so with a link to the Plan & billing settings
 * (`/workspace/<id>/settings?section=billing&plan=<next>&reason=storage_limit`,
 * or `/billing?...` where no workspace was known).
 *
 * Recognised by `name` and `code`, not `instanceof`: the error can cross
 * Next.js chunks.
 */

export const STORAGE_LIMIT_CODE = 'storage_limit_reached'

export function isStorageLimitError(error: unknown): error is ApiResponseError {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'ApiResponseError' &&
    (error as { code?: unknown }).code === STORAGE_LIMIT_CODE
  )
}

/** An in-app plan link: `/billing…`, or a workspace's Settings on the billing section. */
const BILLING_HREF = /^\/(billing(?:[?#]|$)|workspace\/[^/?#]+\/settings\?(?:[^#]*&)?section=billing(?:[&#]|$))/

/** The plan page link the refusal named, or the generic one with the reason. */
export function storageLimitHref(error: ApiResponseError): string {
  const href = error.body?.upgradeHref
  return typeof href === 'string' && BILLING_HREF.test(href) ? href : billingHref({ reason: 'storage_limit' })
}

/**
 * Say the library is full, with "See plans". `t` is `media.storage`. Stays
 * until dismissed: an upgrade prompt that fades before it is read is noise.
 */
export function showStorageLimitToast(
  error: ApiResponseError,
  t: (key: 'full' | 'fullBody' | 'fullBodyTopPlan' | 'upgrade') => string,
  options: { id?: string | number } = {}
): void {
  const href = storageLimitHref(error)
  // On Agency no plan holds more, so there is no "See plans" to offer.
  const topPlan = error.body?.topPlan === true
  toast.error(t('full'), {
    ...(options.id !== undefined ? { id: options.id } : {}),
    description: t(topPlan ? 'fullBodyTopPlan' : 'fullBody'),
    duration: Infinity,
    ...(topPlan
      ? {}
      : {
          action: {
            label: t('upgrade'),
            onClick: () => {
              window.location.assign(href)
            },
          },
        }),
  })
}
