import { readFileSync } from 'fs'
import { join } from 'path'
import { selectAttention, daysUntil, isUnhealthy, tokenCanPublish } from '@/lib/socials/account-attention'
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

/**
 * Needing attention and being unable to publish are different questions.
 *
 * They were answered by one comparison — `tokenHealthStatus === 'healthy'` — in
 * three separate gates: the publish route, the MCP health pre-flight, and the
 * voice-context filter. So `expiring_soon`, which means the token WORKS and
 * will need attention later, refused posts.
 *
 * It cost a real one. On 2026-08-31 a scheduled LinkedIn post was rejected with
 * `account_unhealthy` while its token had 24.7 days left. Every account in that state was
 * publishable and blocked.
 */
describe('tokenCanPublish', () => {
  it('lets an expiring token publish, because it still works', () => {
    // THE BUG. `expiring_soon` is a warning about the future, not a statement
    // about now — and it is still `isUnhealthy`, so the banner keeps nagging.
    expect(tokenCanPublish('expiring_soon')).toBe(true);
    expect(isUnhealthy({ tokenHealthStatus: 'expiring_soon' } as SocialAccount)).toBe(true);
  });

  it('refuses the two states that are actually broken', () => {
    expect(tokenCanPublish('expired')).toBe(false);
    expect(tokenCanPublish('needs_reconnection')).toBe(false);
  });

  it('treats an absent status as healthy', () => {
    // Every gate already assumed this. An account connected before the field
    // existed must not become unpublishable because of it.
    expect(tokenCanPublish(undefined)).toBe(true);
    expect(tokenCanPublish(null)).toBe(true);
    expect(tokenCanPublish('healthy')).toBe(true);
  });

  it('is not the complement of isUnhealthy', () => {
    // If these two ever agree on every input, the distinction has been lost
    // and the bug is back. `expiring_soon` is the one input that separates them.
    const disagree = ['healthy', 'expiring_soon', 'expired', 'needs_reconnection'].filter(
      (s) => tokenCanPublish(s) !== !isUnhealthy({ tokenHealthStatus: s } as SocialAccount),
    );
    expect(disagree).toEqual(['expiring_soon']);
  });
});

/**
 * The three gates stay in step.
 *
 * Source-text, because the defect was three independent copies of one
 * comparison drifting from the concept they meant. Two of them are Python, so
 * no type can hold them together.
 */
describe('every publish gate asks the same question', () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

  it('the publish route asks the predicate, not for "healthy"', () => {
    const route = read('src/app/api/posts/publish/[platform]/route.ts')
    expect(route).toContain('tokenCanPublish(')
    // The shape that caused it. A bare equality against 'healthy' anywhere in
    // the usability check is the bug returning.
    // Comments stripped: the line above the call explains the bug by quoting
    // the comparison, and a guard that fires on its own rationale gets fixed by
    // deleting the explanation.
    const gate = route
      .slice(route.indexOf('const accountUsable'), route.indexOf('if (!accountUsable)'))
      .replace(/\/\/.*$/gm, '')
    expect(gate).not.toMatch(/===\s*'healthy'/)
  })

  it('both MCP gates ask it too', () => {
    const server = read('agent-service/app/mcp/server.py')
    expect(server).toContain('def _token_can_publish')
    // Pre-flight health, and the voice-context filter that silently dropped an
    // expiring account out of the posts a draft is supposed to sound like.
    expect((server.match(/_token_can_publish\(/g) ?? []).length).toBeGreaterThanOrEqual(3)
    expect(server).not.toContain('tokenHealthStatus") in ("healthy", None)')
  })

  it('Python and TypeScript block the same states', () => {
    const ts = read('src/lib/socials/account-attention.ts')
    const py = read('agent-service/app/mcp/server.py')
    for (const state of ['expired', 'needs_reconnection']) {
      expect([state, ts.includes(`'${state}'`)]).toEqual([state, true])
      expect([state, py.includes(`"${state}"`)]).toEqual([state, true])
    }
    // And neither may list expiring_soon as blocking.
    expect(ts.slice(ts.indexOf('CANNOT_PUBLISH = new Set'), ts.indexOf('CANNOT_PUBLISH = new Set') + 90))
      .not.toContain('expiring_soon')
    expect(py.slice(py.indexOf('_CANNOT_PUBLISH = {'), py.indexOf('_CANNOT_PUBLISH = {') + 60))
      .not.toContain('expiring_soon')
  })
})
