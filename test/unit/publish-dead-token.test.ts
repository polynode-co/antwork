import fs from 'node:fs'
import path from 'node:path'

/**
 * A publish that hits a dead token marks the connection dead, and says so.
 *
 * On 2026-10-07 Instagram invalidated a user's session minutes before their
 * first publish (Graph error 190). The publish route answered 410 "reconnect
 * required" for the post, but left the account reading `healthy`: no prompt in
 * the web app, an MCP that told the model the account was fine, and any other
 * post scheduled on it doomed until the 03:00 health check. The event called
 * it `platform_rejected`, the same as a refused caption.
 *
 * The route's catch is inline over a dozen dependencies, so these pin its
 * source, the way telemetry-truthfulness does.
 */

const PUBLISH = fs.readFileSync(
  path.join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'),
  'utf8'
)

// The real message from that publish, as the Instagram publisher threw it.
const INSTAGRAM_190 =
  'Instagram API error (400): {"error":{"message":"Error validating access token: The session has been invalidated because the user changed their password or Facebook has changed the session for security reasons.","type":"OAuthException","code":190,"error_subcode":0}}'

describe('publish on a dead token', () => {
  it('recognises Instagram\'s invalidated session as an invalid token', () => {
    // Mirrors the route's `isInvalidToken` test on the lowercased message.
    const m = INSTAGRAM_190.toLowerCase()
    expect(m.includes('invalid') && (m.includes('token') || m.includes('refresh'))).toBe(true)
  })

  it('flags the account for reconnection, on a clearly dead token only', () => {
    expect(PUBLISH).toMatch(
      /if \(isInvalidToken \|\| \(parsed\.statusCode === 401 && !isPinterestAppAccess\) \|\| isFacebookPermission\) \{[\s\S]{0,200}collection\('social_accounts'\)\.doc\(account\.id\)\.update\(\{\s*tokenHealthStatus: 'needs_reconnection'/
    )
  })

  // 2026-11-17: a Page left out of a later Meta consent failed with "(#200)
  // ... must be granted before impersonating a user's page" and stayed
  // `healthy`, so the next post on it failed the same way, with no prompt.
  it("flags it too when Facebook no longer grants the Page's permissions", () => {
    expect(PUBLISH).toMatch(/const isFacebookPermission = platform === 'facebook' &&\s*\(isFacebookMissingPagePermission\(/)
  })

  // 2026-11-24 (#3305): "Unsupported request - method type: post" on the
  // Page's photo upload, retried by hand three times with no guidance.
  it('flags it too when the stored token can no longer reach the Page', () => {
    expect(PUBLISH).toMatch(/const isFacebookPermission = [^;]*isFacebookPageUnreachable\(publishError\.message\)/)
  })

  it('never lets a failed flag write fail the publish response', () => {
    const flag = PUBLISH.slice(PUBLISH.indexOf("tokenHealthStatus: 'needs_reconnection'"))
    expect(flag.slice(0, 400)).toMatch(/catch \(flagError\)/)
  })

  it('reports a reconnect-required failure as token_invalid, not platform_rejected', () => {
    expect(PUBLISH).toMatch(
      /statusCode === 500 \? 'transient' : reconnectRequired \? 'token_invalid' : 'platform_rejected'/
    )
    expect(PUBLISH).toMatch(/\| 'token_invalid'/)
  })
})
