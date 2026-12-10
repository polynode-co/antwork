/**
 * #3520: a reconnect of one Instagram account that Instagram answered as
 * another (Instagram Login callback; the Unified Login twin is in
 * instagram-unified-login-route.test.ts).
 *
 * With no forced login, Instagram hands back whichever account the browser is
 * signed into. The callback updated the doc matching the id that came back,
 * so another account connected here was refreshed, the one being reconnected
 * stayed `needs_reconnection`, and the redirect said "connected": one person
 * pressed Reconnect three times and stayed broken. An account not connected
 * here took over the target instead, id and token, so the target's posts
 * would have gone out on it. Now nothing is written and Connections says
 * which account came back.
 */
type Doc = Record<string, unknown> & { id: string }
const docs: Doc[] = []
const updates: Array<[string, Record<string, unknown>]> = []
const added: Array<Record<string, unknown>> = []
/** `oauth_sessions` writes: the account kept for "Add @B" (#158). */
const sessions = new Map<string, Record<string, unknown>>()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') return { doc: () => ({ update: jest.fn(async () => undefined) }) }
      const filters: Record<string, unknown> = {}
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters[field] = value
          return query
        },
        limit: () => query,
        get: async () => {
          const hits = docs.filter((d) => Object.entries(filters).every(([k, v]) => d[k] === v))
          for (const key of Object.keys(filters)) delete filters[key]
          return {
            empty: hits.length === 0,
            docs: hits.map((d) => ({ id: d.id, get: (f: string) => d[f], data: () => d })),
          }
        },
      }
      return {
        ...query,
        doc: (id: string) => ({
          update: async (d: Record<string, unknown>) => void updates.push([id, d]),
          set: async (d: Record<string, unknown>) => void sessions.set(id, d),
          get: async () => {
            const d = docs.find((x) => x.id === id)
            return { id, exists: !!d, data: () => d }
          },
        }),
        add: async (d: Record<string, unknown>) => {
          added.push(d)
          return { id: `new${added.length}` }
        },
      }
    },
  }),
}))
const captureFailed = jest.fn()
const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => {
    captureFailed(args)
    return Response.redirect(args.redirectUrl)
  }),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async (_ws: string, actor: string) => actor }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  accountLimitErrorCode: () => 'account_limit_reached',
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  provisionPaidAccount: jest.fn(),
  gateReconnect: jest.fn(async () => null),
}))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: jest.fn(async () => null) }))

import { readFileSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { GET as instagramCallback } from '@/app/api/socials/instagram/callback/route'
import { signConnectState } from '@/lib/socials/oauth-state'

const USER = 'owner1'
const json = (body: unknown) => new Response(JSON.stringify(body))
/** Who Instagram says is signed in. */
let signedIn = { user_id: '222', username: 'shop_b' }

const target: Doc = {
  id: 'docA',
  workspaceId: 'ws1',
  ownerId: USER,
  platform: 'instagram',
  accountId: '111',
  accountHandle: '@shop_a',
  accountName: 'shop_a',
  isActive: true,
  tokenHealthStatus: 'needs_reconnection',
}

beforeEach(() => {
  docs.length = 0
  updates.length = 0
  added.length = 0
  sessions.clear()
  captureFailed.mockReset()
  captureConnected.mockReset()
  signedIn = { user_id: '222', username: 'shop_b' }
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.INSTAGRAM_CLIENT_ID = 'ig-app'
  process.env.INSTAGRAM_CLIENT_SECRET = 'ig-secret'
  global.fetch = jest.fn(async (input: string | URL) => {
    const url = new URL(String(input))
    if (url.hostname === 'api.instagram.com') return json({ data: [{ access_token: 'short', user_id: signedIn.user_id, permissions: 'instagram_business_basic' }] })
    if (url.pathname === '/access_token') return json({ access_token: 'long', expires_in: 5184000 })
    return json({ ...signedIn, id: `app-${signedIn.user_id}`, account_type: 'BUSINESS' })
  }) as unknown as typeof fetch
})

const reconnect = (reauthAccountId?: string) =>
  instagramCallback(
    new NextRequest(
      `https://antwork.io/api/socials/instagram/callback?code=c&state=${encodeURIComponent(
        signConnectState({ userId: USER, workspaceId: 'ws1', ...(reauthAccountId ? { reauthAccountId } : {}) })!,
      )}`,
    ),
  )

describe('Instagram Login reconnect that comes back as another account', () => {
  it('leaves the other account connected here alone and names both', async () => {
    docs.push(target, { id: 'docB', workspaceId: 'ws1', ownerId: USER, platform: 'instagram', accountId: '222', accountHandle: '@shop_b', isActive: true })
    const res = await reconnect('docA')
    const location = new URL(res.headers.get('location')!)
    expect(location.pathname).toBe('/workspace/ws1/connections')
    expect(Object.fromEntries(location.searchParams)).toEqual({
      error: 'reconnect_wrong_account',
      platform: 'instagram',
      accountId: 'docA',
      needs: 'shop_a',
      signedInAs: '@shop_b',
    })
    expect(updates).toHaveLength(0)
    expect(added).toHaveLength(0)
    // Connected here already: nothing to offer adding.
    expect(sessions.size).toBe(0)
    expect(captureConnected).not.toHaveBeenCalled()
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'reconnect_wrong_account', loginType: 'instagram' }))
  })

  it('does not hand the target to an account that is not connected here', async () => {
    signedIn = { user_id: '333', username: 'someone_else' }
    docs.push(target)
    const res = await reconnect('docA')
    expect(new URL(res.headers.get('location')!).searchParams.get('error')).toBe('reconnect_wrong_account')
    expect(updates).toHaveLength(0)
    expect(added).toHaveLength(0)
  })

  // #158: what came back is kept, with its token, for "Add @someone_else".
  it('keeps an account not connected here and offers to add it', async () => {
    signedIn = { user_id: '333', username: 'someone_else' }
    docs.push(target)
    const location = new URL((await reconnect('docA')).headers.get('location')!)
    expect(location.searchParams.get('addAs')).toBe('@someone_else')
    const session = sessions.get(location.searchParams.get('addSession')!)!
    expect(session).toMatchObject({ purpose: 'instagram_add_returned', workspaceId: 'ws1', actorId: USER, loginType: 'instagram' })
    const [account] = session.accounts as Array<{ username: string; fields: Record<string, unknown> }>
    expect(account.username).toBe('someone_else')
    expect(account.fields).toMatchObject({
      accountId: '333',
      accountHandle: '@someone_else',
      accessToken: 'long',
      loginType: 'instagram_business_login',
      accountType: 'business',
    })
  })

  it('reconnects the target when Instagram answers as it', async () => {
    signedIn = { user_id: '111', username: 'shop_a' }
    docs.push(target)
    const res = await reconnect('docA')
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?success=instagram_connected')
    expect(updates.map(([id]) => id)).toEqual(['docA'])
    expect(updates[0][1]).toMatchObject({ accessToken: 'long', tokenHealthStatus: 'healthy', isActive: true })
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ isReconnect: true }))
  })

  it('keeps landing on the target when Instagram answers another id for the same username', async () => {
    signedIn = { user_id: '999', username: 'Shop_A' }
    docs.push(target)
    await reconnect('docA')
    expect(updates.map(([id, d]) => [id, d.accountId])).toEqual([['docA', '999']])
    expect(added).toHaveLength(0)
  })

  it('leaves a plain connect as it was: the account that came back is refreshed and named', async () => {
    docs.push({ id: 'docB', workspaceId: 'ws1', ownerId: USER, platform: 'instagram', accountId: '222', isActive: true })
    const res = await reconnect()
    expect(res.headers.get('location')).toContain('already=shop_b')
    expect(updates.map(([id]) => id)).toEqual(['docB'])
  })
})

describe('Connections answers it', () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')
  const notice = () => read('src/components/socials/account-switch-notice.tsx')

  it('warns with both accounts and reconnects the same doc with the login screen', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    const start = tab.slice(tab.indexOf("case 'reconnect_wrong_account':"))
    const branch = start.slice(0, start.indexOf('break;'))
    expect(branch).toContain("kind: 'reconnect_wrong_account'")
    // Instagram and Facebook get the login screen; the others switch on the
    // provider's site first (#3523).
    expect(branch).toContain('canForceLogin(platform) && !switchAccountHint(platform)')
    expect(tab).toContain('reconnectWithLoginRef.current(accountId, needs, platform)')
    expect(notice()).toContain("t('signedInAsTitle'")
    expect(notice()).toContain("t('reconnectWrongAccountSwitchFirst'")
    expect(tab).toContain('{ switchAccount: true }')
    expect(tab).toContain('switchAccount: opts.switchAccount')
  })

  // #158: one press adds what came back; reconnecting stays the second control.
  it('offers "Add @B" through the add route when the callback kept the account', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    const start = tab.slice(tab.indexOf("case 'reconnect_wrong_account':"))
    const branch = start.slice(0, start.indexOf('break;'))
    expect(branch).toContain("platform === 'instagram' && addSession && addAs ? { session: addSession, addAs } : null")
    expect(notice()).toContain("t('addReturned', { addAs: addReturned.addAs })")
    expect(tab).toContain('addReturnedRef.current(session)')
    expect(tab).toContain("'/api/socials/instagram/add-returned'")
  })

  it('offers Facebook\'s list after Instagram handed back the account already connected', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    const start = tab.slice(tab.indexOf("if (success === 'instagram_connected' && alreadyConnectedAs)"))
    const branch = start.slice(0, start.indexOf('return;'))
    expect(branch).toContain("kind: 'instagram_already'")
    expect(notice()).toContain("primary(t('chooseOnFacebook'), onChooseOnFacebook)")
    expect(tab).toContain('onChooseOnFacebook={() => chooseOnFacebookRef.current()}')
    expect(tab).toContain("handleConnect('instagram', { facebookLogin: true })")
    expect(tab).toContain("url.searchParams.set(INSTAGRAM_LOGIN_VIA_PARAM, 'unified')")
  })

  it.each(['en', 'es'])('ships the copy in %s', (locale) => {
    const copy = JSON.parse(read(`src/messages/${locale}.json`)).socials.switchAccount
    expect(copy.signedInAsTitle).toEqual(expect.stringContaining('{signedInAs}'))
    expect(copy.signedInAsAddBody).toEqual(expect.stringContaining('{needs}'))
    expect(copy.reconnectWrongAccountDescription).toEqual(expect.stringContaining('{needs}'))
    expect(copy.reconnectWithLogin).toEqual(expect.stringContaining('{needs}'))
    expect(copy.reconnectWrongAccountSwitchFirst).toEqual(expect.stringContaining('{platform}'))
    expect(copy.reconnectAgain).toEqual(expect.stringContaining('{needs}'))
    expect(copy.addReturned).toEqual(expect.stringContaining('{addAs}'))
    expect(copy.chooseOnFacebook).toBeTruthy()
    expect(copy.tryInstagramLoginAgain).toBeTruthy()
    expect(copy.instagramAlreadyBody).toBeTruthy()
    expect(copy.instagramAlreadyViaFacebookBody).toEqual(expect.stringContaining('{handle}'))
  })
})
