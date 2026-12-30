import { URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS } from '@/lib/api-v1/constants';
import { ingestFailureAnswer } from '@/lib/api-v1/ingest-errors';
import { findRecentIngest, ingestUrl, type IngestedMedia } from '@/lib/media/ingest-url';
import { rateLimit, releaseRateLimit } from '@/lib/rate-limit';

/**
 * `POST /api/v1/media {urls: [...]}`: several links, fetched in order. MCP
 * `add_media(urls=[...])` (`_add_from_urls` in the agent), link for link:
 *
 * - each link is fetched as `{url}` fetches one: `ingestUrl`, its 24-hour
 *   reuse, its refusals, the per-key URL limit taken before the fetch and
 *   given back once it stored a file, so only fetches that store nothing count;
 * - a key out of URL fetches still gets a file this workspace stored from that
 *   link in the last 24 hours (`findRecentIngest`), as the agent's
 *   `reuse_only` read does, and is refused for the rest;
 * - after a host answers 401/403, the call's other links on that host are not
 *   fetched (a file stored from them in the last 24 hours is still reused), so
 *   one blocking host costs one slot, not ten.
 *
 * The route attaches the files only when every link stored one: a carousel
 * missing a slide is wrong in a way the user sees only once it is live.
 */

/** Links one call fetches: a carousel's worth, the agent's `_MAX_URLS`. */
export const MAX_INGEST_URLS = 10;

export type UrlResult =
  | { sourceUrl: string; status: 'stored'; media: IngestedMedia; reused: boolean }
  | {
      sourceUrl: string;
      status: 'failed';
      /** The HTTP status this link would answer alone: 400, 402, 429 or 500. */
      httpStatus: 400 | 402 | 429 | 500;
      code: string;
      message: string;
      /** The host's own status, with `remote_http_error`. */
      remoteStatus?: number;
      /** Not fetched: its host refused an earlier link in this call. */
      skipped?: true;
    };

function hostOf(link: string): string | null {
  try {
    return new URL(link).hostname.toLowerCase() || null;
  } catch {
    // error-reporting: log-only — not a URL; `ingestUrl` answers it as `blocked_url`.
    return null;
  }
}

const hostRefused = (r: UrlResult) =>
  r.status === 'failed' && r.code === 'remote_http_error' && (r.remoteStatus === 401 || r.remoteStatus === 403);

/** `urls` trimmed and deduplicated in order, as the agent reads them. */
export function wantedUrls(urls: unknown[]): string[] {
  return [...new Set(urls.filter((u): u is string => typeof u === 'string').map((u) => u.trim()).filter(Boolean))];
}

export async function ingestUrlList(input: {
  workspaceId: string;
  userId: string;
  urls: string[];
  /** The per-key URL limit's key, shared with `{url}`. */
  limitKey: string;
}): Promise<UrlResult[]> {
  const { workspaceId, userId, limitKey } = input;
  const results: UrlResult[] = [];
  const refusedHosts = new Map<string, number | undefined>();
  const reused = async (sourceUrl: string): Promise<UrlResult | null> => {
    const media = await findRecentIngest(workspaceId, sourceUrl);
    return media ? { sourceUrl, status: 'stored', media, reused: true } : null;
  };

  for (const sourceUrl of input.urls) {
    const host = hostOf(sourceUrl);
    if (host && refusedHosts.has(host)) {
      const remoteStatus = refusedHosts.get(host);
      results.push(
        (await reused(sourceUrl)) ?? {
          sourceUrl,
          status: 'failed',
          httpStatus: 400,
          code: 'remote_http_error',
          message: `Not fetched: ${host} refused another link in this call (HTTP ${remoteStatus ?? '?'}). It blocks automated downloads, so send this file with \`upload\` instead.`,
          ...(remoteStatus ? { remoteStatus } : {}),
          skipped: true,
        },
      );
      continue;
    }

    // Counted before the fetch, so parallel calls cannot all pass an empty count.
    const limited = rateLimit(limitKey, URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS);
    if (!limited.allowed) {
      // A refused call is not a fetch: give its count back, then answer from
      // the last 24 hours if this link stored a file then.
      releaseRateLimit(limitKey);
      results.push(
        (await reused(sourceUrl)) ?? {
          sourceUrl,
          status: 'failed',
          httpStatus: 429,
          code: 'url_ingest_rate_limited',
          message: `Too many URL uploads with this key: at most ${URL_INGEST_PER_WINDOW} that could not be stored per 10 minutes (a link that stores a file does not count). Retry in ${limited.retryAfterSeconds}s.`,
        },
      );
      continue;
    }

    const outcome = await ingestUrl({ workspaceId, userId, sourceUrl, savedVia: 'api' });
    if (outcome.ok) {
      releaseRateLimit(limitKey);
      results.push({ sourceUrl, status: 'stored', media: outcome.media, reused: outcome.reused });
      continue;
    }
    // error-reporting: log-only — the caller's link (a store failure was reported inside `ingestUrl`).
    const answer = ingestFailureAnswer(outcome.failure);
    const row: UrlResult = {
      sourceUrl,
      status: 'failed',
      httpStatus: answer.status,
      code: answer.code,
      message: answer.message,
      ...(outcome.failure.code === 'remote_http_error' && outcome.failure.status ? { remoteStatus: outcome.failure.status } : {}),
    };
    if (host && hostRefused(row)) refusedHosts.set(host, row.status === 'failed' ? row.remoteStatus : undefined);
    results.push(row);
  }
  return results;
}
