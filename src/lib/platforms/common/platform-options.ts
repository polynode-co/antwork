import rules from './platform-rules.json';
import type { Platform } from './text-validations';

/**
 * The public API's `options`: the typed boundary over what
 * `ScheduledPost.platformMetadata` holds.
 *
 * Internally that field is keyed by account ID, with a different shape per
 * platform. A developer gets it keyed by platform (`options.youtube.title`) or
 * per post (`posts[].options`), checked against the same `postSettings` table
 * in `platform-rules.json` that the composer's settings panel and the MCP
 * tools read (`normalizePlatformOptions`; the mapper is `api-v1/options.ts`). There is no API-only table: a
 * setting the composer offers is a setting the API accepts, with the same
 * values and limits.
 *
 * **Unknown keys are refused.** Loosening a strict API later is easy;
 * tightening a permissive one breaks whoever relied on the permissiveness.
 *
 * TikTok's settings are the exception the table cannot express: TikTok
 * requires the user to choose them for each post as it is sent, against the
 * creator's live options, so they are not `options` here (refused with
 * `tiktok_settings_need_the_creator`, as on MCP's create_post). They travel
 * as `tiktokSettings` on a send, or in a sending `posts[]` entry, and are
 * checked by `src/lib/platforms/tiktok/post-settings.ts`.
 */

const PLATFORMS = Object.keys(rules.platforms) as Platform[];
const SETTING_FIELDS = rules.postSettings.fields as Record<string, Array<{ key: string }>>;

/**
 * The Pinterest board, a destination rather than a setting: on the API it
 * travels in `options.pinterest.boardId`; MCP takes it as its own
 * `pinterest_board_id` argument. Either way `validateBoardChoice` checks it
 * against the account's live boards before anything is written.
 */
export const API_BOARD_KEY = 'boardId';

/**
 * The Slack channel, a destination like the board: `options.slack.channel`
 * on the API (an id or `#name`), MCP's own `slack_channel` argument. Checked
 * against the channels the account's person is in (`slack-channel-input.ts`).
 */
export const API_SLACK_CHANNEL_KEY = 'channel';

/** Every platform Antwork publishes to is on the API. */
export function isPublicApiPlatform(platform: string): platform is Platform {
  return (PLATFORMS as string[]).includes(platform);
}

/** What `options.<platform>` accepts, in table order: the composer's settings, plus Pinterest's board and Slack's channel. */
export function apiOptionKeys(platform: Platform): string[] {
  const keys = (SETTING_FIELDS[platform] ?? []).map((f) => f.key);
  if (platform === 'pinterest') return [API_BOARD_KEY, ...keys];
  if (platform === 'slack') return [API_SLACK_CHANNEL_KEY, ...keys];
  return keys;
}
