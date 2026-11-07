import { ssrfSafePost, SsrfError } from '@/lib/ssrf-safe-fetch';

/**
 * Start a Claude routine through its API trigger.
 *
 * Anthropic's endpoint (https://platform.claude.com/docs/en/api/claude-code/routines-fire)
 * is EXPERIMENTAL: its request and response shape, rate limits and token rules
 * may change. Everything that knows about it is in this file, so a change is
 * one edit and one test.
 *
 *   POST {fireUrl}  Authorization: Bearer sk-ant-oat01-…  anthropic-version
 *   body {text}  →  200 {type: "routine_fire", claude_code_session_id, claude_code_session_url}
 *
 * It has NO idempotency key: every 200 is a new Claude session. The caller
 * (`fire.ts`) claims the due time before calling, and never calls again for a
 * due time that got a 200.
 */

export const ANTHROPIC_VERSION = '2026-10-21';

export type ClaudeFireResult =
  | { ok: true; sessionId: string | null; sessionUrl: string | null }
  /** Retry later: rate limit, overload, a server or network error. */
  | { ok: false; retry: true; reason: 'rate_limited' | 'unavailable' | 'network'; status?: number }
  /** Will not work until the user changes something in Claude. */
  | { ok: false; retry: false; reason: 'token_invalid' | 'routine_paused_or_bad_request' | 'no_access' | 'routine_not_found' | 'unexpected'; status?: number };

/** The text Claude's run starts with: what to do, in the routine's own words left to Antwork. */
export function claudeFireText(routine: { id: string; name: string }): string {
  return [
    `Antwork routine "${routine.name}" (${routine.id}) is due now.`,
    `Call Antwork's get_post_context with routine_id="${routine.id}", then follow routine.instructions exactly,`,
    `and pass routine_id="${routine.id}" to every create_post, schedule_post and publish_post.`,
    "Don't ask anything; if something blocks a post, skip it and say why at the end.",
  ].join(' ');
}

export async function fireClaudeRoutine(input: { fireUrl: string; token: string; text: string }): Promise<ClaudeFireResult> {
  let res: { status: number; body: Buffer };
  try {
    res = await ssrfSafePost(input.fireUrl, JSON.stringify({ text: input.text }), {
      headers: { Authorization: `Bearer ${input.token}`, 'anthropic-version': ANTHROPIC_VERSION },
      timeoutMs: 15_000,
    });
  } catch (error) {
    // error-reporting: log-only — a refused URL cannot happen (the URL is pinned
    // to api.anthropic.com at save); a network error is retried by the caller.
    if (error instanceof SsrfError) return { ok: false, retry: false, reason: 'unexpected' };
    return { ok: false, retry: true, reason: 'network' };
  }

  if (res.status >= 200 && res.status < 300) {
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(res.body.toString('utf8')) as Record<string, unknown>;
    } catch {
      // error-reporting: log-only — the session started (2xx); only its link is unknown.
    }
    const sessionUrl = typeof body.claude_code_session_url === 'string' && body.claude_code_session_url.startsWith('https://claude.ai/')
      ? body.claude_code_session_url
      : null;
    const sessionId = typeof body.claude_code_session_id === 'string' ? body.claude_code_session_id : null;
    return { ok: true, sessionId, sessionUrl };
  }
  const status = res.status;
  if (status === 401) return { ok: false, retry: false, reason: 'token_invalid', status };
  if (status === 403) return { ok: false, retry: false, reason: 'no_access', status };
  if (status === 404) return { ok: false, retry: false, reason: 'routine_not_found', status };
  if (status === 400) return { ok: false, retry: false, reason: 'routine_paused_or_bad_request', status };
  // `Retry-After` is not read (the sink returns no headers): the queue's own
  // backoff waits, and the fire gives up at the end of the run's grace window.
  if (status === 429) return { ok: false, retry: true, reason: 'rate_limited', status };
  if (status >= 500) return { ok: false, retry: true, reason: 'unavailable', status };
  return { ok: false, retry: false, reason: 'unexpected', status };
}
