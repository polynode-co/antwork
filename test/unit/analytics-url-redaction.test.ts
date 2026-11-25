import type { CaptureResult } from 'posthog-js'

import { redactUrl, redactUrlsDeep } from '@/lib/analytics-url-redaction'
import { createBeforeSend } from '@/lib/posthog-before-send'

jest.mock('@/lib/automation-detection', () => ({
  ...jest.requireActual('@/lib/automation-detection'),
  detectAutomation: jest.fn(() => ({ isAutomated: false, reason: null })),
}))
jest.mock('@/lib/internal-visitor', () => ({
  detectInternalVisitor: jest.fn(() => false),
}))

/**
 * #3333: connect links carry a signed `mcpToken` plus `userId` and
 * `workspaceId`, and PostHog copied the page URL into every event, the
 * person's first-touch properties and the replay.
 */
const CONNECT =
  'https://antwork.io/es/connect/instagram?workspaceId=ws_1&userId=u_1&mcpToken=abc.def&client=claude&utm_source=mcp'

describe('redactUrl', () => {
  it('strips the connect token and ids, keeps client and utm_*', () => {
    expect(redactUrl(CONNECT)).toBe('https://antwork.io/es/connect/instagram?client=claude&utm_source=mcp')
  })

  it('strips the other credentials in a query string, case-insensitively', () => {
    expect(redactUrl('https://antwork.io/reset-password?mode=resetPassword&oobCode=x&lang=es')).toBe(
      'https://antwork.io/reset-password?mode=resetPassword&lang=es'
    )
    expect(redactUrl('https://antwork.io/oauth/consent?code=c&state=s')).toBe('https://antwork.io/oauth/consent')
    expect(redactUrl('https://antwork.io/x?Ticket=t&CLIENTTOKEN=c&accountId=a&sessionId=s')).toBe('https://antwork.io/x')
  })

  it('keeps the hash and the other parameters in order', () => {
    expect(redactUrl('https://antwork.io/a?b=1&mcpToken=t&c=2#top')).toBe('https://antwork.io/a?b=1&c=2#top')
  })

  it('replaces tokens that live in the path', () => {
    expect(redactUrl('https://antwork.io/es/client/tok123/connected?x=1')).toBe(
      'https://antwork.io/es/client/:token/connected?x=1'
    )
    expect(redactUrl('/invite/tok123')).toBe('/invite/:token')
    expect(redactUrl('https://antwork.io/api/c/ab12/instagram')).toBe('https://antwork.io/api/c/:token/instagram')
    expect(redactUrl('https://antwork.io/api/client/tok/connect/x?clientToken=t')).toBe(
      'https://antwork.io/api/client/:token/connect/x'
    )
  })

  it('handles root-relative paths, as `$pathname` and request names arrive', () => {
    expect(redactUrl('/connect/x?mcpToken=t&userId=u')).toBe('/connect/x')
    expect(redactUrl('/connect/x')).toBe('/connect/x')
  })

  it('returns an untouched URL byte for byte', () => {
    const odd = 'https://antwork.io/blog/post?q=a%20b&utm_source=x'
    expect(redactUrl(odd)).toBe(odd)
    expect(redactUrl('https://antwork.io/automate/claude/instagram')).toBe('https://antwork.io/automate/claude/instagram')
  })

  it('leaves strings that are not URLs alone', () => {
    expect(redactUrl('hello ?code=1')).toBe('hello ?code=1')
    expect(redactUrl('antwork.io')).toBe('antwork.io')
    expect(redactUrl('//cdn.example.com/a?token=x')).toBe('//cdn.example.com/a?token=x')
  })
})

describe('redactUrlsDeep', () => {
  it('reaches nested objects and arrays, and returns the same object when nothing changed', () => {
    const clean = { a: 'https://antwork.io/', b: [1, { c: '/x' }] }
    expect(redactUrlsDeep(clean)).toBe(clean)

    const nested = { $web_vitals_LCP_event: { $current_url: CONNECT }, list: [{ filename: CONNECT }] }
    const out = redactUrlsDeep(nested)
    expect(out.$web_vitals_LCP_event.$current_url).not.toContain('mcpToken')
    expect(out.list[0].filename).not.toContain('userId')
    expect(nested.$web_vitals_LCP_event.$current_url).toBe(CONNECT)
  })
})

describe('before_send strips connect tokens (#3333)', () => {
  const beforeSend = createBeforeSend()

  it('from $pageview, $web_vitals and person properties', () => {
    const pageview = beforeSend({
      event: '$pageview',
      properties: {
        $current_url: CONNECT,
        $pathname: '/es/connect/instagram',
        $referrer: CONNECT,
        $prev_pageview_url: CONNECT,
      },
      $set: { $current_url: CONNECT },
      $set_once: { $initial_current_url: CONNECT, $initial_referrer: CONNECT },
    } as unknown as CaptureResult)

    const serialised = JSON.stringify(pageview)
    for (const secret of ['mcpToken', 'abc.def', 'userId', 'u_1', 'workspaceId', 'ws_1']) {
      expect(serialised).not.toContain(secret)
    }
    expect(pageview?.properties.$current_url).toBe(
      'https://antwork.io/es/connect/instagram?client=claude&utm_source=mcp'
    )
    expect(pageview?.properties.$pathname).toBe('/es/connect/instagram')

    const vitals = beforeSend({
      event: '$web_vitals',
      properties: {
        $current_url: CONNECT,
        $web_vitals_LCP_value: 1200,
        $web_vitals_LCP_event: { name: 'LCP', value: 1200, $current_url: CONNECT },
      },
    } as unknown as CaptureResult)
    expect(JSON.stringify(vitals)).not.toContain('mcpToken')
    expect(vitals?.properties.$web_vitals_LCP_value).toBe(1200)
  })
})
