import { NextResponse } from 'next/server'
import {
  CONNECT_LOGIN_TYPE_COOKIE,
  CONNECT_ORIGIN_COOKIE,
  markConnectLoginType,
  markConnectOrigin,
  takeConnectLoginType,
} from '@/lib/socials/connect-origin'

describe('connect origin cookie', () => {
  it('is set for a chat-link connect and cleared for a web one', () => {
    const mcp = markConnectOrigin(NextResponse.redirect('https://provider.example/auth'), 'mcp')
    expect(mcp.cookies.get(CONNECT_ORIGIN_COOKIE)?.value).toBe('mcp')

    const web = markConnectOrigin(NextResponse.redirect('https://provider.example/auth'), 'web')
    const cleared = web.headers.get('set-cookie') ?? ''
    expect(cleared).toContain(`${CONNECT_ORIGIN_COOKIE}=`)
    expect(web.cookies.get(CONNECT_ORIGIN_COOKIE)?.value ?? '').toBe('')
  })

  it("leaves the Facebook connect's login type, keyed by platform", () => {
    const res = markConnectLoginType(NextResponse.redirect('https://provider.example/auth'), 'facebook', 'unified')
    expect(res.cookies.get(CONNECT_LOGIN_TYPE_COOKIE)?.value).toBe('facebook:unified')
    expect(res.status).toBe(307)
  })

  it('is read once in the browser, and only for its own platform', () => {
    const g = globalThis as unknown as { document?: { cookie: string } }
    try {
      g.document = { cookie: `other=1; ${CONNECT_LOGIN_TYPE_COOKIE}=facebook%3Aunified` }
      expect(takeConnectLoginType('instagram')).toBeUndefined()
      g.document = { cookie: `${CONNECT_LOGIN_TYPE_COOKIE}=facebook:unified` }
      expect(takeConnectLoginType('facebook')).toBe('unified')
      // Cleared on read: the fake keeps only the last write, the expiring one.
      expect(g.document.cookie).toContain('max-age=0')
    } finally {
      delete g.document
    }
  })

  it('never makes the provider redirect anything but a redirect', () => {
    const res = markConnectOrigin(NextResponse.redirect('https://provider.example/auth'), 'mcp')
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('https://provider.example/auth')
  })
})
