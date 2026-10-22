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
