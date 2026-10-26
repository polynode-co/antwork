/**
 * The upload ticket Next.js mints for `POST /api/v1/media` `{upload}` is the
 * document the agent's `PUT /uploads/{ticket}` reads (`tickets.py`).
 *
 * Written by one language and read by the other, so it is pinned from both
 * sides by `test/fixtures/upload-ticket-contract.json`: this file mints a
 * ticket with fixed randomness and time and holds the written document to the
 * fixture; `agent-service/tests/uploads/test_upload_ticket_from_next.py` loads
 * that same document into the agent's `get_upload_ticket` /
 * `consume_upload_ticket` and holds what they read to it.
 *
 * `UPLOAD_TICKET_CONTRACT_WRITE=1 npx jest upload-ticket` rewrites the fixture.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/upload-ticket-contract.json')

const writes: Array<{ collection: string; id: string; doc: Record<string, unknown> }> = []

jest.mock('crypto', () => ({ ...jest.requireActual('crypto'), randomBytes: (n: number) => Buffer.alloc(n, 0xab) }))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromDate: (d: Date) => ({ __timestamp: d.toISOString() }) },
  FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (collection: string) => ({
      doc: (id: string) => ({
        create: async (doc: Record<string, unknown>) => {
          writes.push({ collection, id, doc })
        },
      }),
    }),
  }),
}))

import { agentPublicUrl, mintUploadTicket, uploadCapForMime, UPLOAD_MIME_TYPES } from '@/lib/media/upload-ticket'

const NOW = new Date('2026-10-22T10:00:00.000Z')

describe('the upload ticket document', () => {
  it('is the document tickets.py reads, as the fixture pins it', async () => {
    writes.length = 0
    const postIds = Array.from({ length: 22 }, (_, i) => `p${i}`)
    const minted = await mintUploadTicket({ userId: 'u1', workspaceId: 'ws1', postIds, now: NOW })
    const actual = {
      collection: writes[0].collection,
      ticketId: writes[0].id,
      doc: writes[0].doc,
      now: NOW.toISOString(),
    }
    if (process.env.UPLOAD_TICKET_CONTRACT_WRITE === '1') writeFileSync(FIXTURE_PATH, `${JSON.stringify(actual, null, 2)}\n`)
    expect(actual).toEqual(JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')))

    // `secrets.token_urlsafe(32)`: 43 URL-safe characters, `_TICKET_ID` in tickets.py.
    expect(minted.ticketId).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(minted.postIds).toHaveLength(20)
    expect(minted.expiresAt.toISOString()).toBe('2026-10-22T10:10:00.000Z')
    expect(minted.uploadUrl).toBe(`${agentPublicUrl()}/uploads/${minted.ticketId}`)
  })

  it("takes the agent's public origin, as the agent builds its own upload address", () => {
    const before = process.env.NEXT_PUBLIC_AGENT_SERVICE_URL
    process.env.NEXT_PUBLIC_AGENT_SERVICE_URL = 'https://api.dev.antwork.io/'
    expect(agentPublicUrl()).toBe('https://api.dev.antwork.io')
    delete process.env.NEXT_PUBLIC_AGENT_SERVICE_URL
    expect(agentPublicUrl()).toBe('https://api.antwork.io')
    if (before !== undefined) process.env.NEXT_PUBLIC_AGENT_SERVICE_URL = before
  })

  it('caps a declared type as `upload_size_cap_for_mime` does', () => {
    const python = readFileSync(join(process.cwd(), 'agent-service/app/storage/firebase_storage.py'), 'utf8')
    for (const mime of UPLOAD_MIME_TYPES) expect([mime, python.includes(`"${mime}"`)]).toEqual([mime, true])
    expect(uploadCapForMime('image/png')).toBe(10485760)
    expect(uploadCapForMime('video/mp4')).toBe(1073741824)
    expect(uploadCapForMime('image/svg+xml')).toBeNull()
  })
})
