/**
 * The reviewer route hands out a signed-in session in exchange for a shared
 * secret, so the things worth testing are the ones that stop it becoming a
 * general backdoor: it must not exist unless deliberately configured, it must
 * reject a wrong secret, and — the one that would actually matter if it broke —
 * the UID must come from the environment and never from the request.
 */
import { NextRequest } from 'next/server'

const createCustomToken = jest.fn()

jest.mock('@/lib/firebase-admin', () => ({
  getAdminAuth: () => ({ createCustomToken }),
}))

jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: () =>
    new Response(JSON.stringify({ error: 'Failed to create reviewer session' }), { status: 500 }),
}))

const SECRET = 'a-long-enough-reviewer-secret-value'
const UID = 'reviewer-uid-123'

function post(body: unknown): NextRequest {
  return new NextRequest('https://antwork.io/api/auth/reviewer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function loadRoute() {
  let mod: typeof import('@/app/api/auth/reviewer/route')
  await jest.isolateModulesAsync(async () => {
    mod = await import('@/app/api/auth/reviewer/route')
  })
  return mod!
}

describe('POST /api/auth/reviewer', () => {
  const original = { ...process.env }

  beforeEach(() => {
    jest.clearAllMocks()
    createCustomToken.mockResolvedValue('minted-custom-token')
    process.env.REVIEWER_ACCESS_SECRET = SECRET
    process.env.REVIEWER_ACCESS_UID = UID
  })

  afterEach(() => {
    process.env = { ...original }
  })

  it('mints a custom token for the configured UID when the secret matches', async () => {
    const { POST } = await loadRoute()
    const response = await POST(post({ token: SECRET }))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ customToken: 'minted-custom-token' })
    expect(createCustomToken).toHaveBeenCalledWith(UID)
  })

  it('signs in as the configured UID even when the request names another one', async () => {
    // The whole safety argument rests on this: whoever holds the secret can
    // reach exactly one account, so a leak is not an impersonation primitive.
    const { POST } = await loadRoute()
    const response = await POST(post({ token: SECRET, uid: 'some-real-users-uid' }))

    expect(response.status).toBe(200)
    expect(createCustomToken).toHaveBeenCalledWith(UID)
    expect(createCustomToken).not.toHaveBeenCalledWith('some-real-users-uid')
  })

  it.each([
    ['a wrong secret of equal length', 'b-long-enough-reviewer-secret-value'],
    ['a wrong secret of different length', 'nope'],
    ['a prefix of the real secret', SECRET.slice(0, -1)],
    ['an empty string', ''],
  ])('rejects %s with 401 and mints nothing', async (_label, token) => {
    const { POST } = await loadRoute()
    const response = await POST(post({ token }))

    expect(response.status).toBe(401)
    expect(createCustomToken).not.toHaveBeenCalled()
  })

  it('rejects a request with no token at all', async () => {
    const { POST } = await loadRoute()
    const response = await POST(post({}))

    expect(response.status).toBe(401)
    expect(createCustomToken).not.toHaveBeenCalled()
  })

  it('rejects a non-string token rather than coercing it', async () => {
    const { POST } = await loadRoute()
    const response = await POST(post({ token: { toString: () => SECRET } }))

    expect(response.status).toBe(401)
    expect(createCustomToken).not.toHaveBeenCalled()
  })

  it('survives a body that is not JSON', async () => {
    const { POST } = await loadRoute()
    const request = new NextRequest('https://antwork.io/api/auth/reviewer', {
      method: 'POST',
      body: 'not json',
    })

    expect((await POST(request)).status).toBe(401)
    expect(createCustomToken).not.toHaveBeenCalled()
  })

  describe('when it has not been deliberately turned on', () => {
    it.each([
      ['the secret is unset', 'REVIEWER_ACCESS_SECRET'],
      ['the UID is unset', 'REVIEWER_ACCESS_UID'],
    ])('404s and mints nothing when %s', async (_label, missing) => {
      delete process.env[missing]
      const { POST } = await loadRoute()
      const response = await POST(post({ token: SECRET }))

      // 404 rather than 500: a misconfiguration error would tell anyone
      // probing that the endpoint is real and merely switched off.
      expect(response.status).toBe(404)
      expect(createCustomToken).not.toHaveBeenCalled()
    })
  })
})
