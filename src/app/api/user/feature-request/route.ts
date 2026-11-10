import { NextRequest, NextResponse } from 'next/server'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { serverErrorResponse } from '@/lib/api-error'
import { rateLimit } from '@/lib/rate-limit'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { FEATURE_REQUEST_LIMITS } from '@/lib/feature-request-limits'
import { EmailService } from '@/services/email-service'

/**
 * POST /api/user/feature-request  `{ kind?, request, why?, workspaceId?, page? }` → `{ ok }`
 *
 * The sidebar's "Request feature" and "Report issue" modals (`kind` `feature`,
 * the default, or `issue`; for an issue `why` is what they expected). Signed-in only, so it needs none of
 * the contact form's anti-bot checks: the sender is known, and the email's
 * reply-to is their account address. A per-user limit keeps a stuck button
 * from flooding the inbox.
 */

export const dynamic = 'force-dynamic'

const RATE_LIMIT = { count: 5, windowMs: 60 * 60 * 1_000 }

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

export async function POST(request: NextRequest) {
  const auth = await verifyAuthOrRespond(request)
  if (auth instanceof NextResponse) return auth

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    // error-reporting: log-only — a body we cannot parse is the caller's problem.
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 })
  }

  const text = str(body.request)
  const why = str(body.why)
  const workspaceId = str(body.workspaceId) || null
  const kind = body.kind === 'issue' ? 'issue' : 'feature'
  // The app path they were on, for an issue the first clue. Ours to show, so bounded.
  const page = str(body.page).slice(0, 300) || null
  const { request: reqLimit, why: whyLimit } = FEATURE_REQUEST_LIMITS
  if (text.length < reqLimit.min || text.length > reqLimit.max) {
    return NextResponse.json({ error: 'invalid_fields', field: 'request' }, { status: 400 })
  }
  if (why.length > whyLimit.max) {
    return NextResponse.json({ error: 'invalid_fields', field: 'why' }, { status: 400 })
  }

  const email = auth.decodedToken.email
  if (!email) {
    return NextResponse.json({ error: 'no_email' }, { status: 400 })
  }

  const verdict = rateLimit(`feedback:${kind}:${auth.userId}`, RATE_LIMIT.count, RATE_LIMIT.windowMs)
  if (!verdict.allowed) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } }
    )
  }

  try {
    await EmailService.sendFeatureRequest({
      email,
      name: str(auth.decodedToken.name) || email,
      userId: auth.userId,
      workspaceId,
      kind,
      page,
      request: text,
      why,
    })
  } catch (error) {
    // `$exception`: the user was about to be told it arrived. Every cause is ours.
    return serverErrorResponse(error, 'api.user.feature_request', {
      body: { error: 'send_failed' },
      fingerprint: `${kind === 'issue' ? 'issue_report' : 'feature_request'}:send_failed`,
      distinctId: auth.userId,
    })
  }

  await captureServer(auth.userId, kind === 'issue' ? EVENTS.ISSUE_REPORT_SENT : EVENTS.FEATURE_REQUEST_SENT, {
    has_why: why.length > 0,
    length: text.length,
    ...(workspaceId ? { workspace_id: workspaceId } : {}),
  })
  return NextResponse.json({ ok: true })
}
