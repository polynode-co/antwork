import { readFileSync } from 'fs'
import { join } from 'path'
import { selectAttention, daysUntil } from '@/lib/socials/account-attention'
import type { SocialAccount } from '@/types/database'

/**
 * Which broken connection the socials banner names.
 *
 * The banner shows one account. With three in trouble, naming the wrong one
 * sends the user to re-auth something that still works while the account that
 * is actually failing keeps failing — and the ranking is a comparator, which is
 * exactly the kind of thing that inverts in a refactor without anything else
 * noticing.
 */

const NOW = Date.parse('2026-09-01T12:00:00Z')
const inDays = (d: number) => new Date(NOW + d * 86_400_000)

const account = (over: Partial<SocialAccount>): SocialAccount =>
  ({
    id: 'a',
    workspaceId: 'w',
    ownerId: 'u',
    platform: 'linkedin',
    accountName: 'Account',
    accessToken: 't',
    isActive: true,
    connectedAt: new Date(NOW),
    ...over,
  }) as SocialAccount

describe('selectAttention', () => {
  it('says nothing when every connection is healthy', () => {
    const accounts = [
      account({ id: '1', tokenHealthStatus: 'healthy', expiresAt: inDays(300) }),
      account({ id: '2', tokenHealthStatus: 'healthy' }),
    ]
    expect(selectAttention(accounts, NOW)).toBeNull()
  })

  it('says nothing for an empty workspace', () => {
    expect(selectAttention([], NOW)).toBeNull()
  })

  it('ignores an unknown status rather than warning about it', () => {
    // `undefined` is what an account written before the health check ran looks
    // like. Treating it as broken would put the band on every fresh connection.
    const accounts = [account({ id: '1', tokenHealthStatus: undefined })]
    expect(selectAttention(accounts, NOW)).toBeNull()
  })

  it('ranks already-broken above merely expiring', () => {
    const accounts = [
      account({ id: 'soon', tokenHealthStatus: 'expiring_soon', expiresAt: inDays(1) }),
      account({ id: 'dead', tokenHealthStatus: 'expired', expiresAt: inDays(-4) }),
    ]
    const picked = selectAttention(accounts, NOW)
    expect(picked?.account.id).toBe('dead')
    expect(picked?.kind).toBe('expired')
    expect(picked?.others).toBe(1)
  })

  it('ranks the soonest expiry first among expiring accounts', () => {
    const accounts = [
      account({ id: 'late', tokenHealthStatus: 'expiring_soon', expiresAt: inDays(12) }),
      account({ id: 'early', tokenHealthStatus: 'expiring_soon', expiresAt: inDays(3) }),
      account({ id: 'mid', tokenHealthStatus: 'expiring_soon', expiresAt: inDays(7) }),
    ]
    const picked = selectAttention(accounts, NOW)
    expect(picked?.account.id).toBe('early')
    expect(picked?.days).toBe(3)
    expect(picked?.others).toBe(2)
  })

  it('treats expiring_soon with no date as urgent, not as least urgent', () => {
    // The status is the authority; `expiresAt` only refines the wording. A
    // missing date sorting last would bury the account we know least about.
    const accounts = [
      account({ id: 'dated', tokenHealthStatus: 'expiring_soon', expiresAt: inDays(5) }),
      account({ id: 'undated', tokenHealthStatus: 'expiring_soon' }),
    ]
    expect(selectAttention(accounts, NOW)?.account.id).toBe('undated')
  })

  it('counts only the unhealthy accounts as "others"', () => {
    const accounts = [
      account({ id: 'ok1', tokenHealthStatus: 'healthy' }),
      account({ id: 'bad', tokenHealthStatus: 'needs_reconnection' }),
      account({ id: 'ok2', tokenHealthStatus: 'healthy' }),
    ]
    const picked = selectAttention(accounts, NOW)
    expect(picked?.account.id).toBe('bad')
    expect(picked?.others).toBe(0)
  })

  it('withholds the in-place reconnect for threads', () => {
    // `api/socials/[accountId]/reauthenticate` returns 400 for threads, so the
    // button would be a guaranteed failure.
    const picked = selectAttention(
      [account({ id: 't', platform: 'threads', tokenHealthStatus: 'needs_reconnection' })],
      NOW
    )
    expect(picked?.canReauthInPlace).toBe(false)
  })

  it.each([
    'linkedin',
    'x',
    'facebook',
    'instagram',
    'youtube',
    'tiktok',
    'pinterest',
  ] as const)(
    'offers the in-place reconnect for %s',
    (platform) => {
      const picked = selectAttention(
        [account({ id: platform, platform, tokenHealthStatus: 'expired' })],
        NOW
      )
      expect(picked?.canReauthInPlace).toBe(true)
    }
  )

  it('does not report a day count for a non-expiring failure', () => {
    const picked = selectAttention(
      [account({ tokenHealthStatus: 'expired', expiresAt: inDays(-3) })],
      NOW
    )
    expect(picked?.days).toBeNull()
  })
})

describe('daysUntil', () => {
  it('rounds up, so a token with hours left reads as one day', () => {
    expect(daysUntil(new Date(NOW + 3 * 3_600_000), NOW)).toBe(1)
  })

  it('is null without a date', () => {
    expect(daysUntil(undefined, NOW)).toBeNull()
  })

  it('goes negative once past', () => {
    expect(daysUntil(new Date(NOW - 2 * 86_400_000), NOW)).toBe(-2)
  })
})

describe('the threads carve-out tracks the route', () => {
  it('is the only platform the reauth route refuses', () => {
    // If a second platform starts returning 400 here, the banner would offer it
    // a button that cannot work. This fails when that happens.
    const route = readFileSync(
      join(process.cwd(), 'src/app/api/socials/[accountId]/reauthenticate/route.ts'),
      'utf8'
    )
    const refused = [...route.matchAll(/case '(\w+)':\s*(?:\/\/[^\n]*\n\s*)*return NextResponse\.json\(/g)].map(
      (m) => m[1]
    )
    expect(refused).toEqual(['threads'])
  })
})
