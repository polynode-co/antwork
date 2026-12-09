import { NextRequest, NextResponse } from 'next/server'
import { serverErrorResponse } from '@/lib/api-error'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { captureServer } from '@/lib/server-analytics'
import { getPostHogServerClient } from '@/lib/posthog-server-client'
import { EVENTS } from '@/lib/events'
import {
  NOTIFICATION_ERROR,
  NOTIFICATION_PERSON_PROPERTY,
  isNotificationSetting,
  type NotificationPreferences,
} from '@/lib/notification-settings'
import {
  getMessagingConfig,
  isOptedOutOfMarketing,
  isPostHogApiError,
  readServiceAlertPreferences,
  setMarketingOptOut,
  type PostHogApiError,
} from '@/lib/posthog-messaging'

/**
 * GET  /api/user/notification-preferences → `{ preferences }`
 * POST /api/user/notification-preferences  `{ setting, enabled }`
 *
 * Settings → Notifications. Nothing here is stored in Firestore: the marketing
 * switch IS PostHog's opt-out list, and the two service alerts are person
 * properties the workflows filter on. See `src/lib/notification-settings.ts`.
 *
 * 503 `notifications_unconfigured` when the PostHog API key is absent (every
 * env but prd); 502 `notifications_upstream_failed` when PostHog fails. Both
 * are the log tier: neither is a line of our code to change. The log line says
 * whether PostHog refused the key (a credential to replace) or just failed.
 */

function errorBody(status: number, code: string) {
  return NextResponse.json({ error: code, code }, { status })
}

function upstreamFailure(error: PostHogApiError, verb: 'read' | 'write'): NextResponse {
  const kind = error.isKeyRejected ? 'credential rejected' : 'upstream failure'
  console.error(`[notification-preferences] PostHog ${verb} failed (${kind})`, error.message)
  return errorBody(502, NOTIFICATION_ERROR.UPSTREAM)
}

export async function GET(request: NextRequest) {
  const auth = await verifyAuthOrRespond(request)
  if (auth instanceof NextResponse) return auth

  const config = getMessagingConfig()
  if (!config) return errorBody(503, NOTIFICATION_ERROR.UNCONFIGURED)

  const email = auth.decodedToken.email
  try {
    const [optedOut, alerts] = await Promise.all([
      // No email means no marketing email can reach them either: report on.
      email ? isOptedOutOfMarketing(config, email) : Promise.resolve(false),
      readServiceAlertPreferences(config, auth.userId),
    ])
    const preferences: NotificationPreferences = { marketing: !optedOut, ...alerts }
    return NextResponse.json({ preferences })
  } catch (error) {
    if (isPostHogApiError(error)) return upstreamFailure(error, 'read')
    return serverErrorResponse(error, 'api.user.notification_preferences.get', {
      distinctId: auth.userId,
      body: { error: 'Failed to load notification preferences' },
    })
  }
}

export async function POST(request: NextRequest) {
  const auth = await verifyAuthOrRespond(request)
  if (auth instanceof NextResponse) return auth

  const body = await request.json().catch(() => {
    // error-reporting: log-only — a malformed body is refused below as 400.
    return null
  })
  const setting = body?.setting
  const enabled = body?.enabled
  if (!isNotificationSetting(setting) || typeof enabled !== 'boolean') {
    return errorBody(400, NOTIFICATION_ERROR.INVALID)
  }

  // The panel cannot read state without this key, so it cannot offer a write
  // either; refusing here keeps the two halves agreeing in every env.
  const config = getMessagingConfig()
  if (!config) return errorBody(503, NOTIFICATION_ERROR.UNCONFIGURED)

  try {
    if (setting === 'marketing') {
      const email = auth.decodedToken.email
      if (!email) return errorBody(400, NOTIFICATION_ERROR.NO_EMAIL)
      await setMarketingOptOut(config, email, !enabled)
      await captureServer(auth.userId, EVENTS.NOTIFICATION_PREFERENCE_CHANGED, { setting, enabled })
    } else {
      if (!getPostHogServerClient()) return errorBody(503, NOTIFICATION_ERROR.UNCONFIGURED)
      // One call: the event carries the `$set`, so the property and the count
      // of people who changed it cannot disagree.
      await captureServer(
        auth.userId,
        EVENTS.NOTIFICATION_PREFERENCE_CHANGED,
        { setting, enabled },
        { set: { [NOTIFICATION_PERSON_PROPERTY[setting]]: enabled } }
      )
    }
    return NextResponse.json({ setting, enabled })
  } catch (error) {
    if (isPostHogApiError(error)) return upstreamFailure(error, 'write')
    return serverErrorResponse(error, 'api.user.notification_preferences.post', {
      distinctId: auth.userId,
      body: { error: 'Failed to save notification preference' },
    })
  }
}
