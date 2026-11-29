import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { isInstagramAccountRestricted } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLATFORM_HOLD_FIELDS, platformHold, platformHoldKindFor, platformHoldPayload } from '@/lib/socials/platform-hold'
import { blockedKind, selectAttention } from '@/lib/socials/account-attention'
import type { SocialAccount } from '@/types/database'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * Instagram restricting the account answers 400, code 25, subcode 2207050,
 * "User access is restricted" (#3521). It fell into the generic 400 branch,
 * which blamed the post's content or media, and was classed `fix`.
 */
const RESTRICTED =
  'Instagram publish error (400): {"error":{"message":"User access is restricted","type":"OAuthException","is_transient":false,"code":25,"error_subcode":2207050,"error_user_title":"Restricted","error_user_msg":"The user is restricted."}}'

describe("Instagram's account restriction", () => {
  it('is recognised, so no $exception is filed', () => {
    const parsed = parsePlatformError(new Error(RESTRICTED), 'instagram')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.statusCode).toBe(400)
  })

  it('says Instagram restricted the account, the post and connection are fine, and what to do', () => {
    const { actionableAdvice } = parsePlatformError(new Error(RESTRICTED), 'instagram')
    expect(actionableAdvice).toContain('Instagram has restricted this account')
    expect(actionableAdvice).toContain('Nothing is wrong with the post')
    expect(actionableAdvice).toContain('reconnecting will not help')
    expect(actionableAdvice).toContain('Open the Instagram app')
    expect(actionableAdvice).toContain('publish again')
    expect(actionableAdvice).not.toMatch(/media files|content/i)
  })

  it('is not a content fix or a reconnect', () => {
    const parsed = parsePlatformError(new Error(RESTRICTED), 'instagram')
    expect(failureKind('instagram', parsed)).toBe('retry')
  })

  it('matches on the subcode alone and on the message alone', () => {
    expect(isInstagramAccountRestricted('Instagram publish error (400): {"error":{"code":25,"error_subcode":2207050}}')).toBe(true)
    expect(isInstagramAccountRestricted('Instagram publish error (400): {"error":{"message":"User access is restricted"}}')).toBe(true)
  })

  it("leaves the action block (2207051) and an ordinary 400 alone", () => {
    expect(isInstagramAccountRestricted('{"error":{"code":4,"error_subcode":2207051}}')).toBe(false)
    const parsed = parsePlatformError(new Error('Instagram publish error (400): {"error":{"code":100,"message":"Invalid parameter"}}'), 'instagram')
    expect(failureKind('instagram', parsed)).toBe('fix')
  })
})

/**
 * The account says it, not only each refused post (#3609): prd 2026-11-27..29
 * one workspace failed scheduled posts on 2207050, one at a time, while
 * Connections, `list_social_accounts` and `get_post_context` showed nothing.
 */
describe('the account carries the restriction', () => {
  const NOW = Date.parse('2026-11-29T12:00:00Z')
  const HOUR = 3_600_000
  const PUBLISH = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
  const CONTEXT = readFileSync(join(process.cwd(), 'src/lib/posts/post-context.ts'), 'utf8')
  const BLOCKED = 'Instagram publish error (403): {"error":{"message":"Application request limit reached","code":4,"error_subcode":2207051}}'
  const CHECKPOINT =
    'Instagram API error (400): {"error":{"message":"Error validating access token: You cannot access the app till you log in to www.instagram.com and follow the instructions given."}}'

  it('a publish meeting 2207050 marks the account; 2207051 and a checkpoint keep their own marks', () => {
    expect(platformHoldKindFor('instagram', RESTRICTED)).toBe('instagram_account_restricted')
    expect(PLATFORM_HOLD_FIELDS.instagram_account_restricted).toBe('instagramRestrictedAt')
    expect(platformHoldKindFor('instagram', BLOCKED)).toBe('instagram_action_blocked')
    expect(platformHoldKindFor('instagram', CHECKPOINT)).toBe('instagram_checkpoint')
    expect(platformHoldKindFor('facebook', RESTRICTED)).toBeNull()
    expect(PUBLISH).toMatch(/\[PLATFORM_HOLD_FIELDS\[holdKind\]\]: Timestamp\.now\(\)/)
  })

  it('stays publishable: nothing holds its posts, and the next success clears the mark', () => {
    expect(PUBLISH).toContain("hold?.kind === 'instagram_action_blocked'")
    expect(PUBLISH).not.toMatch(/hold\?\.kind === 'instagram_account_restricted'/)
    expect(PUBLISH).toMatch(/account\.instagramRestrictedAt \|\|/)
    expect(PUBLISH).toMatch(/instagramRestrictedAt: FieldValue\.delete\(\)/)
  })

  it('reads as a restriction for two weeks, never time-boxed, with the advice the post gives', () => {
    const hold = platformHold({ platform: 'instagram', instagramRestrictedAt: new Date(NOW - HOUR) }, NOW)
    expect(hold).toMatchObject({ kind: 'instagram_account_restricted' })
    expect(hold!.until).toBeUndefined()
    const body = platformHoldPayload(hold!)
    expect(body.kind).toBe('instagram_account_restricted')
    expect(String(body.advice)).toContain('Instagram has restricted this account')
    expect(String(body.advice)).toContain('reconnecting will not help')
    expect(String(body.advice)).toContain('Open the Instagram app')
    expect(platformHold({ instagramRestrictedAt: new Date(NOW - 15 * 24 * HOUR) }, NOW)).toBeNull()
    // An action block still outranks it: that one holds posts.
    expect(platformHold({ instagramRestrictedAt: new Date(NOW - HOUR), instagramActionBlockedAt: new Date(NOW - HOUR) }, NOW)?.kind)
      .toBe('instagram_action_blocked')
  })

  it('answers on list_social_accounts and get_post_context', () => {
    const reads = readFileSync(join(process.cwd(), 'src/lib/workspaces/agent-workspace-reads.ts'), 'utf8')
    expect(reads).toMatch(/platformHold: platformHoldPayload\(hold\)/)
    expect(CONTEXT.match(/\.\.\.holdOf\(account\)/g)).toHaveLength(2)
  })

  it('shows on Connections as held, with no Reconnect, in both locales', () => {
    const account = {
      id: 'a1', platform: 'instagram', tokenHealthStatus: 'healthy', instagramRestrictedAt: new Date(NOW - HOUR),
    } as unknown as SocialAccount
    expect(selectAttention([account], NOW)).toMatchObject({ kind: 'instagramRestricted' })
    expect(blockedKind(account, NOW)).toBe('instagramRestricted')
    for (const m of [en, es]) {
      const t = m.socials.table as unknown as { fix: Record<string, string>; state: Record<string, string> }
      expect(t.fix.instagramRestricted).toBeTruthy()
      expect(t.state.instagramRestricted).toBeTruthy()
    }
    expect(en.socials.table.fix.instagramRestricted).toMatch(/reconnecting won't help/i)
    expect(es.socials.table.fix.instagramRestricted).toMatch(/reconectar no lo soluciona/i)
  })
})
