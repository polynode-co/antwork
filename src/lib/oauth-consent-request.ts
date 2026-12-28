/**
 * What the OAuth consent page shows, read from agent-service by the opaque
 * request id in its URL (`?request=`). The page takes nothing else from the
 * query string: the client's name and logo come from its registration, and
 * the return host from the `redirect_uri` stored with the request, so a
 * crafted consent link cannot change who the page says is asking or where the
 * user goes next. No authorization code exists until the user approves.
 */

export interface ConsentRequestInfo {
  clientId: string
  clientName: string
  /** https only (re-checked here), or '' for none. */
  clientLogo: string
  /** Where the browser goes after the decision: `claude.ai`, `localhost:33418`, `cursor://anysphere.cursor-mcp`. */
  redirectHost: string
  scope: string
  /** Epoch seconds as a string, the shape `msUntilConsentExpiry` reads. */
  expiresAt: string | null
  /**
   * Whether the page offers "Use my self-hosted Antwork". The agent service
   * decides (`agent-service/app/relay/switch.py`); anything but `true` is off.
   */
  selfHostedRelay: boolean
}

export type ConsentRequestLoad =
  | { status: 'ok'; info: ConsentRequestInfo }
  /** Gone: the 10-minute TTL passed, or the request was already decided. */
  | { status: 'expired' }
  | { status: 'error'; error: Error }

/**
 * The agent-service origin the consent page talks to:
 * 1. NEXT_PUBLIC_AGENT_SERVICE_URL (dev, ngrok, any non-default deployment)
 * 2. the known production domains, by the page's own origin
 * 3. localhost for local dev without the env var
 */
export function agentServiceUrl(origin: string, envUrl = process.env.NEXT_PUBLIC_AGENT_SERVICE_URL): string {
  if (envUrl) return envUrl
  // The parsed host, never a substring: `https://dev.antwork.io.example` is not dev.
  let host = ''
  try {
    host = new URL(origin).hostname
  } catch {
    // error-reporting: log-only — an origin that will not parse falls through to production.
  }
  if (host === 'localhost' || host === '127.0.0.1') return 'http://localhost:8081'
  if (host === 'dev.antwork.io') return 'https://api-dev.antwork.io'
  return 'https://api.antwork.io'
}

/** The id this page was opened with; `code` is its name on links minted before the rename. */
export function consentRequestId(params: Pick<URLSearchParams, 'get'>): string {
  return params.get('request') || params.get('code') || ''
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function parseConsentRequest(body: unknown): ConsentRequestInfo | null {
  if (!body || typeof body !== 'object') return null
  const o = body as Record<string, unknown>
  const clientId = str(o.client_id)
  if (!clientId) return null
  const logo = str(o.client_logo)
  return {
    clientId,
    clientName: str(o.client_name),
    clientLogo: logo.startsWith('https://') ? logo : '',
    redirectHost: str(o.redirect_host),
    scope: str(o.scope) || 'read write',
    expiresAt: typeof o.expires_at === 'number' ? String(o.expires_at) : null,
    selfHostedRelay: o.self_hosted_relay === true,
  }
}

export async function fetchConsentRequest(
  baseUrl: string,
  requestId: string,
  fetchImpl: typeof fetch = fetch
): Promise<ConsentRequestLoad> {
  let response: Response
  try {
    // Never from the browser's cache: a request is live only until it is
    // decided, and a cached answer showed an approved one as live again.
    response = await fetchImpl(`${baseUrl}/oauth/consent-request?request=${encodeURIComponent(requestId)}`, {
      cache: 'no-store',
    })
  } catch (err) {
    // error-reporting: log-only — the caller reports the `error` outcome.
    return { status: 'error', error: err instanceof Error ? err : new Error(String(err)) }
  }
  // error-reporting: log-only — a non-JSON body is treated as an unknown answer below.
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = (body as { detail?: { error?: string } } | null)?.detail
    if (response.status === 400 && detail?.error === 'authorization_expired') return { status: 'expired' }
    return { status: 'error', error: new Error(`consent-request ${response.status}`) }
  }
  const info = parseConsentRequest(body)
  return info ? { status: 'ok', info } : { status: 'error', error: new Error('consent-request: malformed body') }
}

/** The longest the server holds the card for the request; past it the browser's own read draws it. */
const SERVER_READ_MS = 1500

/**
 * The same read from our server, so the first HTML can name the app that is
 * asking. `null` for anything but a live request: an expired one, a failure or
 * a slow answer are the browser's to read, show and report, as before.
 */
export async function readConsentRequestOnServer(
  host: string | null,
  requestId: string,
  fetchImpl: typeof fetch = fetch
): Promise<ConsentRequestInfo | null> {
  // Only the host matters, and only as a choice between the fixed origins in
  // `agentServiceUrl`: a forged Host header cannot point this read elsewhere.
  const load = await fetchConsentRequest(agentServiceUrl(`https://${host ?? ''}`), requestId, (input, init) =>
    fetchImpl(input, { ...init, signal: AbortSignal.timeout(SERVER_READ_MS) })
  )
  return load.status === 'ok' ? load.info : null
}
