import http from 'node:http';
import https from 'node:https';

/**
 * A `fetch` that only ever speaks HTTP/1.1.
 *
 * Node 26's `fetch` (undici 8) offers HTTP/2 to every TLS server, and Google
 * takes it. Parallel YouTube uploads then share one connection, and Google
 * closes it under load with `NGHTTP2_ENHANCE_YOUR_CALM`: every request in
 * flight on it fails at once as `fetch failed` (#3461, first seen the day the
 * image moved to Node 26 in #3351). Until then every upload went over HTTP/1.1,
 * one connection per request, and none of them failed this way.
 *
 * `node:https` never negotiates HTTP/2, so this keeps the transport the
 * uploads ran on for months without pinning a second copy of undici. It covers
 * what the upload path sends (a method, string headers, a string or byte body)
 * and answers a real `Response`, so callers read it exactly as they read
 * `fetch`'s.
 */

export interface Http1RequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  /** Idle socket time before the request is abandoned. Undici's default is 5 minutes. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

// Kept alive so the chunks of one upload reuse a connection, the way undici's
// HTTP/1.1 pool did; parallel uploads each get their own socket.
const httpsAgent = new https.Agent({ keepAlive: true });
const httpAgent = new http.Agent({ keepAlive: true });

/** Statuses whose response has no body; `new Response` refuses one for them. */
const NULL_BODY_STATUS = new Set([101, 204, 205, 304]);

export function http1Fetch(url: string, init: Http1RequestInit = {}): Promise<Response> {
  const target = new URL(url);
  const secure = target.protocol === 'https:';
  const transport = secure ? https : http;

  return new Promise<Response>((resolve, reject) => {
    // Same shape as `fetch`'s own transport failure, so the publish route's
    // classifier still files a reset as transient (`fetch failed`).
    const fail = (cause: unknown) => reject(Object.assign(new TypeError('fetch failed'), { cause }));

    const req = transport.request(
      target,
      {
        method: init.method ?? 'GET',
        headers: init.headers,
        agent: secure ? httpsAgent : httpAgent,
      },
      (res) => {
        const parts: Buffer[] = [];
        res.on('data', (part: Buffer) => parts.push(part));
        res.on('error', fail);
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          const headers = new Headers();
          for (const [name, value] of Object.entries(res.headers)) {
            if (value === undefined) continue;
            for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one);
          }
          try {
            resolve(
              new Response(NULL_BODY_STATUS.has(status) ? null : Buffer.concat(parts), {
                status,
                statusText: res.statusMessage,
                headers,
              })
            );
          } catch (error) {
            // error-reporting: log-only — a status `Response` cannot carry is a
            // transport failure, and is rejected to the caller as one
            fail(error);
          }
        });
      }
    );

    req.setTimeout(init.timeoutMs ?? DEFAULT_TIMEOUT_MS, () => {
      req.destroy(new Error(`No response from ${target.host} within ${init.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`));
    });
    req.on('error', fail);
    req.end(init.body);
  });
}
