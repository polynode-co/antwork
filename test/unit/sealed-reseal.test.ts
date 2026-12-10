/**
 * Stored secrets move off `MCP_CONNECT_SECRET` onto versioned data keys
 * (`crypto/sealed.ts`), and the re-seal (`crypto/reseal.ts`) moves existing
 * values without breaking any of them (#2866).
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))

import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { currentKeyId, dataKeys, openLabelled, sealLabelled, sealedKeyId } from '@/lib/crypto/sealed'
import { RESEAL_TARGETS, resealAll, resealTarget } from '@/lib/crypto/reseal'
import { openSlackSecret, sealSlackSecret } from '@/lib/slack/crypto'
import { openWebhookSecret, sealWebhookSecret, openSecret } from '@/lib/webhooks/secret'
import { openClientLinkToken, sealClientLinkToken } from '@/lib/client-links/client-links'

const MCP = 'test-mcp-connect-secret'
const k = (fill: number) => Buffer.alloc(32, fill).toString('base64')

/** A value sealed exactly as the code before data keys did. */
function legacySeal(label: string, plain: string, secret = MCP): string {
  const key = createHash('sha256').update(`${label}:${secret}`).digest()
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')
}

const saved = { ...process.env }
beforeEach(() => {
  process.env.MCP_CONNECT_SECRET = MCP
  delete process.env.DATA_ENCRYPTION_KEYS
})
afterAll(() => {
  process.env = saved
})

describe('without a data key (today)', () => {
  it('opens what was sealed before and seals the same way', () => {
    expect(openSlackSecret(legacySeal('slack-secret', 'xoxb-1'))).toBe('xoxb-1')
    expect(openWebhookSecret(legacySeal('webhook-secret', 'whsec_1'))).toBe('whsec_1')
    expect(openClientLinkToken(legacySeal('client-link-token', 'tok'))).toBe('tok')
    expect(openSecret('routine-trigger', legacySeal('routine-trigger', 'sk-ant-oat01-x'))).toBe('sk-ant-oat01-x')
    const sealed = sealSlackSecret('xoxb-2')!
    expect(sealedKeyId(sealed)).toBe('legacy')
    expect(currentKeyId()).toBe('legacy')
  })

  it('fails closed with no key at all', () => {
    delete process.env.MCP_CONNECT_SECRET
    expect(sealWebhookSecret('x')).toBeNull()
    expect(currentKeyId()).toBeNull()
  })
})

describe('with data keys', () => {
  it('seals under the current key, named next to the value', () => {
    process.env.DATA_ENCRYPTION_KEYS = `k2:${k(2)},k1:${k(1)}`
    const sealed = sealClientLinkToken('tok')!
    expect(sealed.startsWith('dek:k2:')).toBe(true)
    expect(openClientLinkToken(sealed)).toBe('tok')
    expect(sealed).not.toContain('tok')
  })

  it('keeps opening an older listed key and legacy values, and nothing once a key is dropped', () => {
    process.env.DATA_ENCRYPTION_KEYS = `k1:${k(1)}`
    const underK1 = sealLabelled('slack-secret', 'xoxb-1')!
    process.env.DATA_ENCRYPTION_KEYS = `k2:${k(2)},k1:${k(1)}`
    expect(openLabelled('slack-secret', underK1)).toBe('xoxb-1')
    expect(openLabelled('slack-secret', legacySeal('slack-secret', 'old'))).toBe('old')
    process.env.DATA_ENCRYPTION_KEYS = `k2:${k(2)}`
    expect(openLabelled('slack-secret', underK1)).toBeNull()
  })

  it('separates labels, and opens legacy values without MCP_CONNECT_SECRET only through the re-seal', () => {
    process.env.DATA_ENCRYPTION_KEYS = `k1:${k(1)}`
    expect(openLabelled('webhook-secret', sealLabelled('slack-secret', 'x'))).toBeNull()
    const legacy = legacySeal('slack-secret', 'x')
    process.env.MCP_CONNECT_SECRET = 'rotated'
    expect(openLabelled('slack-secret', legacy)).toBeNull()
  })

  it('skips malformed key entries', () => {
    expect(dataKeys(`bad,K1:${k(1)},k1:short,k2:${k(2)},k2:${k(3)}`).map((d) => d.id)).toEqual(['k2'])
  })
})

// --- a Firestore just big enough for the re-seal -------------------------------

type Doc = { id: string; data: Record<string, unknown>; version: number }

function fakeDb(collections: Record<string, Doc[]>, opts: { failUpdate?: string } = {}) {
  const writes: Array<{ collection: string; id: string; data: Record<string, unknown> }> = []
  const db = {
    collection(name: string) {
      const all = () => [...(collections[name] ?? [])].sort((a, b) => a.id.localeCompare(b.id))
      const query = (limit: number, after: string | null) => ({
        orderBy: () => query(limit, after),
        limit: (n: number) => query(n, after),
        startAfter: (id: string) => query(limit, id),
        get: async () => {
          const docs = all()
            .filter((d) => after === null || d.id > after)
            .slice(0, limit)
            .map((d) => ({
              id: d.id,
              data: () => d.data,
              updateTime: d.version,
              ref: {
                update: async (data: Record<string, unknown>) => {
                  if (opts.failUpdate === d.id) throw new Error('FAILED_PRECONDITION')
                  for (const [path, value] of Object.entries(data)) {
                    const parts = path.split('.')
                    let obj = d.data as Record<string, unknown>
                    for (const p of parts.slice(0, -1)) obj = obj[p] as Record<string, unknown>
                    obj[parts[parts.length - 1]] = value
                  }
                  d.version++
                  writes.push({ collection: name, id: d.id, data })
                },
              },
            }))
          return { empty: docs.length === 0, docs, size: docs.length }
        },
      })
      return query(1000, null)
    },
  }
  return { db: db as never, writes }
}

describe('the re-seal', () => {
  const seed = () => {
    process.env.DATA_ENCRYPTION_KEYS = `k1:${k(1)}`
    const current = sealLabelled('webhook-secret', 'whsec_current')!
    delete process.env.DATA_ENCRYPTION_KEYS
    return {
      slack_connections: [
        { id: 'a', data: { secretSealed: legacySeal('slack-secret', 'xoxb-a') }, version: 1 },
        { id: 'b', data: { secretSealed: 'garbage-not-ours-at-all-xxxxxxxxxxxx' }, version: 1 },
        { id: 'c', data: { kind: 'webhook' }, version: 1 },
      ],
      webhook_endpoints: [
        { id: 'w1', data: { secretSealed: current }, version: 1 },
        { id: 'w2', data: { secretSealed: legacySeal('webhook-secret', 'whsec_2') }, version: 1 },
      ],
      client_links: [{ id: 'l1', data: { tokenCipher: legacySeal('client-link-token', 'tok') }, version: 1 }],
      routines: [{ id: 'r1', data: { trigger: { kind: 'claude_routine', tokenSealed: legacySeal('routine-trigger', 'sk-ant-oat01-r') } }, version: 1 }],
      mcp_event_subscriptions: [{ id: 's1', data: { secretSealed: legacySeal('mcp-event-secret', 'evt') }, version: 1 }],
      self_hosted_connections: [{ id: 'h1', data: { sealedKey: legacySeal('self-hosted-api-key', 'ak_relay') }, version: 1 }],
    } as Record<string, Doc[]>
  }

  it('covers every sealed field', () => {
    expect(RESEAL_TARGETS.map((t) => `${t.collection}.${t.field}`)).toEqual([
      'slack_connections.secretSealed',
      'webhook_endpoints.secretSealed',
      'client_links.tokenCipher',
      'routines.trigger.tokenSealed',
      'mcp_event_subscriptions.secretSealed',
      'self_hosted_connections.sealedKey',
    ])
  })

  it('counts in a dry run and writes nothing', async () => {
    const data = seed()
    process.env.DATA_ENCRYPTION_KEYS = `k1:${k(1)}`
    const { db, writes } = fakeDb(data)
    const [slack, hooks] = await resealAll(db, { dryRun: true, batchSize: 1 })
    expect(slack).toMatchObject({ scanned: 2, current: 0, resealed: 1, unreadable: 1, unreadableIds: ['b'] })
    expect(hooks).toMatchObject({ scanned: 2, current: 1, resealed: 1 })
    expect(writes).toEqual([])
  })

  it('moves every value onto the current key, still opening, and a second run does nothing', async () => {
    const data = seed()
    process.env.DATA_ENCRYPTION_KEYS = `k1:${k(1)}`
    const { db, writes } = fakeDb(data)
    await resealAll(db, { dryRun: false, batchSize: 2 })
    expect(writes.map((w) => `${w.collection}/${w.id}`).sort()).toEqual(
      ['client_links/l1', 'mcp_event_subscriptions/s1', 'routines/r1', 'self_hosted_connections/h1', 'slack_connections/a', 'webhook_endpoints/w2'].sort()
    )
    // MCP_CONNECT_SECRET can now rotate: nothing depends on it.
    process.env.MCP_CONNECT_SECRET = 'rotated'
    expect(openSlackSecret(data.slack_connections[0].data.secretSealed)).toBe('xoxb-a')
    expect(openSecret('routine-trigger', (data.routines[0].data.trigger as { tokenSealed: string }).tokenSealed)).toBe('sk-ant-oat01-r')
    expect(openClientLinkToken(data.client_links[0].data.tokenCipher)).toBe('tok')
    // Untouched fields stay as they were.
    expect((data.routines[0].data.trigger as { kind: string }).kind).toBe('claude_routine')

    const again = fakeDb(data)
    const second = await resealAll(again.db, { dryRun: false })
    expect(again.writes).toEqual([])
    expect(second.reduce((n, r) => n + r.resealed, 0)).toBe(0)
  })

  it('counts a document that changed mid-run instead of overwriting it', async () => {
    const data = seed()
    process.env.DATA_ENCRYPTION_KEYS = `k1:${k(1)}`
    const { db } = fakeDb(data, { failUpdate: 'l1' })
    const links = await resealTarget(db, RESEAL_TARGETS[2], { dryRun: false })
    expect(links).toMatchObject({ resealed: 0, raced: 1 })
  })

  it('refuses to run with no key', async () => {
    delete process.env.MCP_CONNECT_SECRET
    await expect(resealTarget(fakeDb({}).db, RESEAL_TARGETS[0], { dryRun: true })).rejects.toThrow(/No encryption key/)
  })
})

describe('one place encrypts', () => {
  it('every at-rest cipher goes through crypto/sealed.ts, so RESEAL_TARGETS can list them all', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
    const files = execFileSync('git', ['grep', '--untracked', '-l', 'createCipheriv', '--', 'src'], { encoding: 'utf8' }).trim().split('\n')
    expect(files).toEqual(['src/lib/crypto/sealed.ts'])
  })
})
