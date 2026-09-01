import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { CLIENT_NAME, SCOPES, mcpUrl } from './config.js'
import * as store from './store.js'

export interface Endpoints {
  authorization: string
  token: string
  registration: string
  /** Optional in RFC 8414, so treat its absence as "cannot revoke", not an error. */
  revocation?: string
}

/**
 * How long the loopback listener waits for the browser to come back.
 *
 * Kept below the server's 10-minute authorization-code TTL so the CLI always
 * gives up while the code is still redeemable, rather than appearing to hang
 * and then failing for a second, confusing reason.
 */
export const LOGIN_TIMEOUT_MS = 5 * 60 * 1000

/** base64url with no padding — what RFC 7636 expects for the challenge. */
function b64url(input: Buffer): string {
  return input.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * S256 challenge for a verifier. Split out from `pkce()` so it can be tested
 * against RFC 7636's published vector rather than against its own output — a
 * round-trip test would pass just as happily with the wrong hash.
 */
export function challengeFor(verifier: string): string {
  return b64url(createHash('sha256').update(verifier).digest())
}

export function pkce(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(32))
  return { verifier, challenge: challengeFor(verifier) }
}

/**
 * Bootstrap the auth server from the MCP URL alone, the way the MCP auth spec
 * intends: protected-resource metadata (RFC 9728) names the authorization
 * server, whose own metadata (RFC 8414) names the endpoints.
 *
 * We could hardcode `https://api.antwork.io/oauth/*` and save two round trips,
 * but then pointing the CLI at dev with ANTWORK_MCP_URL would silently
 * authenticate against prd. Discovery makes the endpoints follow the resource.
 */
export async function discover(resource = mcpUrl()): Promise<Endpoints> {
  const origin = new URL(resource).origin
  let issuer = origin

  try {
    const prm = await fetch(`${origin}/.well-known/oauth-protected-resource/mcp`)
    if (prm.ok) {
      const body = (await prm.json()) as { authorization_servers?: string[] }
      const first = body.authorization_servers?.[0]
      if (first) issuer = first.replace(/\/+$/, '')
    }
  } catch {
    // Fall back to the resource's own origin, which is where it lives today.
  }

  const res = await fetch(`${issuer}/.well-known/oauth-authorization-server`)
  if (!res.ok) {
    throw new Error(`Could not read authorization server metadata from ${issuer} (HTTP ${res.status})`)
  }
  const meta = (await res.json()) as Record<string, string>
  const authorization = meta.authorization_endpoint
  const token = meta.token_endpoint
  const registration = meta.registration_endpoint
  if (!authorization || !token || !registration) {
    throw new Error(`Authorization server metadata at ${issuer} is missing required endpoints`)
  }
  return { authorization, token, registration, revocation: meta.revocation_endpoint }
}

/**
 * Best-effort server-side revocation, for `logout`.
 *
 * Deleting the local file used to be the whole of `logout`, which left the
 * refresh token live on the server for the rest of its 30-day TTL — a bearer
 * credential for the user's whole account, still valid, with nothing on this
 * machine to show for it. "Logged out" has to mean the token stops working.
 *
 * Never throws. A revoke that fails offline, or against a server with no
 * revocation endpoint, must not stop `logout` from deleting the file: leaving
 * the credential on disk *and* live is strictly worse than leaving it live.
 * The caller reports what actually happened.
 */
export async function revoke(credentials: store.Credentials): Promise<boolean> {
  try {
    const endpoints = await discover(credentials.mcpUrl || mcpUrl())
    if (!endpoints.revocation) return false
    const res = await fetch(endpoints.revocation, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: credentials.refreshToken,
        client_id: credentials.clientId,
      }),
      signal: AbortSignal.timeout(10_000),
    })
    return res.ok
  } catch {
    return false
  }
}

/**
 * Register this CLI as a public OAuth client for one specific loopback port.
 *
 * The port has to be known BEFORE registering. The server matches `redirect_uri`
 * by exact string comparison against the registered list — there is no RFC 8252
 * §7.3 loopback port normalization — so registering `http://127.0.0.1/callback`
 * and then binding an ephemeral port would fail at /authorize with
 * "redirect_uri not registered for this client". Bind first, register second.
 *
 * Registration is open and unauthenticated, so doing it per login is cheap and
 * avoids persisting a client that is pinned to a port we may not get next time.
 */
async function register(endpoints: Endpoints, redirectUri: string): Promise<string> {
  const res = await fetch(endpoints.registration, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: CLIENT_NAME, redirect_uris: [redirectUri] }),
  })
  if (!res.ok) {
    throw new Error(`Client registration failed (HTTP ${res.status}): ${await res.text()}`)
  }
  const body = (await res.json()) as { client_id?: string }
  if (!body.client_id) throw new Error('Client registration returned no client_id')
  return body.client_id
}

function openBrowser(url: string): void {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open'
  try {
    const child = spawn(cmd, [url], { stdio: 'ignore', detached: true, shell: process.platform === 'win32' })
    child.on('error', () => {
      // Nothing to do — the caller already printed the URL, so a headless box or
      // a missing xdg-open degrades to copy-paste rather than to a crash.
    })
    child.unref()
  } catch {
    // Same: the printed URL is the fallback path.
  }
}

/** Constant-time compare so the loopback state check does not leak by timing. */
function sameState(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

const DONE_PAGE = (message: string) =>
  `<!doctype html><meta charset="utf-8"><title>Antwork CLI</title>` +
  `<body style="font:16px/1.6 -apple-system,system-ui,sans-serif;padding:3rem;color:#1A1A1A;background:#FDFCF9">` +
  `<p>${message}</p><p style="color:#777">You can close this tab.</p>`

/**
 * Full browser login. Resolves once a refresh token is stored.
 *
 * `state` is generated and verified here rather than trusted: the server
 * defaults it to an empty string and echoes it back verbatim, so CSRF
 * protection on the loopback listener is entirely the client's job.
 */
export async function login(): Promise<{ scope: string }> {
  const resource = mcpUrl()
  const endpoints = await discover(resource)
  const { verifier, challenge } = pkce()
  const state = b64url(randomBytes(16))

  const received = await new Promise<{ code: string; clientId: string }>((resolve, reject) => {
    /**
     * Give up if nobody ever approves.
     *
     * Without this the process waits on the listener forever — closing the
     * browser tab, or walking away, leaves a hung command with no output and no
     * exit. Five minutes sits comfortably inside the authorization code's
     * 10-minute TTL, so the timeout always fires while the code could still
     * have been redeemed, never after it silently expired.
     *
     * `unref()` so the timer alone cannot hold the process open once the
     * listener has closed.
     */
    const timeout = setTimeout(() => {
      server.close()
      reject(new Error('Login timed out after 5 minutes. Run `antwork login` again.'))
    }, LOGIN_TIMEOUT_MS)
    timeout.unref()

    /** Every exit from this promise goes through here, so the timer cannot leak. */
    const finish = (fn: () => void) => {
      clearTimeout(timeout)
      server.close()
      fn()
    }

    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      const err = url.searchParams.get('error')
      if (err) {
        res.writeHead(200, { 'Content-Type': 'text/html' }).end(DONE_PAGE(`Authorization failed: ${err}`))
        finish(() => reject(new Error(`Authorization denied: ${err}`)))
        return
      }
      const code = url.searchParams.get('code')
      const returned = url.searchParams.get('state') ?? ''
      if (!code || !sameState(returned, state)) {
        res.writeHead(400, { 'Content-Type': 'text/html' }).end(DONE_PAGE('Invalid response. Nothing was changed.'))
        finish(() => reject(new Error('Authorization response failed the state check')))
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(DONE_PAGE('Signed in to Antwork.'))
      finish(() => resolve({ code, clientId: pendingClientId }))
    })

    let pendingClientId = ''

    server.on('error', (error) => finish(() => reject(error)))
    // Port 0 = let the OS pick. We learn it from `address()` after listening,
    // which is the whole reason registration happens inside this callback.
    //
    // ANTWORK_CALLBACK_PORT pins it instead. That matters for the case this CLI
    // otherwise cannot serve: signing in over SSH or from a dev container, where
    // the browser runs on a different machine and the loopback callback lands
    // nowhere. With a pinned port the user can forward it:
    //   ssh -L 51337:127.0.0.1:51337 host   # then ANTWORK_CALLBACK_PORT=51337
    const pinned = Number(process.env.ANTWORK_CALLBACK_PORT)
    const listenPort = Number.isInteger(pinned) && pinned > 0 && pinned < 65536 ? pinned : 0
    // Bind 127.0.0.1 literally, never "localhost" — that can resolve to ::1 and
    // produce a redirect_uri string different from the one we registered, which
    // the exact-match check would then reject.
    server.listen(listenPort, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      const redirectUri = `http://127.0.0.1:${port}/callback`

      register(endpoints, redirectUri)
        .then((clientId) => {
          pendingClientId = clientId
          const authUrl = new URL(endpoints.authorization)
          authUrl.searchParams.set('response_type', 'code')
          authUrl.searchParams.set('client_id', clientId)
          authUrl.searchParams.set('redirect_uri', redirectUri)
          authUrl.searchParams.set('scope', SCOPES)
          authUrl.searchParams.set('state', state)
          authUrl.searchParams.set('code_challenge', challenge)
          authUrl.searchParams.set('code_challenge_method', 'S256')

          process.stderr.write(`Opening your browser to sign in.\nIf it does not open: ${authUrl}\n`)
          openBrowser(authUrl.toString())
        })
        .catch((error) => finish(() => reject(error)))
    })
  })

  const res = await fetch(endpoints.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code: received.code,
      code_verifier: verifier,
      client_id: received.clientId,
    }),
  })
  if (!res.ok) {
    throw new Error(`Token exchange failed (HTTP ${res.status}): ${await res.text()}`)
  }
  const token = (await res.json()) as { refresh_token?: string; scope?: string }
  if (!token.refresh_token) throw new Error('Token response contained no refresh token')

  store.save({
    clientId: received.clientId,
    refreshToken: token.refresh_token,
    scope: token.scope ?? SCOPES,
    mcpUrl: resource,
    updatedAt: new Date().toISOString(),
  })
  return { scope: token.scope ?? SCOPES }
}

/**
 * Exchange the stored refresh token for a usable access token.
 *
 * The new refresh token is written to disk BEFORE this returns, because the
 * server rotates on every use and revokes the old one immediately — with only a
 * 30-second grace. Returning the access token first and persisting afterwards
 * means a crash in between costs the user their session.
 */
export async function accessToken(): Promise<string> {
  const credentials = store.load()
  if (!credentials) {
    throw new Error('Not signed in. Run `antwork login` first.')
  }
  const endpoints = await discover(credentials.mcpUrl || mcpUrl())

  const res = await fetch(endpoints.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      refresh_token: credentials.refreshToken,
      client_id: credentials.clientId,
    }),
  })
  if (res.status === 400 || res.status === 401) {
    throw new Error('Session expired. Run `antwork login` again.')
  }
  if (!res.ok) {
    throw new Error(`Token refresh failed (HTTP ${res.status}): ${await res.text()}`)
  }
  const token = (await res.json()) as { access_token?: string; refresh_token?: string; scope?: string }
  if (!token.access_token) throw new Error('Token response contained no access token')

  if (token.refresh_token) {
    store.save({
      ...credentials,
      refreshToken: token.refresh_token,
      scope: token.scope ?? credentials.scope,
      updatedAt: new Date().toISOString(),
    })
  }
  return token.access_token
}
