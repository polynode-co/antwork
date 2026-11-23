import rules from '../common/platform-rules.json';

/**
 * Who can reply to a Threads post: Threads' `reply_control`, set on the post's
 * container when it is published (`POST /me/threads`). Threads has no call to
 * change it afterwards, so it is a post setting like the first comment:
 * `platformMetadata[accountId].replyControl`, the `replyControl` field of
 * `postSettings` (`platform-rules.json`), which the composer, MCP's
 * `platform_options` and the API's `options` all set.
 *
 * Absent means `everyone`, what every Threads post got before this setting.
 *
 * Client-safe: no platform calls.
 */

type EnumField = { key: string; options?: Array<{ value: string }> };

export const REPLY_CONTROL_KEY = 'replyControl';

export const THREADS_REPLY_CONTROLS: readonly string[] =
  ((rules.postSettings.fields as Record<string, EnumField[]>).threads ?? [])
    .find((f) => f.key === REPLY_CONTROL_KEY)
    ?.options?.map((o) => o.value) ?? [];

export type ThreadsReplyControl = (typeof THREADS_REPLY_CONTROLS)[number];

export function isThreadsReplyControl(value: unknown): value is ThreadsReplyControl {
  return typeof value === 'string' && THREADS_REPLY_CONTROLS.includes(value);
}

/** This account's setting, or undefined for the default (`everyone`). */
export function replyControlFor(platformMetadata: unknown, accountId: string | null | undefined): ThreadsReplyControl | undefined {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return undefined;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return undefined;
  const value = (entry as Record<string, unknown>)[REPLY_CONTROL_KEY];
  return isThreadsReplyControl(value) && value !== 'everyone' ? value : undefined;
}
