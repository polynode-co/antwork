import { isNetworkFailure } from './media-file-failure';

/**
 * What lies under a publish that failed with no HTTP answer (#3617).
 *
 * undici reports every such failure as `TypeError: fetch failed` and puts what
 * happened in `cause`: a `ConnectTimeoutError` (`UND_ERR_CONNECT_TIMEOUT`,
 * whose message lists the addresses it tried), an `AggregateError` of
 * `ETIMEDOUT` from `net.connect` trying a host's addresses in turn (#3506), a
 * DNS failure (`ENOTFOUND`, with `hostname`), a reset (`ECONNRESET`) or a
 * socket closed mid-answer (`UND_ERR_SOCKET`). `post_publish_failed` kept only
 * the outer `fetch failed`, so a run of them could not say whether they were
 * #3506's start-up connect failures or something else.
 *
 * These go on the failure's log line and event:
 *   - `network_cause_code`: the first error code under the failure;
 *   - `network_cause_address`: the host or the addresses it tried;
 *   - `network_cause_message`: the first message under `fetch failed`;
 *   - `instance_uptime_s`: how long this server process had been running,
 *     which tells a failure on a newly started instance from any other.
 */
export interface NetworkCauseFields {
  network_cause_code: string | null;
  network_cause_address: string | null;
  network_cause_message: string | null;
  instance_uptime_s: number;
}

type ErrorLike = {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  cause?: unknown;
  errors?: unknown;
  hostname?: unknown;
  address?: unknown;
  port?: unknown;
};

const MAX_DEPTH = 5;
const CLIP = 160;

/** The error, then its causes and an `AggregateError`'s members, breadth first. */
function underlying(error: unknown): ErrorLike[] {
  const found: ErrorLike[] = [];
  let level: unknown[] = [error];
  for (let depth = 0; depth <= MAX_DEPTH && level.length > 0; depth++) {
    const next: unknown[] = [];
    for (const item of level) {
      if (!item || typeof item !== 'object' || found.includes(item as ErrorLike)) continue;
      const e = item as ErrorLike;
      found.push(e);
      if (e.cause !== undefined) next.push(e.cause);
      if (Array.isArray(e.errors)) next.push(...e.errors);
    }
    level = next;
  }
  return found;
}

/** `attempted address(es): …` in undici's connect timeout message. */
function attemptedAddresses(message: string): string | null {
  return /attempted address(?:es)?: (.+?),\s*timeout:/i.exec(message)?.[1] ?? null;
}

function clip(text: string): string {
  return text.length > CLIP ? text.slice(0, CLIP) : text;
}

/**
 * The fields above for a network failure, or `{}` for any other error, so a
 * refusal's event carries none of them.
 */
export function networkCauseFields(error: unknown): NetworkCauseFields | Record<string, never> {
  if (!isNetworkFailure(error)) return {};
  const chain = underlying(error);

  const code = chain.map((e) => e.code).find((c): c is string => typeof c === 'string' && c.length > 0) ?? null;

  const messages = chain
    .map((e) => (typeof e.message === 'string' ? e.message.trim() : ''))
    .filter(Boolean);
  const hostname = chain.map((e) => e.hostname).find((h): h is string => typeof h === 'string' && h.length > 0);
  const attempted = messages.map(attemptedAddresses).find((a): a is string => a !== null);
  const sockets = [
    ...new Set(
      chain
        .filter((e) => typeof e.address === 'string' && e.address.length > 0)
        .map((e) => (typeof e.port === 'number' ? `${e.address}:${e.port}` : String(e.address)))
    ),
  ];
  const address = hostname ?? attempted ?? (sockets.length > 0 ? sockets.join(', ') : null);

  // The outer `fetch failed`, or a wrapper that repeats it, says nothing new.
  const message = messages.slice(1).find((m) => !/^(?:.*: )?fetch failed$/i.test(m)) ?? null;

  return {
    network_cause_code: code,
    network_cause_address: address ? clip(address) : null,
    network_cause_message: message ? clip(message) : null,
    instance_uptime_s: Math.round(process.uptime()),
  };
}
