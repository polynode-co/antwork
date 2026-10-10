import { NextResponse } from 'next/server'
import { CONNECT_ORIGIN_COOKIE, markConnectOrigin } from '@/lib/socials/connect-origin'

describe('connect origin cookie', () => {
  it('is set for a chat-link connect and cleared for a web one', () => {
    const mcp = markConnectOrigin(NextResponse.redirect('https://provider.example/auth'), 'mcp')
    expect(mcp.cookies.get(CONNECT_ORIGIN_COOKIE)?.value).toBe('mcp')

    const web = markConnectOrigin(NextResponse.redirect('https://provider.example/auth'), 'web')
    const cleared = web.headers.get('set-cookie') ?? ''
    expect(cleared).toContain(`${CONNECT_ORIGIN_COOKIE}=`)
    expect(web.cookies.get(CONNECT_ORIGIN_COOKIE)?.value ?? '').toBe('')
  })

  it('never makes the provider redirect anything but a redirect', () => {
    const res = markConnectOrigin(NextResponse.redirect('https://provider.example/auth'), 'mcp')
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('https://provider.example/auth')
  })
})
