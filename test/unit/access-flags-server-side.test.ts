/**
 * #2891: the access lists name real people, so they never reach the browser.
 * The server reads them from a non-public env and hands the browser per-user
 * decisions (GET /api/user/access); before a session exists, the dev
 * allowlist is asked through /api/auth/allowed-email.
 */
import fs from 'fs'
import path from 'path'
import { NextRequest, NextResponse } from 'next/server'

const verifyAuthOrRespond = jest.fn()
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: (...a: unknown[]) => verifyAuthOrRespond(...a) }))

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8')

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) out.push(p)
  }
  return out
}

describe('the lists stay on the server', () => {
  it('nothing reads a NEXT_PUBLIC_ copy of them, which Next would inline into the bundle', () => {
    const offenders = [...walk('src'), 'Dockerfile', 'jest.setup.js']
      .filter((f) => read(f).includes('NEXT_PUBLIC_ACCESS_LISTS'))
    expect(offenders).toEqual([])
    expect(read('src/lib/access-lists.ts')).toContain('process.env.ACCESS_LISTS')
  })

  it('no client module imports a module that reads them', () => {
    const listReaders = [
      'access-lists',
      'internal-accounts',
      'platforms/gated-server',
      'connections/connect-intent-server',
      'access/user-access',
      'socials/scope-review',
      'socials/facebook-login-variant',
      'socials/instagram-unified-login',
    ]
    const clientFiles = walk('src').filter((f) => /^\s*['"]use client['"]/.test(read(f)))
    const offenders = clientFiles.flatMap((f) =>
      listReaders.filter((m) => read(f).includes(`'@/lib/${m}'`)).map((m) => `${f} imports ${m}`)
    )
    expect(offenders).toEqual([])
  })
})

describe('GET /api/user/access', () => {
  const get = async () => {
    const { GET } = await import('@/app/api/user/access/route')
    return GET(new NextRequest('http://localhost/api/user/access'))
  }

  it('answers with the decisions for the signed-in user, not the lists', async () => {
    verifyAuthOrRespond.mockResolvedValueOnce({ userId: 'u1', decodedToken: { email: 'someone@example.com' } })
    const res = await get()
    const body = await res.json()
    expect(Object.keys(body).sort()).toEqual(['allowed', 'comingSoonExempt', 'firstCommentPlatforms', 'gatedPlatforms', 'internal', 'youtubePage'])
    expect(body.internal).toBe(false)
    expect(res.headers.get('cache-control')).toContain('no-store')
  })

  it('marks an internal account internal', async () => {
    verifyAuthOrRespond.mockResolvedValueOnce({ userId: 'u1', decodedToken: { email: 'reviewer@polynode.co' } })
    expect((await (await get()).json()).internal).toBe(true)
  })

  it('refuses without a session', async () => {
    verifyAuthOrRespond.mockResolvedValueOnce(NextResponse.json({ error: 'unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
  })
})

describe('POST /api/auth/allowed-email', () => {
  const post = async (body: unknown) => {
    const { POST } = await import('@/app/api/auth/allowed-email/route')
    return POST(new NextRequest('http://localhost/api/auth/allowed-email', { method: 'POST', body: JSON.stringify(body) }))
  }

  it('answers yes or no for one address, never the list', async () => {
    const res = await post({ email: 'stranger@example.com' })
    expect(await res.json()).toEqual({ allowed: false })
  })

  it('refuses a request without an email', async () => {
    expect((await post({})).status).toBe(400)
  })
})
