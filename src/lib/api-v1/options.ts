import type { Platform } from '@/lib/platforms/common/text-validations';
import { API_BOARD_KEY, API_SLACK_CHANNEL_KEY, isPublicApiPlatform } from '@/lib/platforms/common/platform-options';
import { normalizePlatformOptions } from '@/lib/posts/draft-input';

/**
 * `POST /api/v1/posts`' top-level `options`, keyed by platform, mapped onto
 * `platformMetadata` keyed by account. The rules are `normalizePlatformOptions`
 * (the `postSettings` table), the one the MCP tools use; this only adds the
 * fan-out and a `param` per problem. Kept apart from `platform-options.ts`,
 * which the public docs pages import, because the normalizer lives beside the
 * server-only draft helpers.
 */

interface OptionError {
  /** Dotted path into the request body, for the error envelope's `param`. */
  param: string;
  message: string;
  /** Set when the refusal has a code of its own (TikTok); otherwise `invalid_option`. */
  code?: string;
}

export interface MappedPlatformOptions {
  /**
   * Keyed by ACCOUNT ID, because that is what every publisher reads. The
   * request keys by platform, since a caller thinks "this YouTube video is
   * unlisted", not "account acc_123's video is unlisted".
   */
  platformMetadata: Record<string, Record<string, unknown>>;
  errors: OptionError[];
}

/**
 * Validate `options` (keyed by platform) against the targets it will be
 * applied to, and fan each platform's settings out onto every account of that
 * platform. Every problem is reported, each with its own `param`.
 */
export function mapPlatformOptions(
  options: unknown,
  targets: ReadonlyArray<{ accountId: string | null; platform: Platform | null }>,
): MappedPlatformOptions {
  const platformMetadata: Record<string, Record<string, unknown>> = {};
  const errors: OptionError[] = [];

  if (options === undefined || options === null) return { platformMetadata, errors };

  if (typeof options !== 'object' || Array.isArray(options)) {
    return { platformMetadata, errors: [{ param: 'options', message: 'must be an object keyed by platform' }] };
  }

  const targetedPlatforms = new Set(targets.map(t => t.platform).filter((p): p is Platform => !!p));

  for (const [platform, raw] of Object.entries(options as Record<string, unknown>)) {
    if (!isPublicApiPlatform(platform)) {
      errors.push({ param: `options.${platform}`, message: `\`${platform}\` is not a platform` });
      continue;
    }

    // Options for a platform nobody in this request posts to are almost always
    // a mistake — a leftover key, or the wrong account list. Silently ignoring
    // them means the setting the caller asked for never happens and nothing
    // says so.
    if (!targetedPlatforms.has(platform)) {
      errors.push({
        param: `options.${platform}`,
        message: `no ${platform} account is targeted by this request`,
      });
      continue;
    }

    const normalized = normalizePlatformOptions(platform, raw, { caller: 'api' });
    if ('error' in normalized) {
      // All or nothing per platform: applying the half that parsed would post
      // with settings the caller did not ask for.
      const problems = (normalized.problems as Array<{ field: string | null; message: string }> | undefined) ?? [
        { field: null, message: String(normalized.message ?? normalized.error) },
      ];
      const code = normalized.error === 'invalid_option' ? undefined : String(normalized.error);
      for (const problem of problems) {
        errors.push({
          param: problem.field ? `options.${platform}.${problem.field}` : `options.${platform}`,
          message: problem.message,
          ...(code ? { code } : {}),
        });
      }
      continue;
    }

    const accepted: Record<string, unknown> = Object.fromEntries(
      Object.entries(normalized.patch).filter(([, v]) => v !== null && v !== undefined),
    );
    if (normalized.boardId) accepted[API_BOARD_KEY] = normalized.boardId;
    // Resolved per account by the route (an id or #name differs per Slack workspace).
    if (normalized.channel) accepted[API_SLACK_CHANNEL_KEY] = normalized.channel;
    if (Object.keys(accepted).length === 0) continue;

    for (const target of targets) {
      if (target.platform !== platform || !target.accountId) continue;
      platformMetadata[target.accountId] = { ...(platformMetadata[target.accountId] ?? {}), ...accepted };
    }
  }

  return { platformMetadata, errors };
}
