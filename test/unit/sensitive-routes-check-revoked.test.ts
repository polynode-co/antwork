/**
 * The routes that refuse a session ended by "Sign out everywhere"
 * (`verifyAuthOrRespond(request, { checkRevoked: true })`).
 *
 * An ID token verifies on its signature for up to an hour after the session
 * was revoked, and asking Firebase Auth whether it was is a network call per
 * request. So the check is on the routes where that hour matters and nowhere
 * else: billing, account and security settings, connecting and disconnecting
 * social accounts, API keys and workspace members. This is the list; a route
 * that loses the check, or a new handler in one of these files without it,
 * fails here.
 */
import fs from 'fs'
import path from 'path'

const API = path.join(process.cwd(), 'src/app/api')

/** Route file → auth calls in it that may go without the check (a plain read beside the sensitive write). */
const SENSITIVE: Record<string, number> = {
  // Billing
  'billing/invoices/route.ts': 0,
  'billing/invoices/[chargeId]/pdf/route.ts': 0,
  'billing/trial/route.ts': 0,
  'billing/review-bonus/route.ts': 0,
  'billing/x-link-credits/route.ts': 1, // GET: the cycle's usage and pack prices
  'billing/pro/checkout/route.ts': 0,
  'billing/pro/preview/route.ts': 0,
  'billing/pro/refresh/route.ts': 0,
  'billing/pro/cancel/route.ts': 0,
  'stripe/create-checkout-session/route.ts': 0,
  'stripe/create-customer-portal/route.ts': 0,
  'appsumo/redeem/route.ts': 0,
  'user/activate-free-plan/route.ts': 0,
  // Account and security settings
  'user/sign-out-everywhere/route.ts': 0,
  'user/delete-account/route.ts': 0,
  'user/mcp-clients/route.ts': 0,
  'user/mcp-clients/[clientId]/route.ts': 0,
  // API keys
  'user/api-keys/route.ts': 0,
  'user/api-keys/[keyId]/route.ts': 0,
  // Connecting and disconnecting social accounts
  'socials/[accountId]/disconnect/route.ts': 0,
  'socials/[accountId]/reauthenticate/route.ts': 0,
  'socials/[accountId]/resume-checkout/route.ts': 0,
  'socials/active-accounts/route.ts': 1, // GET: the list the picker shows
  // Workspace members
  'workspace/[workspaceId]/members/[memberId]/route.ts': 0,
  'workspace/[workspaceId]/invites/route.ts': 0,
  'workspace/[workspaceId]/invites/[inviteId]/route.ts': 0,
  'invites/accept/route.ts': 0,
  'workspace/[workspaceId]/route.ts': 1, // PATCH: name, website, logo; DELETE is checked
}

const AUTH_CALL = /\b(?:verifyAuth|verifyAuthOrRespond|verifyAuthAndSubscription)\(\s*request\b[^)]*\)/g

describe('sensitive routes check for a revoked session', () => {
  it.each(Object.entries(SENSITIVE))('%s', (file, unchecked) => {
    const source = fs.readFileSync(path.join(API, file), 'utf8')
    const calls = source.match(AUTH_CALL) ?? []
    expect(calls.length).toBeGreaterThan(unchecked)
    expect(calls.filter((call) => !call.includes('checkRevoked: true'))).toHaveLength(unchecked)
  })

  it('checks where a social connection starts and where its account picker is answered', () => {
    // Every `/api/socials/<platform>/connect` takes a ticket minted here.
    expect(fs.readFileSync(path.join(API, 'socials/connect-ticket/route.ts'), 'utf8')).toMatch(/verifyIdToken\(idToken, true\)/)
    // `/api/socials/<platform>/{accounts,select}` authenticate through this.
    expect(fs.readFileSync(path.join(process.cwd(), 'src/lib/client-links/picker-auth.ts'), 'utf8')).toMatch(
      /verifyAuthOrRespond\(request, \{ checkRevoked: true \}\)/,
    )
  })

  it('checks before a consent creates a new AI connection', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'agent-service/app/firestore/client.py'), 'utf8')
    expect(source).toMatch(/verify_id_token\(id_token, app=_app, check_revoked=True\)/)
  })
})
