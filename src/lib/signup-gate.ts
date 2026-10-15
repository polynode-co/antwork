import { createHash } from 'crypto'
import { Timestamp } from 'firebase-admin/firestore'
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { log } from '@/lib/log'
import { EmailService } from '@/services/email-service'

/**
 * The signup gate: decides whether a brand-new account may get its first
 * workspace, which is what makes an account able to do anything at all.
 *
 * Signup itself happens between the browser and Google (Google sign-in or an
 * email magic link, plain Firebase Auth, no Identity Platform), so there is no
 * hook before the account exists, and a captcha on our page would be skipped by
 * anyone calling Firebase directly. The first thing every account needs from
 * us is a workspace (Firestore rules forbid creating one client-side), and
 * both paths create it through `createWorkspaceForUser`: the web onboarding
 * page and the agent's OAuth provisioning. So that is the door.
 *
 * Two signals, both cheap:
 * - a disposable email domain (Google accounts are never disposable, so this
 *   catches magic-link sign-ups);
 * - more than `IP_DAILY_LIMIT` new accounts from one IP in a UTC day (web
 *   path only: the agent's call does not carry the user's IP).
 *
 * A held account gets no workspace, and Iker gets an email to review it. To
 * release one, set `status: "passed"` on its `signup_checks/{uid}` document
 * (deleting it would only re-run the same checks); the user's next visit to
 * the app provisions the workspace.
 *
 * Only accounts younger than `NEW_ACCOUNT_MS` are checked, so nobody who
 * signed up before the gate existed is ever held. The verdict lives in
 * `signup_checks/{uid}`, which only the server can read or write: on the user
 * doc the owner could delete it.
 */

export type HoldReason = 'disposable_email' | 'ip_velocity'
export type GateResult = { held: false } | { held: true; reason: HoldReason }

export const IP_DAILY_LIMIT = 3
export const NEW_ACCOUNT_MS = 48 * 3_600_000

/** Common throwaway-inbox domains. Not exhaustive, and does not need to be: it is one signal of two, and a hold is reviewed by a person. */
const DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com', '10minutemail.net', '20minutemail.com', '33mail.com', 'anonaddy.me', 'burnermail.io',
  'byom.de', 'cuvox.de', 'dayrep.com', 'discard.email', 'dispostable.com', 'dropmail.me', 'einrot.com',
  'emailondeck.com', 'fakeinbox.com', 'fakemail.net', 'fleckens.hu', 'getairmail.com', 'getnada.com',
  'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.info', 'guerrillamail.net',
  'guerrillamail.org', 'guerrillamailblock.com', 'gustr.com', 'harakirimail.com', 'inboxbear.com',
  'inboxkitten.com', 'jourrapide.com', 'mail.tm', 'mailcatch.com', 'maildrop.cc', 'mailinator.com',
  'mailinator.net', 'mailnesia.com', 'mailpoof.com', 'mailsac.com', 'mintemail.com', 'moakt.com',
  'mohmal.com', 'mytemp.email', 'nada.email', 'pokemail.net', 'rhyta.com', 'sharklasers.com', 'spam4.me',
  'spambox.us', 'spamgourmet.com', 'superrito.com', 'teleworm.us', 'temp-mail.io', 'temp-mail.org',
  'tempail.com', 'tempinbox.com', 'tempmail.com', 'tempmail.dev', 'tempmail.net', 'tempmailo.com',
  'tempr.email', 'throwawaymail.com', 'tmail.ws', 'tmpmail.net', 'tmpmail.org', 'trashmail.com',
  'trashmail.de', 'trashmail.net', 'yopmail.com', 'yopmail.fr', 'yopmail.net', 'zetmail.com',
  'emailfake.com', 'luxusmail.org', 'mailto.plus', 'fexpost.com', 'fexbox.org', 'rover.info',
  'chitthi.in', 'any.pink', 'mail7.io', 'tempmailbox.net', 'linshiyouxiang.net', 'minuteinbox.com',
])

/** True when the address's domain (or a parent of it) is a known throwaway inbox. */
export function isDisposableEmail(email: string | null | undefined): boolean {
  const domain = email?.split('@')[1]?.trim().toLowerCase()
  if (!domain) return false
  const parts = domain.split('.')
  for (let i = 0; i < parts.length - 1; i++) {
    if (DISPOSABLE_DOMAINS.has(parts.slice(i).join('.'))) return true
  }
  return false
}

/**
 * The client IP as Google's load balancer saw it.
 *
 * The LB appends "<client>, <lb>" to whatever `x-forwarded-for` the client
 * sent, so the first entry is the caller's to forge and the second-to-last is
 * the one we can trust. With a single entry there is no LB hop to strip.
 */
export function signupIp(headers: Headers): string | null {
  const parts = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length >= 2) return parts[parts.length - 2]
  return parts[0] ?? null
}

function ipKey(ip: string): string {
  return createHash('sha256').update(`signup-ip:${ip}`).digest('hex').slice(0, 40)
}

/**
 * Whether `userId` may get its first workspace. Records the verdict, and on a
 * hold emits `signup_held` and emails the admin. `ip` is null on the agent's
 * path, which then checks the email alone.
 */
export async function checkNewSignup(userId: string, ip: string | null, now = Date.now()): Promise<GateResult> {
  const db = getAdminDb()
  const checkRef = db.collection('signup_checks').doc(userId)
  const prior = await checkRef.get()
  if (prior.exists) {
    const d = prior.data() ?? {}
    return d.status === 'held' ? { held: true, reason: d.reason as HoldReason } : { held: false }
  }

  const authUser = await getAdminAuth().getUser(userId)
  const created = Date.parse(authUser.metadata.creationTime)
  if (!Number.isNaN(created) && now - created > NEW_ACCOUNT_MS) {
    await checkRef.set({ status: 'passed', reason: 'established', at: Timestamp.fromMillis(now) })
    return { held: false }
  }

  let reason: HoldReason | null = isDisposableEmail(authUser.email) ? 'disposable_email' : null
  const ipHash = ip ? ipKey(ip) : null

  if (!reason && ipHash) {
    const day = new Date(now).toISOString().slice(0, 10)
    const ipRef = db.collection('signup_ips').doc(ipHash)
    reason = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ipRef)
      const data = snap.data()
      const uids: string[] = data?.day === day && Array.isArray(data.uids) ? data.uids : []
      if (uids.includes(userId)) return null
      if (uids.length >= IP_DAILY_LIMIT) return 'ip_velocity' as const
      tx.set(ipRef, { day, uids: [...uids, userId], updatedAt: Timestamp.fromMillis(now) })
      return null
    })
  }

  if (!reason) {
    await checkRef.set({ status: 'passed', at: Timestamp.fromMillis(now), ...(ipHash ? { ipHash } : {}) })
    return { held: false }
  }

  await checkRef.set({ status: 'held', reason, at: Timestamp.fromMillis(now), ...(ipHash ? { ipHash } : {}) })
  // A product event, not an `$exception`: the gate did its job.
  await captureServer(userId, EVENTS.SIGNUP_HELD, { reason, path: ip ? 'web' : 'mcp' })
  await EmailService.sendSignupHeldNotification({
    userId,
    email: authUser.email ?? null,
    displayName: authUser.displayName ?? null,
    reason,
  })
  log.info('signup held', { event: 'signup_held', reason })
  return { held: true, reason }
}

/** Thrown by `createWorkspaceForUser` for a held account; routes answer 403 `SIGNUP_HELD`. Branded, not `instanceof`: see the bundle hazard note. */
export class SignupHeldError extends Error {
  readonly code = 'SIGNUP_HELD' as const
  constructor(readonly reason: HoldReason) {
    super('Signup held for review')
  }
}

export function isSignupHeldError(e: unknown): e is SignupHeldError {
  return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'SIGNUP_HELD'
}
