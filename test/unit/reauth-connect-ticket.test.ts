/**
 * #2829: a web reconnect must reach the connect route as a reconnect.
 *
 * Both reconnect buttons appended the Firebase ID token as `token`, which the
 * connect routes stopped reading in #1802. Every web reconnect came back 401,
 * went through sign-in to `?connect=<platform>` and restarted as a plain
 * connect, so the picker locked the expired account as "Already connected"
 * with 0 selected, and Connections flashed the "connect abandoned" toast on
 * the way through.
 */
import fs from 'fs'
import path from 'path'

jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/client-links/client-links', () => ({ resolveClientLinkToken: jest.fn(async () => null) }))

import { reauthConnectUrl } from '@/lib/socials/connect-ticket-client'
import { pickerConnectedIds } from '@/lib/socials/picker-connected-ids'

const REDIRECT =
  'https://antwork.io/api/socials/google_business/connect?workspaceId=ws1&userId=u1&reauthenticate=true&accountId=doc-gbp'

describe('reauthConnectUrl', () => {
  it('carries the ticket and keeps the reauth target', () => {
    const url = reauthConnectUrl(REDIRECT, 'tkt')
    expect(url.searchParams.get('ticket')).toBe('tkt')
    expect(url.searchParams.get('token')).toBeNull()
    expect(url.searchParams.get('reauthenticate')).toBe('true')
    expect(url.searchParams.get('accountId')).toBe('doc-gbp')
  })

  it('adds loginVia only when asked', () => {
    expect(reauthConnectUrl(REDIRECT, 't').searchParams.has('loginVia')).toBe(false)
    expect(reauthConnectUrl(REDIRECT, 't', { loginVia: 'unified' }).searchParams.get('loginVia')).toBe('unified')
  })

  it('is accepted by the connect route principal, not refused with the 401 that restarts a plain connect', async () => {
    process.env.MCP_CONNECT_SECRET = 'test-secret-value'
    const { mintConnectTicket } = await import('@/lib/socials/connect-ticket')
    const { resolveConnectPrincipal } = await import('@/lib/socials/connect-auth')
    const url = reauthConnectUrl(REDIRECT, mintConnectTicket('u1', 'ws1')!)
    await expect(resolveConnectPrincipal(url.searchParams)).resolves.toMatchObject({
      ok: true,
      principal: { userId: 'u1', workspaceId: 'ws1', surface: 'web' },
    })
  })
})

describe('no client builds a connect URL with the ID token', () => {
  it.each(['src/components/workspace/socials-tab.tsx', 'src/components/socials/creator-reads-notice.tsx'])(
    '%s uses reauthConnectUrl',
    (file) => {
      const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
      expect(source).not.toMatch(/searchParams\.set\(\s*['"]token['"]/)
      expect(source).toContain('reauthConnectUrl(')
    }
  )
})

describe('the Google Business Profile picker on a reconnect', () => {
  const doc = (id: string, accountId: string) => ({ id, data: () => ({ accountId }) })
  const docs = [doc('doc-gbp', 'locations/111'), doc('doc-other', 'locations/222')]

  it('leaves the location being reconnected pickable', () => {
    expect(pickerConnectedIds(docs, 'doc-gbp')).toEqual(['locations/222'])
  })

  it('locks it on a plain connect, which is the dead end a lost reauth id produced', () => {
    expect(pickerConnectedIds(docs, undefined)).toEqual(['locations/111', 'locations/222'])
  })
})
