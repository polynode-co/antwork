import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { isInstagramCheckpoint } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'
import { platformHold, platformHoldAdvice, platformHoldKindFor, PLATFORM_HOLD_FIELDS } from '@/lib/socials/platform-hold'
import { selectAttention } from '@/lib/socials/account-attention'
import type { SocialAccount } from '@/types/database'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * Meta's checkpoint in its November wording, on Instagram and on Threads
 * (#3148, prd 2026-11-20: both posts failed as `platform_rejected`). The
 * bodies are the stored messages, cut where the issue quotes them.
 */
const INSTAGRAM_NEW =
  'Instagram API error (400): {"error":{"message":"Error validating access token: This Instagram account needs to complete a checkpoint before it can access this app.","type":"OAuthException","code":190}}'
const THREADS_NEW =
  'Threads API error (400): {"error":{"message":"Error validating access token: This Threads account needs to complete a checkpoint before it can access this app.","type":"OAuthException","code":190}}'
const OCTOBER =
  'Instagram API error (400): {"error":{"message":"Error validating access token: You cannot access the app till you log in to www.instagram.com and follow the instructions given.","type":"OAuthException","code":190,"error_subcode":459}}'

describe('isInstagramCheckpoint', () => {
  it('matches both wordings and nothing else', () => {
    expect(isInstagramCheckpoint(INSTAGRAM_NEW)).toBe(true)
    expect(isInstagramCheckpoint(THREADS_NEW)).toBe(true)
    expect(isInstagramCheckpoint(OCTOBER)).toBe(true)
    expect(isInstagramCheckpoint('Error validating access token: Session has expired on Thursday')).toBe(false)
  })
})

describe('parsePlatformError on the new wording', () => {
  it('Instagram: says to clear it in Instagram, not to reconnect or fix the content', () => {
    const parsed = parsePlatformError(new Error(INSTAGRAM_NEW), 'instagram')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('Instagram app')
    expect(parsed.actionableAdvice).not.toMatch(/reconnect (your|instagram)/i)
    expect(parsed.actionableAdvice).not.toContain("doesn't meet")
    expect(failureKind('instagram', parsed)).toBe('retry')
  })

  it('Threads: says to complete the checkpoint in Threads, not to reconnect', () => {
    const parsed = parsePlatformError(new Error(THREADS_NEW), 'threads')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('Threads app')
    expect(parsed.actionableAdvice).toContain('reconnecting will not help')
    expect(failureKind('threads', parsed)).toBe('retry')
  })

  it('still matches once the stored message is cut to 200 characters', () => {
    expect(parsePlatformError(new Error(THREADS_NEW.slice(0, 200)), 'threads').actionableAdvice).toContain('Threads app')
    expect(parsePlatformError(new Error(INSTAGRAM_NEW.slice(0, 200)), 'instagram').actionableAdvice).toContain('Instagram app')
  })

  it('keeps the October wording on Instagram', () => {
    expect(parsePlatformError(new Error(OCTOBER), 'instagram').actionableAdvice).toContain('instagram.com')
  })
})

describe('the account hold covers Threads', () => {
  const NOW = Date.parse('2026-11-20T12:00:00Z')

  it('a Threads publish meeting it marks the same field as Instagram', () => {
    expect(platformHoldKindFor('threads', THREADS_NEW)).toBe('threads_checkpoint')
    expect(platformHoldKindFor('instagram', INSTAGRAM_NEW)).toBe('instagram_checkpoint')
    expect(PLATFORM_HOLD_FIELDS.threads_checkpoint).toBe('instagramCheckpointAt')
  })

  it('reads the mark on a Threads account as a Threads checkpoint, with Threads advice', () => {
    const hold = platformHold({ platform: 'threads', instagramCheckpointAt: new Date(NOW - 60_000) }, NOW)
    expect(hold).toMatchObject({ kind: 'threads_checkpoint' })
    expect(platformHoldAdvice(hold!)).toContain('Threads app')
    expect(platformHold({ platform: 'instagram', instagramCheckpointAt: new Date(NOW - 60_000) }, NOW)).toMatchObject({ kind: 'instagram_checkpoint' })
  })

  it('shows on Connections as a Threads checkpoint, with copy in both locales', () => {
    const held = { id: 'a1', platform: 'threads', tokenHealthStatus: 'healthy', instagramCheckpointAt: new Date(NOW - 60_000) } as unknown as SocialAccount
    expect(selectAttention([held], NOW)).toMatchObject({ kind: 'threadsCheckpoint' })
    for (const m of [en, es]) {
      const a = m.socials.table as unknown as {
        openThreads: string
        fix: Record<string, string>
        state: Record<string, string>
      }
      expect(a.openThreads).toBeTruthy()
      expect(a.fix.threadsCheckpoint).toBeTruthy()
      expect(a.state.threadsCheckpoint).toBeTruthy()
    }
  })
})
