import { lookup } from 'node:dns/promises';
import net from 'node:net';

/**
 * SSRF-safe server-side fetch for user-supplied URLs.
 *
 * Server endpoints that fetch a URL the client controls (link previews, image
 * proxies) are classic SSRF sinks: an attacker points them at internal hosts
 * (cloud metadata 169.254.169.254, 10.0.0.0/8, localhost, ...) and reads the
 * response. This wrapper:
 *   - restricts the scheme to an allow-list (https by default),
 *   - resolves the hostname and rejects any private/loopback/link-local/reserved
 *     IP BEFORE connecting,
 *   - follows redirects manually, re-validating scheme + host on every hop,
 *   - caps the response body size.
 *
 * Residual risk (Low): DNS rebinding between our resolution check and undici's
 * own connect-time resolution. Closing that fully would require pinning the
 * validated IP via a custom undici dispatcher; acceptable for these read-only
 * preview/proxy endpoints.
 */

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal']);

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true; // this-host, private, loopback
    if (a === 169 && b === 254) return true; // link-local (incl. 169.254.169.254 metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // private
    if (a === 192 && b === 168) return true; // private
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true; // loopback / unspecified
    if (lower.startsWith('fe80')) return true; // link-local
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique-local
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); // IPv4-mapped
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return true; // unknown format -> block
}

async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host || BLOCKED_HOSTNAMES.has(host)) {
    throw new SsrfError(`Blocked host: ${host || '(empty)'}`);
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new SsrfError(`Blocked private IP literal: ${host}`);
    return;
  }
  const results = await lookup(host, { all: true });
  if (results.length === 0) throw new SsrfError(`Could not resolve host: ${host}`);
  for (const { address } of results) {
    if (isPrivateIp(address)) {
      throw new SsrfError(`Host ${host} resolves to a private address (${address})`);
    }
  }
}

/**
 * Refuse a URL whose scheme is not allowed or whose host resolves to a
 * private address, without fetching it.
 *
 * For the callers that must send a request `ssrfSafeFetch` cannot (a POST with
 * a body): Bluesky's PDS endpoint comes out of a DID document the user
 * controls, and an app password is posted to it, so it is checked here first.
 */
export async function assertPublicUrl(
  rawUrl: string,
  allowedProtocols: string[] = ['https:'],
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    // error-reporting: log-only — the SsrfError below is the signal
    throw new SsrfError(`Invalid URL: ${rawUrl}`);
  }
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new SsrfError(`Disallowed protocol: ${parsed.protocol}`);
  }
  await assertPublicHost(parsed.hostname);
  return parsed;
}

export interface SsrfFetchOptions {
  /** Allowed URL schemes. Default: ['https:']. */
  allowedProtocols?: string[];
  /** Max response bytes before aborting. Default: 10 MB. */
  maxBytes?: number;
  /** Total timeout in ms. Default: 10000. */
  timeoutMs?: number;
  /** Max redirects to follow (each re-validated). Default: 4. */
  maxRedirects?: number;
  /** Request headers. */
  headers?: Record<string, string>;
  /**
   * Refuse a URL (or redirect) that names a port, as the agent's `safe_get`
   * does: a media link is on 80 or 443, and an explicit port is how a probe
   * reaches a service that is not a web server.
   */
  defaultPortOnly?: boolean;
}

export interface SsrfFetchResult {
  status: number;
  ok: boolean;
  headers: Headers;
  body: Buffer;
  finalUrl: string;
}

async function readCapped(response: Response, maxBytes: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.length;
      if (total > maxBytes) {
        // error-reporting: log-only — releasing the stream on the way out. The
        // SsrfError thrown on the next line is the real signal, and a failed
        // cancel must not replace it.
        await reader.cancel().catch(() => {});
        throw new SsrfError(`Response exceeds ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks);
}

/**
 * Fetch a user-supplied URL with SSRF protections. Throws SsrfError if the URL
 * (or any redirect target) is disallowed or the body exceeds the size cap.
 */
export async function ssrfSafeFetch(
  rawUrl: string,
  opts: SsrfFetchOptions = {}
): Promise<SsrfFetchResult> {
  const allowedProtocols = opts.allowedProtocols ?? ['https:'];
  const maxBytes = opts.maxBytes ?? 10 * 1024 * 1024;
  const timeoutMs = opts.timeoutMs ?? 10000;
  const maxRedirects = opts.maxRedirects ?? 4;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = rawUrl;
    let response: Response | null = null;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const parsed = new URL(currentUrl);
      if (!allowedProtocols.includes(parsed.protocol)) {
        throw new SsrfError(`Disallowed protocol: ${parsed.protocol}`);
      }
      if (opts.defaultPortOnly && parsed.port) {
        throw new SsrfError(`Port ${parsed.port} is not allowed`);
      }
      await assertPublicHost(parsed.hostname);

      response = await fetch(currentUrl, {
        headers: opts.headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        if (hop === maxRedirects) throw new SsrfError('Too many redirects');
        // error-reporting: log-only — the rejection is forwarded to the caller’s
        // promise, which owns the decision
        await response.body?.cancel().catch(() => {});
        currentUrl = new URL(location, currentUrl).href; // resolve relative redirects
        continue;
      }
      break;
    }

    if (!response) throw new SsrfError('No response');
    const body = await readCapped(response, maxBytes);
    return {
      status: response.status,
      ok: response.ok,
      headers: response.headers,
      body,
      finalUrl: currentUrl,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface SsrfPostOptions {
  /** Request headers; `Content-Type` and `Content-Length` are set here. */
  headers?: Record<string, string>;
  /** Total timeout in ms, connect included. Default: 10000. */
  timeoutMs?: number;
  /** Response bytes kept; the rest is discarded, never an error. Default: 64 KB. */
  maxBytes?: number;
}

export interface SsrfPostResult {
  status: number;
  /** The first `maxBytes` of the response body. */
  body: Buffer;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | { address: string; family: number }[],
  family?: number,
) => void;

/**
 * A `lookup` for `https.request` that refuses a private answer AT CONNECT
 * TIME, which is what closes the rebinding gap described at the top of this
 * file: the socket connects to the address this function validated, because
 * it is the only resolution that happens. Exported for the tests.
 */
export function pinnedLookup(
  hostname: string,
  options: { all?: boolean } | number | undefined,
  callback: LookupCallback,
): void {
  const all = typeof options === 'object' && options !== null && options.all === true;
  lookup(hostname, { all: true }).then(
    (results) => {
      if (results.length === 0) return callback(new SsrfError(`Could not resolve host: ${hostname}`), '');
      const bad = results.find((r) => isPrivateIp(r.address));
      if (bad) return callback(new SsrfError(`Host ${hostname} resolves to a private address (${bad.address})`), '');
      if (all) return callback(null, results);
      callback(null, results[0].address, results[0].family);
    },
    // error-reporting: log-only — a DNS failure is handed to the socket,
    // which fails the request; the caller records it.
    (err: NodeJS.ErrnoException) => callback(err, ''),
  );
}

/**
 * POST a body to a user-supplied URL: the webhook sink.
 *
 * Stricter than `ssrfSafeFetch` because the URL is stored and called again and
 * again, so it is the one an attacker has time to aim:
 *   - https only, on the default port; no userinfo,
 *   - the address is validated by the resolver the socket uses (`pinnedLookup`),
 *     so a DNS answer cannot change between the check and the connect,
 *   - redirects are never followed (a 3xx is just the answer),
 *   - the response is read up to `maxBytes` and the rest dropped.
 *
 * Throws `SsrfError` for a refused URL; network errors and the timeout throw
 * as they are, for the caller to record.
 */
export async function ssrfSafePost(rawUrl: string, body: string, opts: SsrfPostOptions = {}): Promise<SsrfPostResult> {
  const timeoutMs = opts.timeoutMs ?? 10000;
  const maxBytes = opts.maxBytes ?? 64 * 1024;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    // error-reporting: log-only — the SsrfError below is the signal
    throw new SsrfError(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:') throw new SsrfError(`Disallowed protocol: ${parsed.protocol}`);
  if (parsed.port && parsed.port !== '443') throw new SsrfError(`Port ${parsed.port} is not allowed`);
  if (parsed.username || parsed.password) throw new SsrfError('Credentials in the URL are not allowed');
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || BLOCKED_HOSTNAMES.has(host)) throw new SsrfError(`Blocked host: ${host || '(empty)'}`);
  // An IP literal never reaches `lookup`, so it is checked here.
  const literal = host.replace(/^\[|\]$/g, '');
  if (net.isIP(literal) && isPrivateIp(literal)) throw new SsrfError(`Blocked private IP literal: ${literal}`);

  const { request } = await import('node:https');
  const payload = Buffer.from(body, 'utf8');

  return new Promise<SsrfPostResult>((resolve, reject) => {
    const req = request(
      {
        protocol: 'https:',
        hostname: parsed.hostname,
        port: 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: { ...opts.headers, 'Content-Type': 'application/json', 'Content-Length': payload.length },
        lookup: pinnedLookup as never,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let kept = 0;
        res.on('data', (chunk: Buffer) => {
          if (kept >= maxBytes) return;
          const slice = chunk.subarray(0, maxBytes - kept);
          kept += slice.length;
          chunks.push(slice);
        });
        res.on('end', () => {
          clearTimeout(timer);
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) });
        });
        res.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      },
    );
    // `timeout` above is per-socket idleness; this one bounds the whole exchange.
    const timer = setTimeout(() => req.destroy(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs);
    req.on('timeout', () => req.destroy(new Error(`Timed out after ${timeoutMs}ms`)));
    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.end(payload);
  });
}
