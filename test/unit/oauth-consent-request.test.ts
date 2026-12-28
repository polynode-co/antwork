/**
 * The consent page shows what the server holds for an opaque request id, and
 * takes nothing else from its URL. No authorization code reaches the page
 * before Allow (`agent-service/tests/oauth/test_consent_request.py` holds the
 * server side).
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  agentServiceUrl,
  consentRequestId,
  fetchConsentRequest,
  parseConsentRequest,
  readConsentRequestOnServer,
} from '@/lib/oauth-consent-request'

const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/oauth/consent/consent-screen.tsx'), 'utf8')

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

describe('consentRequestId', () => {
  it('reads `request`, and `code` from a link minted before the rename', () => {
    expect(consentRequestId(new URLSearchParams('request=r1'))).toBe('r1')
    expect(consentRequestId(new URLSearchParams('code=old'))).toBe('old')
    expect(consentRequestId(new URLSearchParams(''))).toBe('')
  })
})

describe('parseConsentRequest', () => {
  it('maps the server fields', () => {
    expect(
      parseConsentRequest({
        client_id: 'c1',
        client_name: 'Claude',
        client_logo: 'https://claude.ai/logo.png',
        redirect_host: 'claude.ai',
        scope: 'read write publish',
        expires_at: 1764600000,
      })
    ).toEqual({
      clientId: 'c1',
      clientName: 'Claude',
      clientLogo: 'https://claude.ai/logo.png',
      redirectHost: 'claude.ai',
      scope: 'read write publish',
      expiresAt: '1764600000',
      selfHostedRelay: false,
    })
  })

  it('offers a self-hosted instance only when the server says the relay is on', () => {
    expect(parseConsentRequest({ client_id: 'c1', self_hosted_relay: true })?.selfHostedRelay).toBe(true)
    expect(parseConsentRequest({ client_id: 'c1', self_hosted_relay: 'true' })?.selfHostedRelay).toBe(false)
    expect(parseConsentRequest({ client_id: 'c1' })?.selfHostedRelay).toBe(false)
  })

  it('drops a logo that is not https and refuses a body without a client', () => {
    expect(parseConsentRequest({ client_id: 'c1', client_logo: 'javascript:alert(1)' })?.clientLogo).toBe('')
    expect(parseConsentRequest({ client_name: 'x' })).toBeNull()
    expect(parseConsentRequest(null)).toBeNull()
  })
})

describe('fetchConsentRequest', () => {
  it('asks the server by request id', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(200, { client_id: 'c1', client_name: 'Claude' }))
    const load = await fetchConsentRequest('https://api.antwork.io', 'a b', fetchImpl as unknown as typeof fetch)
    // Never answered from the browser's cache: a decided request is gone.
    expect(fetchImpl).toHaveBeenCalledWith('https://api.antwork.io/oauth/consent-request?request=a%20b', {
      cache: 'no-store',
    })
    expect(load).toMatchObject({ status: 'ok', info: { clientId: 'c1', clientName: 'Claude' } })
  })

  it('reads the expired refusal as expired, anything else as an error', async () => {
    const expired = jest.fn(async () => jsonResponse(400, { detail: { error: 'authorization_expired' } }))
    expect(await fetchConsentRequest('x', 'r', expired as unknown as typeof fetch)).toEqual({ status: 'expired' })
    const broken = jest.fn(async () => jsonResponse(500, {}))
    expect((await fetchConsentRequest('x', 'r', broken as unknown as typeof fetch)).status).toBe('error')
    const offline = jest.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect((await fetchConsentRequest('x', 'r', offline as unknown as typeof fetch)).status).toBe('error')
  })
})

describe('readConsentRequestOnServer', () => {
  const read = (impl: jest.Mock) => readConsentRequestOnServer('antwork.io', 'r1', impl as unknown as typeof fetch)

  it('answers with a live request, and gives up rather than hold the page', async () => {
    const live = jest.fn(async (_url: string, _init: RequestInit) => jsonResponse(200, { client_id: 'c1', client_name: 'Claude' }))
    expect(await read(live)).toMatchObject({ clientId: 'c1', clientName: 'Claude' })
    expect(live.mock.calls[0][1]).toMatchObject({ cache: 'no-store', signal: expect.any(AbortSignal) })
  })

  it('leaves an expired request or a failure to the browser', async () => {
    expect(await read(jest.fn(async () => jsonResponse(400, { detail: { error: 'authorization_expired' } })))).toBeNull()
    expect(await read(jest.fn(async () => jsonResponse(500, {})))).toBeNull()
    expect(await read(jest.fn(async () => Promise.reject(new DOMException('slow', 'TimeoutError'))))).toBeNull()
  })
})

describe('the card drawn from the server read', () => {
  it('only words the card: decisions use what the browser read itself', () => {
    expect(page).toContain("const clientId = requestInfo?.clientId ?? ''")
    expect(page).toContain('const shownInfo = requestInfo ?? (requestLoad === null ? preview : null)')
  })

  it('has no control that works before auth and the request have answered', () => {
    const card = page.slice(page.indexOf('const renderCard = '))
    const disabled = [...card.matchAll(/disabled=\{([^}]*)\}/g)].map((m) => m[1])
    expect(disabled.length).toBeGreaterThanOrEqual(9)
    for (const expr of disabled) expect(expr).toMatch(/^pending \|\| /)
    // Two more buttons show only after a press: another email once the link was
    // sent, and Safari once Google was refused.
    const afterPress = ['setLinkSent(false)', 'onClick={() => openInSafari()}']
    for (const button of afterPress) expect(card).toContain(button)
    expect(card.match(/<(button|input)\b/g)).toHaveLength(disabled.length + afterPress.length)
  })
})

describe('agentServiceUrl', () => {
  it('prefers the env var, then the known origins', () => {
    expect(agentServiceUrl('https://antwork.io', 'https://tunnel.example')).toBe('https://tunnel.example')
    expect(agentServiceUrl('http://localhost:3000', '')).toBe('http://localhost:8081')
    expect(agentServiceUrl('https://dev.antwork.io', '')).toBe('https://api-dev.antwork.io')
    expect(agentServiceUrl('https://antwork.io', '')).toBe('https://api.antwork.io')
    // The host is parsed, not searched: a look-alike origin is not dev or local.
    expect(agentServiceUrl('https://dev.antwork.io.example.com', '')).toBe('https://api.antwork.io')
    expect(agentServiceUrl('https://localhost.example.com', '')).toBe('https://api.antwork.io')
    expect(agentServiceUrl('not a url', '')).toBe('https://api.antwork.io')
  })
})

describe('the consent page takes nothing but the request id from its URL', () => {
  it('reads no client name, logo, scope, code or deadline from the query string', () => {
    for (const param of ['client_name', 'client_logo', 'client_id', 'scope', 'expires_at']) {
      expect(page).not.toContain(`searchParams.get('${param}')`)
    }
    expect(page).toContain('consentRequestId(searchParams)')
  })

  it('posts the request id, not a code, to the callback', () => {
    const call = page.slice(page.indexOf('/oauth/callback`'), page.indexOf('if (!response.ok)'))
    expect(call).toContain('request: requestId')
    expect(call).not.toMatch(/\bcode\b/)
  })

  it('names the return host from the server', () => {
    expect(page).toContain("t.rich('returnsTo'")
    expect(page).toContain('shownInfo?.redirectHost')
    for (const locale of ['en', 'es']) {
      const m = JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8'))
      expect(m.oauthConsent.returnsTo).toContain('{host}')
    }
  })
})
