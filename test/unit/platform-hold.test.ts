import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ACTION_BLOCK_HOLD_MS,
  platformHold,
  platformHoldKindFor,
  platformHoldPayload,
} from '@/lib/socials/platform-hold'
import { selectAttention } from '@/lib/socials/account-attention'
import type { SocialAccount } from '@/types/database'

/**
 * A platform holding a working connection, said on the account (prd
 * 2026-10-26..11-01: one workspace lost scheduled posts to an Instagram checkpoint, one
 * failure at a time, and nothing named the account).
 */

const NOW = Date.parse('2026-11-02T12:00:00Z')
const HOUR = 3_600_000
const CHECKPOINT =
  'Instagram API error (400): {"error":{"message":"Error validating access token: You cannot access the app till you log in to www.instagram.com and follow the instructions given."}}'
const BLOCKED =
  'Instagram publish error (403): {"error":{"message":"Application request limit reached","code":4,"error_subcode":2207051}}'

const X_RESTRICTED =
  'X API auth error (403): token may be expired or missing scopes. {"detail":"You are not permitted to perform this action.","status":403,"title":"Forbidden"}'

const PUBLISH = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe('platformHold', () => {
  it('reads an action block for a day, then lets the account try again', () => {
    const at = new Date(NOW - 2 * HOUR)
    const hold = platformHold({ instagramActionBlockedAt: at }, NOW)
    expect(hold).toMatchObject({ kind: 'instagram_action_blocked', since: at })
    expect(hold!.until!.getTime()).toBe(at.getTime() + ACTION_BLOCK_HOLD_MS)
    expect(platformHold({ instagramActionBlockedAt: new Date(NOW - 25 * HOUR) }, NOW)).toBeNull()
  })

  it('reads a checkpoint from a Timestamp, a Date or an ISO string, and drops a stale one', () => {
    const ts = { toDate: () => new Date(NOW - HOUR) }
    expect(platformHold({ instagramCheckpointAt: ts }, NOW)?.kind).toBe('instagram_checkpoint')
    expect(platformHold({ instagramCheckpointAt: new Date(NOW - HOUR).toISOString() }, NOW)?.kind).toBe('instagram_checkpoint')
    expect(platformHold({ instagramCheckpointAt: new Date(NOW - 15 * 24 * HOUR) }, NOW)).toBeNull()
    expect(platformHold({}, NOW)).toBeNull()
  })

  it('names which hold a publish error is', () => {
    expect(platformHoldKindFor('x', X_RESTRICTED)).toBe('x_account_restricted')
    expect(platformHoldKindFor('instagram', X_RESTRICTED)).toBeNull()
    expect(platformHoldKindFor('instagram', CHECKPOINT)).toBe('instagram_checkpoint')
    expect(platformHoldKindFor('instagram', BLOCKED)).toBe('instagram_action_blocked')
    expect(platformHoldKindFor('facebook', CHECKPOINT)).toBeNull()
    expect(platformHoldKindFor('instagram', 'Instagram API error (400): bad caption')).toBeNull()
  })

  it('reads an X restriction like a checkpoint: shown, never time-boxed', () => {
    const hold = platformHold({ xRestrictedAt: new Date(NOW - HOUR) }, NOW)
    expect(hold?.kind).toBe('x_account_restricted')
    expect(hold?.until).toBeUndefined()
    expect(String(platformHoldPayload(hold!).advice)).toMatch(/reconnecting will not help/)
    expect(platformHold({ xRestrictedAt: new Date(NOW - 15 * 24 * HOUR) }, NOW)).toBeNull()
  })

  it('answers MCP with advice that never says to reconnect', () => {
    const body = platformHoldPayload(platformHold({ instagramCheckpointAt: new Date(NOW - HOUR) }, NOW)!)
    expect(body).toMatchObject({ kind: 'instagram_checkpoint' })
    expect(String(body.advice)).toMatch(/reconnecting will not help/)
  })
})

describe('the publish route', () => {
  it('holds an action-blocked account without calling Instagram, before the cap check', () => {
    const hold = PUBLISH.indexOf("hold?.kind === 'instagram_action_blocked'")
    expect(hold).toBeGreaterThan(-1)
    expect(hold).toBeLessThan(PUBLISH.indexOf('const recent = await countRecentPublishes(accountId)'))
    expect(PUBLISH).toContain("capturePublishFailure(post, platform, postId, 'platform_hold'")
  })

  it('marks the account when a publish meets a hold, and clears it on the next success', () => {
    expect(PUBLISH).toMatch(/\[PLATFORM_HOLD_FIELDS\[holdKind\]\]: Timestamp\.now\(\)/)
    expect(PUBLISH).toMatch(/instagramActionBlockedAt: FieldValue\.delete\(\)/)
    expect(PUBLISH).toMatch(/xRestrictedAt: FieldValue\.delete\(\)/)
  })

  it('logs the X spend cap for its alert', () => {
    expect(PUBLISH).toMatch(/if \(isXCapped\) \{\s*log\.error\('X spend cap or credits exhausted', \{\s*event: 'x_spend_cap_reached'/)
  })
})

describe('the Connections banner', () => {
  const account = (over: Partial<SocialAccount>): SocialAccount =>
    ({ id: 'a', workspaceId: 'w', ownerId: 'u', platform: 'instagram', accountName: 'Shop', accessToken: 't', isActive: true, ...over }) as SocialAccount

  it('names a held account, after a dead token and before an expiring one', () => {
    const held = account({ id: 'held', tokenHealthStatus: 'healthy', instagramCheckpointAt: new Date(NOW - HOUR) })
    const expiring = account({ id: 'exp', platform: 'linkedin', tokenHealthStatus: 'expiring_soon', expiresAt: new Date(NOW + 3 * 24 * HOUR) })
    const dead = account({ id: 'dead', platform: 'x', tokenHealthStatus: 'needs_reconnection' })
    expect(selectAttention([expiring, held], NOW)).toMatchObject({ kind: 'instagramCheckpoint', others: 1 })
    expect(selectAttention([held, dead], NOW)).toMatchObject({ kind: 'needsReconnection', others: 1 })
    const blocked = account({ id: 'b', instagramActionBlockedAt: new Date(NOW - HOUR) })
    expect(selectAttention([blocked], NOW)?.kind).toBe('instagramBlocked')
    const restricted = account({ id: 'r', platform: 'x', xRestrictedAt: new Date(NOW - HOUR) })
    expect(selectAttention([restricted], NOW)?.kind).toBe('xRestricted')
  })
})
