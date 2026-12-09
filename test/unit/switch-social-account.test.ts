import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import {
  canForceLogin,
  forceLoginParams,
  offersAccountSwitch,
  recentlyDisconnected,
  rememberDisconnect,
  RECENT_DISCONNECT_WINDOW_MS,
  switchAccountHint,
} from '@/lib/socials/switch-account'

/**
 * Picking a different Instagram/Facebook account than the one the browser is
 * logged into.
 *
 * On 2026-09-25 a new user connected the same wrong Instagram account twice,
 * disconnected it twice, and could not reach another one: since #1271 the Meta
 * connects send no forced login (it cost mobile users the whole flow), so
 * Instagram silently hands back whoever is logged in. The fast path stays the
 * default; the login screen is asked for only when the user says "not this
 * one".
 */

function memoryStore() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

describe('forced-login parameters', () => {
  it('uses the documented parameter per provider', () => {
    expect(forceLoginParams('instagram')).toEqual({ force_reauth: 'true' })
    expect(forceLoginParams('facebook')).toEqual({ auth_type: 'reauthenticate' })
  })

  it('does not pretend Threads can force a login', () => {
    expect(canForceLogin('threads')).toBe(false)
    expect(forceLoginParams('threads')).toEqual({})
    // …but still offers the switch, which explains how to do it on threads.net.
    expect(offersAccountSwitch('threads')).toBe(true)
  })

  it('shows TikTok its authorization page, and says how to switch there (#3417)', () => {
    // Login Kit for Web: disable_auto_auth=1 "always displays the authorization page".
    expect(forceLoginParams('tiktok')).toEqual({ disable_auto_auth: '1' })
    expect(canForceLogin('TikTok')).toBe(true)
    expect(offersAccountSwitch('tiktok')).toBe(true)
    // It documents no account chooser, so the copy says how to switch on TikTok.
    expect(switchAccountHint('tiktok')).toBe('tiktokHint')
  })

  it('hints only where switching happens on the provider side', () => {
    expect(switchAccountHint('threads')).toBe('threadsHint')
    expect(switchAccountHint('instagram')).toBeNull()
    expect(switchAccountHint('facebook')).toBeNull()
  })

  it.each(['linkedin', 'x', 'youtube', 'pinterest'])(
    'offers nothing on %s, whose consent screen already lets you choose',
    (platform) => {
      expect(offersAccountSwitch(platform)).toBe(false)
      expect(canForceLogin(platform)).toBe(false)
      expect(switchAccountHint(platform)).toBeNull()
    }
  )
})

describe('reconnecting right after a disconnect', () => {
  const t0 = 1_800_000_000_000

  it('counts as "that was the wrong account" inside the window', () => {
    const store = memoryStore()
    rememberDisconnect('instagram', store, t0)
    expect(recentlyDisconnected('instagram', store, t0 + 60_000)).toBe(true)
    expect(recentlyDisconnected('Instagram', store, t0 + 60_000)).toBe(true)
  })

  it('gives the passwordless path back once the window has passed', () => {
    const store = memoryStore()
    rememberDisconnect('instagram', store, t0)
    expect(recentlyDisconnected('instagram', store, t0 + RECENT_DISCONNECT_WINDOW_MS)).toBe(false)
  })

  it('is per platform', () => {
    const store = memoryStore()
    rememberDisconnect('instagram', store, t0)
    expect(recentlyDisconnected('facebook', store, t0 + 1_000)).toBe(false)
  })

  it('survives storage that throws or is missing', () => {
    const broken = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
    }
    expect(() => rememberDisconnect('instagram', broken, t0)).not.toThrow()
    expect(recentlyDisconnected('instagram', broken, t0)).toBe(false)
    expect(recentlyDisconnected('instagram', null, t0)).toBe(false)
  })
})

/**
 * The routes only force a login when asked. Source-text, because running them
 * needs Firestore and the provider credentials.
 */
describe('connect routes', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it('instagram adds force_reauth only for an explicit switch', () => {
    const route = read('src/app/api/socials/instagram/connect/route.ts')
    expect(route).toContain("const switchAccount = searchParams.get('switchAccount') === 'true'")
    expect(route).toContain("switchAccount ? forceLoginParams('instagram') : {}")
    expect(route).not.toMatch(/`force_reauth=true/)
    // 2026-10-21: no automatic login screen when Instagram is already
    // connected. It got in the way of connects; the same account coming back is
    // handled after the fact (`already=` and "Use a different account").
    expect(route).not.toContain('switchAccount = !existing.empty')
  })

  it('instagram says when the account that came back was already connected', () => {
    const callback = read('src/app/api/socials/instagram/callback/route.ts')
    expect(callback).toContain("!stateData.reauthAccountId && existingQuery.docs[0].get('isActive') === true")
    expect(callback).toContain('&already=${encodeURIComponent(alreadyConnectedAs)}')

    const tab = read('src/components/workspace/socials-tab.tsx')
    expect(tab).toContain("success === 'instagram_connected' && alreadyConnectedAs")
    expect(tab).toContain("setAccountSwitchNotice({ kind: 'instagram_already', handle: alreadyConnectedAs, viaFacebook })")
    const notice = read('src/components/socials/account-switch-notice.tsx')
    expect(notice).toContain("t('alreadyConnected', { handle: notice.handle })")

    // and does not forward to the first-account step's "connected" screen
    const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx')
    expect(page).toContain('if (platform && alreadyParam) return')
  })

  it('has the warning copy in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`))
      expect(messages.socials.switchAccount.alreadyConnected).toContain('{handle}')
      expect(messages.socials.switchAccount.instagramAlreadyBody).toBeTruthy()
      expect(messages.socials.switchAccount.tiktokAlreadyBody).toContain('tiktok.com')
    }
  })

  it('facebook reauthenticates only for an explicit switch, rerequests on reconnect or a repeat grant', () => {
    const route = read('src/app/api/socials/facebook/connect/route.ts')
    expect(route).toContain("forceLoginParams('facebook').auth_type")
    expect(route).toContain("reauthenticate || repickPages ? 'rerequest' : null")
  })

  it('tiktok sends disable_auto_auth only on the switch path', () => {
    const route = read('src/app/api/socials/tiktok/connect/route.ts')
    expect(route).toContain("const switchAccount = searchParams.get('switchAccount') === 'true'")
    expect(route).toContain("switchAccount ? forceLoginParams('tiktok') : {}")
    expect(route).not.toContain('disable_auto_auth')
    expect(route).toMatch(/switchAccount,\n\s*\}\);/)
  })

  it('tiktok hints how to switch after a reconnect, and on "Use a different account"', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    expect(tab).toContain("recentlyDisconnected('tiktok') ? wrongAccountToastOptions('tiktok') : readyToPostOptions")
    expect(tab).toContain('hint ? tSwitch(hint) : tSwitch(\'toastDescription\')')
    expect(tab).toContain("action: { label: tSwitch('connectAgain'), onClick: connect }")
  })

  it('has the switch hints in every locale', () => {
    const locales = readdirSync(join(process.cwd(), 'src/messages'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
    expect(locales).toEqual(expect.arrayContaining(['en', 'es']))
    for (const locale of locales) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`))
      for (const key of ['threadsHint', 'tiktokHint', 'connectAgain']) {
        expect(messages.socials.switchAccount[key]).toBeTruthy()
      }
      expect(messages.socials.switchAccount.tiktokHint).toContain('tiktok.com')
    }
  })

  it('the connections page asks for a switch after a recent disconnect', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    expect(tab).toContain('rememberDisconnect(disconnectedPlatform)')
    expect(tab).toContain('recentlyDisconnected(platform)')
    expect(tab).toContain("url.searchParams.set('switchAccount', 'true')")
  })
})
