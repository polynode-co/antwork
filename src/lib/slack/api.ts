/**
 * Slack's Web API and incoming webhooks: the only two ways Antwork talks to
 * Slack. Every call has a 10s timeout and throws `SlackError` with Slack's
 * own error code, which `deliver.ts` sorts into retry / give up / switch off.
 */

export class SlackError extends Error {
  constructor(
    message: string,
    readonly code = 'slack_error',
    /** Whether trying again later can help (rate limits, Slack's 5xx, timeouts). */
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'SlackError';
  }
}

export interface SlackAppConfig {
  clientId: string;
  clientSecret: string;
  signingSecret: string;
  /** `<APP_URL>/api/slack/oauth/callback`, also in the app's redirect URLs. */
  redirectUri: string;
}

/**
 * The Antwork Slack app, when this environment has one (terraform `slack_*`
 * variables). Null means only pasted webhooks can connect Slack here.
 */
export function slackAppConfig(): SlackAppConfig | null {
  const clientId = process.env.SLACK_CLIENT_ID;
  const clientSecret = process.env.SLACK_CLIENT_SECRET;
  const signingSecret = process.env.SLACK_SIGNING_SECRET;
  if (!clientId || !clientSecret || !signingSecret) return null;
  return { clientId, clientSecret, signingSecret, redirectUri: `${appUrl()}/api/slack/oauth/callback` };
}

export function appUrl(): string {
  return (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
}

const TIMEOUT_MS = 10_000;

type SlackJson = { ok: boolean; error?: string; [k: string]: unknown };

/**
 * Slack's read methods (users.info, …) ignore a JSON body and answer as if no
 * arguments were sent, so those go form-encoded; the write methods take JSON,
 * which nested blocks need. (Learned the hard way: every click
 * answered `user_not_found`.)
 */
const FORM_METHODS = new Set([
  'users.info',
  // Slack as a publishing platform (src/lib/platforms/slack/): the reads, and
  // the two upload calls, which take form fields (`files` as a JSON string).
  'auth.test',
  'users.conversations',
  'files.info',
  'chat.getPermalink',
  'files.getUploadURLExternal',
  'files.completeUploadExternal',
]);

export async function slackApi<T extends SlackJson>(
  method: string,
  token: string,
  body: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<T> {
  const form = FORM_METHODS.has(method);
  let res: Response;
  try {
    res = await fetchFn(`https://slack.com/api/${method}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        ...(form ? {} : { 'content-type': 'application/json; charset=utf-8' }),
      },
      body: form ? new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)])) : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // error-reporting: log-only — Slack's network: rethrown as a retryable SlackError for the caller.
    throw new SlackError(describeFetchError(err), 'network', true);
  }
  if (res.status === 429 || res.status >= 500) {
    throw new SlackError(`Slack answered HTTP ${res.status}`, res.status === 429 ? 'ratelimited' : `http_${res.status}`, true);
  }
  const json = (await res
    .json()
    // error-reporting: log-only — a non-JSON answer becomes the error below.
    .catch(() => ({ ok: false, error: `http_${res.status}` }))) as T;
  if (!json.ok) {
    const code = json.error ?? 'slack_error';
    throw new SlackError(`Slack answered ${code}`, code, code === 'ratelimited' || code === 'internal_error');
  }
  return json;
}

const WEBHOOK_URL = /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[A-Za-z0-9/_-]+$/;

export function isSlackWebhookUrl(url: string): boolean {
  return WEBHOOK_URL.test(url.trim());
}

/** POST to an incoming webhook. Only ever to hooks.slack.com (checked on save and here). */
export async function postWebhook(
  url: string,
  payload: { text: string; blocks?: unknown[] },
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  if (!isSlackWebhookUrl(url)) throw new SlackError('Not a Slack incoming webhook URL', 'bad_webhook');
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // error-reporting: log-only — Slack's network: rethrown as a retryable SlackError for the caller.
    throw new SlackError(describeFetchError(err), 'network', true);
  }
  if (res.ok) return;
  const text = (await res
    .text()
    // error-reporting: log-only — an unreadable body; the status alone is the error.
    .catch(() => '')).slice(0, 200);
  // A removed webhook answers 403/404 with `no_service`, `channel_is_archived`, …
  const code = text && /^[a-z_]+$/.test(text) ? text : `http_${res.status}`;
  throw new SlackError(`Slack answered HTTP ${res.status}${text ? `: ${text}` : ''}`, code, res.status === 429 || res.status >= 500);
}

/** A `response_url` Slack sent, parsed: https on hooks.slack.com, default port, or null. */
export function slackResponseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname !== 'hooks.slack.com' || url.port !== '' || url.username || url.password) return null;
    return url.href;
  } catch {
    // error-reporting: log-only — a response_url that will not parse is not Slack's.
    return null;
  }
}

/** Answer a click or a command later, through the `response_url` Slack gave with it. */
export async function respondTo(responseUrl: string | undefined, body: Record<string, unknown>, fetchFn: typeof fetch = fetch): Promise<void> {
  const url = slackResponseUrl(responseUrl);
  if (!url) return;
  await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {
    // error-reporting: log-only — the click's outcome is already written; only Slack's echo of it was lost.
  });
}

export interface InstallResult {
  accessToken: string;
  teamId: string | null;
  teamName: string | null;
  channelId: string | null;
  channelName: string | null;
}

/** Trade the install's `code` for a bot token and the channel picked on Slack's page. */
export async function exchangeInstallCode(config: SlackAppConfig, code: string, fetchFn: typeof fetch = fetch): Promise<InstallResult> {
  let res: Response;
  try {
    res = await fetchFn('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // error-reporting: log-only — Slack's network; the callback shows the error and the user retries.
    throw new SlackError(describeFetchError(err), 'network', true);
  }
  const json = (await res
    .json()
    // error-reporting: log-only — a non-JSON answer becomes the error below.
    .catch(() => ({ ok: false }))) as SlackJson & {
    access_token?: string;
    team?: { id?: string; name?: string };
    incoming_webhook?: { channel?: string; channel_id?: string };
  };
  if (!json.ok || !json.access_token) {
    throw new SlackError(`Slack did not finish the install (${json.error ?? 'no token'})`, json.error ?? 'oauth_failed');
  }
  return {
    accessToken: json.access_token,
    teamId: json.team?.id ?? null,
    teamName: json.team?.name ?? null,
    channelId: json.incoming_webhook?.channel_id ?? null,
    channelName: json.incoming_webhook?.channel?.replace(/^#/, '') ?? null,
  };
}

export interface UserTokenResult {
  /** The person's own token (`xoxp-…`): what it posts appears as them. */
  accessToken: string;
  userId: string;
  scope: string;
  teamId: string | null;
  teamName: string | null;
}

/**
 * Trade a `user_scope` consent's `code` for the person's user token
 * (`authed_user.access_token` in `oauth.v2.access`). The redirect URI is the
 * one the consent was started with, which is not the notifications install's.
 */
export async function exchangeUserCode(
  config: SlackAppConfig,
  code: string,
  redirectUri: string,
  fetchFn: typeof fetch = fetch,
): Promise<UserTokenResult> {
  let res: Response;
  try {
    res = await fetchFn('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // error-reporting: log-only — Slack's network; rethrown for the callback, which records the failed connect.
    throw new SlackError(describeFetchError(err), 'network', true);
  }
  const json = (await res
    .json()
    // error-reporting: log-only — a non-JSON answer becomes the error below.
    .catch(() => ({ ok: false }))) as SlackJson & {
    team?: { id?: string; name?: string };
    authed_user?: { id?: string; scope?: string; access_token?: string; token_type?: string };
  };
  const user = json.authed_user;
  if (!json.ok || !user?.access_token || !user.id) {
    throw new SlackError(`Slack did not finish the sign-in (${json.error ?? 'no user token'})`, json.error ?? 'oauth_failed');
  }
  return {
    accessToken: user.access_token,
    userId: user.id,
    scope: user.scope ?? '',
    teamId: json.team?.id ?? null,
    teamName: json.team?.name ?? null,
  };
}

export function describeFetchError(err: unknown): string {
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) return 'Slack did not answer within 10s';
  return err instanceof Error ? err.message : String(err);
}
