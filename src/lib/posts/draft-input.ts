/**
 * What an MCP draft is made of, checked and filled in before it is written.
 *
 * The agent's `create_post` (one draft, `variants` or `posts`) hands Next.js the model's
 * arguments as given; this turns them into what a post document stores and
 * refuses what it cannot store. Each step is a port of the Python the tools
 * run today (agent-service `server.py::_draft_one_post` and the modules it
 * calls), so the drafts route answers as the tools did:
 *
 * - hashtags fold into the text: `foldHashtagsForPlatform` (`fold-hashtags.ts`);
 * - `platform_options`: `normalizePlatformOptions` / `describePlatformOptions`
 *   (`platform_options.py`, its field table now `postSettings` in `platform-rules.json`);
 * - `user_tags`: `resolveUserTags` (`linkedin_mentions.py`), LinkedIn company
 *   tags through the composer's `findLinkedInCompany`, Instagram tags checked;
 * - remembered settings: `applyPostDefaults` (`post_defaults.py`), the
 *   composer's `pickPostDefaults` plus a live check of a remembered board;
 * - Pinterest boards: `validateBoardChoice` / `draftBoardNotice`
 *   (`pinterest_boards.py`), one boards lookup per account per request;
 * - library-only media: `assertLibraryMedia` (`_media_outside_workspace`).
 *
 * Refusals keep the Python's payloads, codes and sentences: they reach the
 * model as tool results.
 */

import { threadPartsProblem, threadPartsProblemMessage } from '@/lib/platforms/common/thread-chain';
import rules from '@/lib/platforms/common/platform-rules.json';
import { reportServerError } from '@/lib/server-error-reporting';
import { pickPostDefaults } from '@/lib/platforms/post-defaults';
import { findLinkedInCompany } from '@/lib/platforms/linkedin/companies';
import { ensureValidToken } from '@/lib/platforms/common/token-utils';
import { refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import {
  createPinterestBoard,
  listPinterestBoards,
  PinterestBoardCreateError,
  pinterestBoardsLookupFailure,
} from '@/lib/platforms/pinterest/boards';
import type { SocialAccount, UserTag } from '@/types/database';
import { API_BOARD_KEY, API_SLACK_CHANNEL_KEY } from '@/lib/platforms/common/platform-options';
import { mediaOutsideWorkspace, notInLibraryMessage } from './attach-media';
import { boardInstruction } from './mcp-hints';
import { pyStrip } from './post-readiness';
import { normalizeTagList, youtubeTagsProblem } from '@/lib/platforms/youtube/tags';
import { isLanguageCode, normalizeCaptions } from '@/lib/platforms/youtube/captions';
import { normalizeTopicTag, TOPIC_TAG_MAX, topicTagProblem } from '@/lib/platforms/threads/topic-tag';
import { normalizeCollaborators } from '@/lib/platforms/instagram/collaborators';
import { isInstagramPeopleTag } from '@/lib/platforms/instagram/user-tags';

type Json = Record<string, unknown>;

/** A refusal for one draft, as the tool returns it: `error` is a code or a sentence. */
export type DraftRefusal = { error: string; message?: string } & Json;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Python's `repr()` of a str / None / number, for the sentences that quote one. */
function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value !== 'string') return String(value);
  const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
  const body = value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .split(quote)
    .join(`\\${quote}`);
  return `${quote}${body}${quote}`;
}

/** Length in code points, as Python's `len()`. */
const codePoints = (text: string) => Array.from(text).length;

// ---------------------------------------------------------------------------
// The account a draft goes to
// ---------------------------------------------------------------------------

/** A `social_accounts` doc as read, with its id. */
export type DraftAccount = Json & { id: string };

/** The account doc as the platform helpers take it: `expiresAt` a Date. */
export function asSocialAccount(account: DraftAccount): SocialAccount {
  const expiresAt = account.expiresAt as { toDate?: () => Date } | undefined;
  return { ...account, expiresAt: expiresAt?.toDate?.() ?? account.expiresAt } as unknown as SocialAccount;
}

/**
 * State one drafts request shares across its drafts: the boards of each
 * Pinterest account, looked up once. Ten Pinterest variants on one account
 * are one Pinterest call, not twenty.
 */
export interface DraftContext {
  workspaceId: string;
  boards: Map<string, Promise<BoardsInfo>>;
}

export function createDraftContext(workspaceId: string): DraftContext {
  return { workspaceId, boards: new Map() };
}

// ---------------------------------------------------------------------------
// platform_options
// ---------------------------------------------------------------------------

interface SettingField {
  key: string;
  label: string;
  type: 'enum' | 'bool' | 'text' | 'url' | 'tags' | 'thread' | 'captions' | 'usernames';
  options?: Array<{ value: string; label: string }>;
  default?: unknown;
  maxLength?: number;
  /** For `text`: a shape the value must have (`language`: a BCP-47 code; `topicTag`: a Threads topic). */
  format?: 'language' | 'topicTag';
  /** For `thread`: the most further parts. For `usernames`: the most names (Instagram collaborators). */
  maxItems?: number;
  placeholder?: string;
}

const POST_SETTINGS = rules.postSettings as unknown as {
  fields: Record<string, SettingField[]>;
  actionKeys: Record<string, string[]>;
};

/** `newBoardName`: an action (create a board), not a stored setting. */
export const NEW_BOARD_KEY = 'newBoardName';

/** The settings a platform offers, for the `platformOptions` block. Empty when there are none. */
export function platformSettingFields(platform: string | null | undefined): SettingField[] {
  return POST_SETTINGS.fields[(platform || '').toLowerCase()] ?? [];
}

/** The `platformOptions` block on post results. Null when the platform has no settings (TikTok always has one). */
export function describePlatformOptions(post: {
  platform?: string | null;
  accountId?: string | null;
  platformMetadata?: unknown;
}): { platform: string; fields: SettingField[]; values: Json } | null {
  const platform = (post.platform || '').toLowerCase();
  const fields = platformSettingFields(platform);
  if (!fields.length && platform !== 'tiktok') return null;
  const metadata = isObject(post.platformMetadata) ? post.platformMetadata : {};
  const values = metadata[post.accountId || ''];
  return { platform, fields, values: isObject(values) ? summarizeCaptions({ ...values }) : {} };
}

/** Caption tracks as {language, name, bytes}: the file text is not repeated on every post read. */
function summarizeCaptions(values: Json): Json {
  if (!Array.isArray(values.captions)) return values;
  values.captions = values.captions.filter(isObject).map((c) => ({
    language: c.language,
    ...(c.name ? { name: c.name } : {}),
    bytes: typeof c.srt === 'string' ? new TextEncoder().encode(c.srt).length : 0,
  }));
  return values;
}

/** `urlparse(text)` as far as the link check reads it: scheme and hostname. */
function parseSchemeAndHost(text: string): { scheme: string; hostname: string } {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):([\s\S]*)$/.exec(text);
  if (!match) return { scheme: '', hostname: '' };
  const rest = match[2];
  if (!rest.startsWith('//')) return { scheme: match[1].toLowerCase(), hostname: '' };
  const netloc = rest.slice(2).split(/[/?#]/, 1)[0];
  const hostPort = netloc.slice(netloc.lastIndexOf('@') + 1);
  const hostname = hostPort.startsWith('[')
    ? hostPort.slice(1, hostPort.indexOf(']') === -1 ? undefined : hostPort.indexOf(']'))
    : hostPort.split(':', 1)[0];
  return { scheme: match[1].toLowerCase(), hostname: hostname.toLowerCase() };
}

/**
 * Words agents use for an enum value that has another name here. An Instagram
 * "reel" is a `timeline` post with a video (`instagram/publisher.ts` sends it
 * as REELS), so "reel" meant `timeline` every time it was refused. An alias
 * applies only where the platform has no option of that name: Facebook's
 * `reel` is its own publish type (#3217).
 */
const ENUM_ALIASES: Record<string, Record<string, string>> = {
  publishType: { reel: 'timeline', reels: 'reel', feed: 'timeline', post: 'timeline', stories: 'story' },
};

/** Where the alias names no option on this platform: Instagram has no `reel`, so "reels" is its `timeline`. */
const ALIAS_FALLBACK: Record<string, string> = { reel: 'timeline' };

/** An enum value in any case ("Story"), or one of its aliases, as the option it names. */
function resolveAlias(field: SettingField, value: unknown): unknown {
  if (field.type !== 'enum' || typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  const options = field.options ?? [];
  if (options.some((o) => o.value === key)) return key;
  const alias = ENUM_ALIASES[field.key]?.[key];
  if (!alias) return value;
  return options.some((o) => o.value === alias) ? alias : (ALIAS_FALLBACK[alias] ?? alias);
}

/** A thread's further parts as given: a list of strings, trimmed, blanks dropped. Null when not a list of strings. */
function normalizeThreadParts(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((p) => typeof p === 'string')) return null;
  return (value as string[]).map((p) => pyStrip(p)).filter(Boolean);
}

/**
 * A setting's refusal: the sentence, and for a length, thread or caption
 * refusal the machine code the agent's answer carries beside it, so the MCP analytics
 * (`agent-service/app/analytics/mcp_results.py`) score it as the product
 * working rather than as a defect (#3326). The API keeps `invalid_option`.
 */
interface SettingProblem {
  message: string;
  code?: 'over_character_limit' | 'invalid_thread' | 'invalid_arguments';
}

const overLimit = (message: string): SettingProblem => ({ message, code: 'over_character_limit' });

function checkSetting(field: SettingField, value: unknown, platform = ''): SettingProblem | null {
  const problem = checkSettingProblem(field, value, platform);
  return typeof problem === 'string' ? { message: problem } : problem;
}

function checkSettingProblem(field: SettingField, value: unknown, platform: string): SettingProblem | string | null {
  const { key } = field;
  switch (field.type) {
    case 'usernames': {
      // Instagram collaborators: up to 3 usernames (`instagram/collaborators.ts`).
      const result = normalizeCollaborators(value, key);
      return 'problem' in result ? result.problem : null;
    }
    case 'captions': {
      // YouTube caption tracks: [{language, name?, srt}], the file's text inline.
      const result = normalizeCaptions(value);
      if (!('problem' in result)) return null;
      return { message: result.problem.replace(/^captions/, key), code: 'invalid_arguments' };
    }
    case 'thread': {
      const parts = normalizeThreadParts(value);
      if (!parts) return `${key} must be a list of strings: the replies after the post, in order.`;
      const problem = threadPartsProblem(platform, parts);
      if (!problem) return null;
      return {
        message: threadPartsProblemMessage(platform, problem).replace(/, then schedule it again\.$/, '.'),
        code: 'invalid_thread',
      };
    }
    case 'tags': {
      const tags = normalizeTagList(value);
      if (!tags) return `${key} must be a list of strings.`;
      const problem = youtubeTagsProblem(tags, field.maxLength ?? Infinity);
      if (problem?.code === 'angle_brackets') return `${key} cannot contain < or >.`;
      if (problem?.code === 'too_long') {
        return overLimit(
          `${key} come to ${problem.length} characters (commas, and quotes around a tag with a space, count); the limit is ${problem.max}.`
        );
      }
      return null;
    }
    case 'bool':
      return typeof value === 'boolean' ? null : `${key} must be true or false.`;
    case 'enum': {
      const allowed = (field.options ?? []).map((o) => o.value);
      return allowed.includes(value as string) ? null : `${key} must be one of: ${allowed.join(', ')}.`;
    }
    case 'url': {
      if (typeof value !== 'string') return `${key} must be a web address.`;
      const text = pyStrip(value);
      if (!text) return null;
      if (field.maxLength && codePoints(text) > field.maxLength) {
        return overLimit(`${key} is ${codePoints(text)} characters; the limit is ${field.maxLength}.`);
      }
      const { scheme, hostname } = parseSchemeAndHost(text);
      if ((scheme !== 'http' && scheme !== 'https') || !hostname.includes('.')) {
        return `${key} must be a full web address starting with https://.`;
      }
      return null;
    }
    case 'text': {
      if (typeof value !== 'string') return `${key} must be text.`;
      if (field.format === 'topicTag') {
        const problem = topicTagProblem(value);
        if (!problem) return null;
        const message = `${key} ${problem} Threads takes one topic per post.`;
        return Array.from(normalizeTopicTag(value)).length > TOPIC_TAG_MAX ? overLimit(message) : message;
      }
      const length = codePoints(pyStrip(value));
      if (field.maxLength && length > field.maxLength) {
        return overLimit(`${key} is ${length} characters; the limit is ${field.maxLength}.`);
      }
      if (field.format === 'language' && length && !isLanguageCode(value)) {
        return `${key} must be a language code such as "en", "es" or "pt-BR".`;
      }
      return null;
    }
    default:
      return `${key} cannot be set.`;
  }
}

/** Who is setting the options: the agent's tools, or a public API caller. Changes wording, never the rules. */
export type OptionsCaller = 'mcp' | 'api';

/** One field the API refused, for its `param` (`options.<platform>.<field>`). Null: the whole bag. */
interface OptionProblem {
  field: string | null;
  message: string;
}

export type NormalizedOptions =
  | { patch: Json; newBoardName?: string; boardId?: string; channel?: string; note?: string }
  | DraftRefusal;

/** The TikTok refusal, as each caller is told it. Same code everywhere. */
const TIKTOK_SETTINGS_MESSAGE: Record<OptionsCaller, string> = {
  mcp:
    'TikTok settings are not set on a draft: TikTok requires the user to ' +
    'choose them for each post as it is sent. Ask the user each choice when ' +
    'they want it out; publish_post and schedule_post take the answers as ' +
    '`tiktok_settings`.',
  api:
    "TikTok settings are the user's choices for one post, given as it is sent: in the `options` of a " +
    '`posts[]` entry that publishes or is scheduled (not a draft), or as `tiktokSettings` on ' +
    'POST /api/v1/posts/{id}/publish or /schedule. They are never shared across accounts.',
};

/**
 * Caller-supplied settings as a `platformMetadata` patch, or a refusal, from
 * the `postSettings` table in `platform-rules.json` (the composer's settings
 * panel and the agent's `platform_options.py` read the same table). Unknown
 * keys are refused, not dropped: a caller told nothing would believe they
 * were set. TikTok settings are the account owner's to choose, never a
 * model's or an API caller's (TikTok's Direct Post rules).
 *
 * - `caller: 'mcp'` answers exactly as `platform_options.py` did: the first
 *   problem, in the tool's words. Its payloads reach the model unchanged.
 * - `caller: 'api'` refuses with a code (`invalid_option`,
 *   `tiktok_settings_need_the_creator`) and every problem with its field,
 *   and takes the Pinterest board as `boardId`.
 *
 * `allowActions` (update only) lets a Pinterest `newBoardName` through beside
 * the patch; a create touches no platform, so it is refused there.
 */
const PLATFORM_NAMES = new Set(Object.keys(rules.platforms));

/**
 * Settings sent keyed by platform, `{"youtube": {...}, "instagram": {...}}`,
 * read as this post's own: an agent filling `posts=[...]` for several
 * networks wrote one map for all of them and got "Unknown youtube setting
 * 'youtube'" (prd, 2026-11-13). Only when every key is a platform name and
 * every value an object, so a real setting is never mistaken for one.
 */
export function unwrapPlatformKeyed(platform: string, options: Json): Json {
  const entries = Object.entries(options);
  if (!entries.length || !entries.every(([k, v]) => PLATFORM_NAMES.has(k.toLowerCase()) && isObject(v))) {
    return options;
  }
  const own = entries.find(([k]) => k.toLowerCase() === platform);
  return own ? (own[1] as Json) : {};
}

/** Names an AI uses for the Pinterest board inside platform_options, where it does not go. */
const BOARD_OPTION_KEYS = new Set(['board', 'boardid', 'board_id', 'pinterestboardid', 'pinterest_board_id']);

export function normalizePlatformOptions(
  platformName: string | null | undefined,
  options: unknown,
  { allowActions = false, caller }: { allowActions?: boolean; caller: OptionsCaller }
): NormalizedOptions {
  const platform = (platformName || '').toLowerCase();
  const api = caller === 'api';
  const refuse = (problems: OptionProblem[], mcpError: string): DraftRefusal =>
    api
      ? { error: 'invalid_option', message: problems.map((p) => p.message).join('; '), problems }
      : { error: mcpError };

  if (options === null || options === undefined) return { patch: {} };
  if (!isObject(options)) {
    return refuse([{ field: null, message: 'must be an object' }], 'platform_options must be an object of setting → value.');
  }
  const opts = unwrapPlatformKeyed(platform, options);
  if (Object.keys(opts).length === 0) return { patch: {} };

  if (platform === 'tiktok') {
    const message = TIKTOK_SETTINGS_MESSAGE[caller];
    return {
      error: 'tiktok_settings_need_the_creator',
      message,
      ...(api ? { problems: [{ field: null, message }] } : {}),
    };
  }

  const fields = new Map(platformSettingFields(platform).map((f) => [f.key, f]));
  const takesBoard = api && platform === 'pinterest';
  const takesChannel = api && platform === 'slack';
  if (fields.size === 0 && !takesBoard && !takesChannel) {
    // A draft from the agent goes ahead without them: a platform with no
    // settings publishes the same whatever they said, so refusing only cost a
    // retry (prd, 2026-11). An edit, and the API, still say no.
    if (!api && !allowActions) {
      return { patch: {}, note: `platform_options was ignored: ${platform || 'this platform'} posts have no settings.` };
    }
    return refuse(
      Object.keys(opts).map((field) => ({ field, message: `${platform || 'this platform'} accepts no options` })),
      `platform_options does not apply to ${platform || 'this'} posts: it has no settings.`
    );
  }
  // LinkedIn, Threads, Bluesky and Mastodon have one setting, the first
  // comment (2026-11-09), and X one, its thread (2026-11-11). An agent's draft
  // that sets something else on them is ignored with a note, as it was when
  // they had none, rather than refused.
  const only = fields.size === 1 ? [...fields.keys()][0] : null;
  if (!api && !allowActions && only && !(only in opts)) {
    return { patch: {}, note: `platform_options was ignored: ${platform} posts take only ${only}.` };
  }
  const actions = POST_SETTINGS.actionKeys[platform] ?? [];

  const patch: Json = {};
  const problems: OptionProblem[] = [];
  let newBoard: string | null = null;
  let boardId: string | null = null;
  let channel: string | null = null;
  for (const [key, raw] of Object.entries(opts)) {
    if (takesChannel && key === API_SLACK_CHANNEL_KEY) {
      if (typeof raw !== 'string' || !pyStrip(raw)) {
        problems.push({ field: key, message: 'must be a channel id or #name the account can post in' });
      } else {
        channel = pyStrip(raw);
      }
      continue;
    }
    if (takesBoard && key === API_BOARD_KEY) {
      if (typeof raw !== 'string' || !pyStrip(raw)) {
        problems.push({ field: key, message: 'must be a board id from the account' });
      } else {
        boardId = pyStrip(raw);
      }
      continue;
    }
    if (actions.includes(key)) {
      if (!allowActions) {
        if (api) {
          problems.push({ field: key, message: 'is accepted only when the post is edited' });
          continue;
        }
        return {
          error:
            `${key} is accepted by update_post, once the draft exists: ` +
            'creating a board is a change on Pinterest, which create_post ' +
            'does not make.',
        };
      }
      if (raw === null || raw === undefined) continue;
      if (typeof raw !== 'string' || !pyStrip(raw)) {
        if (!api) return { error: `${key} must be the name of the board to create.` };
        problems.push({ field: key, message: 'must be the name of the board to create' });
        continue;
      }
      newBoard = pyStrip(raw);
      continue;
    }
    const field = fields.get(key);
    if (!field) {
      if (!api) {
        const valid = [...fields.keys(), ...actions].sort().join(', ');
        // An AI that puts the board in platform_options (#3008) is told where it goes.
        const where = platform === 'pinterest' && BOARD_OPTION_KEYS.has(key.toLowerCase())
          ? ' The board is not a setting: pass its id as pinterest_board_id.'
          : '';
        return { error: `Unknown ${platform} setting ${pyRepr(key)}. Valid settings: ${valid}.${where}` };
      }
      const accepted = [...fields.keys(), ...(takesBoard ? [API_BOARD_KEY] : []), ...(takesChannel ? [API_SLACK_CHANNEL_KEY] : [])].sort().join(', ');
      problems.push({ field: key, message: `unknown option. ${platform} accepts: ${accepted}` });
      continue;
    }
    const value = resolveAlias(field, raw);
    const problem = value === null || value === undefined ? null : checkSetting(field, value, platform);
    if (problem) {
      if (!api) return { error: problem.message, ...(problem.code ? { code: problem.code } : {}) };
      problems.push({ field: key, message: problem.message });
      continue;
    }
    if (field.type === 'captions') {
      // An empty list clears them.
      const result = value === null || value === undefined ? null : normalizeCaptions(value);
      patch[key] = result && 'captions' in result && result.captions.length ? result.captions : null;
      continue;
    }
    if (field.type === 'usernames') {
      // Stored as Instagram takes them; an empty list clears the setting.
      const result = value === null || value === undefined ? null : normalizeCollaborators(value, key);
      patch[key] = result && 'usernames' in result && result.usernames.length ? result.usernames : null;
      continue;
    }
    if (field.type === 'thread') {
      // An empty list clears it: the post is a single post again.
      const parts = value === null || value === undefined ? null : normalizeThreadParts(value);
      patch[key] = parts && parts.length ? parts : null;
      continue;
    }
    if (field.type === 'tags') {
      // An empty list clears the setting: the hashtags are the tags again.
      const tags = value === null || value === undefined ? null : normalizeTagList(value);
      patch[key] = tags && tags.length ? tags : null;
      continue;
    }
    if (field.format === 'topicTag') {
      // "#Coffee  Threads" is stored as "Coffee Threads"; empty clears it.
      patch[key] = typeof value === 'string' ? normalizeTopicTag(value) || null : null;
      continue;
    }
    // An emptied text field clears the setting rather than storing "".
    patch[key] = typeof value === 'string' ? pyStrip(value) || null : value ?? null;
  }
  // A story takes no collaborators (Meta's reference). Set together here; a
  // story set earlier is refused by the post's readiness check instead.
  if (platform === 'instagram' && Array.isArray(patch.collaborators) && patch.publishType === 'story') {
    const message =
      'collaborators cannot be set on an Instagram story. Publish it as a feed post or Reel (publishType "timeline"), or leave collaborators out.';
    if (!api) return { error: message };
    problems.push({ field: 'collaborators', message });
  }
  if (problems.length) return refuse(problems, '');
  return {
    patch,
    ...(newBoard ? { [NEW_BOARD_KEY]: newBoard } : {}),
    ...(boardId ? { [API_BOARD_KEY]: boardId } : {}),
    ...(channel ? { [API_SLACK_CHANNEL_KEY]: channel } : {}),
  };
}

// ---------------------------------------------------------------------------
// user_tags
// ---------------------------------------------------------------------------

const ORG_URN = /^urn:li:organization:\d+$/;
const IG_USERNAME = /^[a-z0-9._]{1,30}$/;

/** What to look up for this tag, or null when it is not a company tag. */
function companyRef(tag: Json): string | null {
  if (typeof tag.company === 'string' && pyStrip(tag.company)) return pyStrip(tag.company);
  const platformId = tag.platformId || tag.platform_id;
  if (typeof platformId === 'string' && ORG_URN.test(pyStrip(platformId))) return pyStrip(platformId);
  return null;
}

/**
 * An Instagram people tag with its username normalized, or null when invalid.
 * Same username rule as `normalizeInstagramUsername`; position clamped to 0-1.
 */
function instagramTag(tag: Json): UserTag | null {
  const username = pyStrip(tag.username ? String(tag.username) : '').replace(/^@+/, '').toLowerCase();
  if (!IG_USERNAME.test(username)) return null;
  const out: Json = { username, platform: 'instagram', type: 'photo_tag' };
  for (const key of ['x', 'y'] as const) {
    const value = tag[key];
    if (typeof value === 'number') out[key] = Math.min(1, Math.max(0, value));
  }
  const index = 'mediaIndex' in tag ? tag.mediaIndex : tag.media_index;
  if (typeof index === 'number' && Number.isInteger(index) && index > 0) out.mediaIndex = index;
  return out as unknown as UserTag;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Does the text say `@alias` for one of the aliases, as a whole word? */
function mentioned(text: string, ...aliases: Array<unknown>): boolean {
  return aliases.some(
    (alias) =>
      typeof alias === 'string' &&
      alias.length > 0 &&
      new RegExp(`(?<![\\p{L}\\p{N}_])@${escapeRegExp(alias)}(?![\\p{L}\\p{N}_-])`, 'iu').test(text)
  );
}

const LOOKUP_FAILED: DraftRefusal = {
  error: 'linkedin_company_lookup_failed',
  message: 'The LinkedIn Page could not be looked up right now.',
};

/**
 * The tags to store, or a refusal. A LinkedIn company tag given the way a
 * person names a Page (its URL) becomes the Page's URN and exact name, which is
 * what LinkedIn needs to link it, and the text must mention it. Instagram
 * people tags are checked and normalized. Everything else is kept as given.
 */
export async function resolveUserTags(input: {
  account: DraftAccount;
  platform: string;
  text: string;
  userTags: unknown;
}): Promise<{ userTags: UserTag[] | null } | DraftRefusal> {
  const { account, platform, text, userTags } = input;
  if (!Array.isArray(userTags) || userTags.length === 0) {
    return { userTags: Array.isArray(userTags) ? [] : null };
  }

  const resolved: UserTag[] = [];
  for (const tag of userTags) {
    if (!isObject(tag)) continue;
    // On an Instagram account a bare `{username}` (no type) is a people tag:
    // stored as one, so it is checked now and published, or refused here.
    if (
      tag.type === 'photo_tag' ||
      (platform === 'instagram' && isInstagramPeopleTag(tag as unknown as UserTag))
    ) {
      const ig = instagramTag(tag);
      if (!ig) {
        return {
          error: 'invalid_instagram_tag',
          message: `${pyRepr(tag.username)} is not an Instagram username (letters, numbers, . and _, up to 30).`,
        };
      }
      resolved.push(ig);
      continue;
    }
    const ref = companyRef(tag);
    if (ref === null || ![undefined, null, '', 'linkedin'].includes(tag.platform as string)) {
      resolved.push(tag as unknown as UserTag);
      continue;
    }
    if (platform !== 'linkedin') {
      return {
        error: 'linkedin_company_wrong_platform',
        message:
          'Company tags only apply to a LinkedIn account; this draft is for ' +
          `${platform}. Use an @handle in the text instead.`,
      };
    }

    let answer: Awaited<ReturnType<typeof findLinkedInCompany>>;
    try {
      answer = await findLinkedInCompany(asSocialAccount(account), ref);
    } catch (error) {
      // The LinkedIn lookup is ours end to end; a throw is a defect, not
      // LinkedIn saying no (that comes back as `ok: false`).
      await reportServerError(error, 'posts.drafts.linkedin_company');
      return { ...LOOKUP_FAILED };
    }
    if (!answer.ok) {
      // error-reporting: log-only — LinkedIn not knowing the Page, or refusing
      // the token, is the answer relayed to the model.
      return {
        error: answer.error || 'linkedin_company_lookup_failed',
        message: `${ref}: ${answer.message || 'the LinkedIn Page could not be found.'}`,
        ...(answer.reconnect ? { reconnect: true } : {}),
      };
    }
    const { urn, name, vanityName } = answer.company;
    if (!urn || !name) {
      console.error('[draft-input] LinkedIn lookup returned no company', { ref });
      return { ...LOOKUP_FAILED };
    }
    if (!mentioned(text, name, vanityName, tag.username)) {
      return {
        error: 'linkedin_company_not_in_text',
        message:
          `Tagging "${name}" needs "@${name}" in the text where the link ` +
          'should go. Add it and call again with the same user_tags.',
      };
    }
    // The model's own spelling ("@Acme") still links when it is the one in the
    // text: kept as the handle the publisher also matches.
    const typed = tag.username;
    let handle: unknown = vanityName;
    if (typeof typed === 'string' && pyStrip(typed) && !mentioned(text, name, vanityName)) handle = pyStrip(typed);
    resolved.push({
      username: name,
      ...(handle ? { handle: handle as string } : {}),
      platformId: urn,
      platform: 'linkedin',
      type: 'mention',
    });
  }
  return { userTags: resolved };
}

// ---------------------------------------------------------------------------
// Pinterest boards
// ---------------------------------------------------------------------------

export interface BoardsInfo {
  boards: Array<{ id: string; name: string }> | null;
  boardsError?: string;
  reconnect?: boolean;
}

/** The account's boards, looked up once per request. Never throws: a draft never fails on a lookup. */
export function fetchBoards(ctx: DraftContext, account: DraftAccount): Promise<BoardsInfo> {
  let pending = ctx.boards.get(account.id);
  if (!pending) {
    pending = lookUpBoards(account);
    ctx.boards.set(account.id, pending);
  }
  return pending;
}

async function lookUpBoards(account: DraftAccount): Promise<BoardsInfo> {
  try {
    const token = await ensureValidToken(asSocialAccount(account), 'pinterest', refreshPinterestToken);
    const boards = await listPinterestBoards(token);
    return {
      boards: boards.filter((b) => b && b.id).map((b) => ({ id: b.id, name: b.name ?? '' })),
    };
  } catch (error) {
    // error-reporting: log-only — Pinterest refusing the lookup (expired
    // token, rate limit) is relayed to the model, not a defect.
    console.warn('[draft-input] Pinterest boards lookup failed:', error instanceof Error ? error.message : error);
    const { message, reconnect } = pinterestBoardsLookupFailure(error);
    return { boards: null, boardsError: message, reconnect };
  }
}

/**
 * Null when `boardId` may be stored for this account, else a refusal carrying
 * the real list so the model can retry in one hop. When Pinterest cannot be
 * asked the id is accepted: the publisher reports a genuinely wrong one, and
 * blocking a draft on an outage is worse.
 */
export async function validateBoardChoice(
  ctx: DraftContext,
  account: DraftAccount,
  boardId: string
): Promise<DraftRefusal | null> {
  const { boards } = await fetchBoards(ctx, account);
  if (boards === null || boards.some((b) => b.id === boardId)) return null;
  return {
    error: 'unknown_pinterest_board',
    message: `'${boardId}' is not a board on this Pinterest account. Use one of the ids in \`boards\`.`,
    boards,
  };
}

/**
 * The `pinterestBoard` block for a Pinterest draft with no board chosen: the
 * boards and what to do, so the host asks the user rather than pinning to an
 * arbitrary board or handing over a pin that cannot publish. Null when chosen.
 */
export async function draftBoardNotice(
  ctx: DraftContext,
  account: DraftAccount,
  chosen: string | null | undefined
): Promise<Json | null> {
  if (chosen) return null;
  const info = await fetchBoards(ctx, account);
  const notice: Json = { boardChosen: false, boards: info.boards, message: boardInstruction(info.boards) };
  if (info.boards !== null && info.boards.length === 0) notice.cannotPublish = true;
  if (info.reconnect) notice.reconnect = true;
  return notice;
}

const BOARD_CREATE_FAILED: DraftRefusal = {
  error: 'pinterest_board_create_failed',
  message: 'The Pinterest board could not be created right now.',
};
const PINTEREST_TOKEN_REFUSED = 'Pinterest did not accept this account’s token. The user needs to reconnect Pinterest.';

/**
 * Create a board on the account, as the composer's "Create board" does, for an
 * update's `platformOptions.newBoardName`. `{board}` once Pinterest made it,
 * else the refusal to relay (a duplicate name, an expired token). Port of
 * `pinterest_boards.create_board` and the internal route it called.
 */
export async function createBoardForAccount(
  ctx: DraftContext,
  account: DraftAccount | undefined,
  name: string
): Promise<{ board: { id: string; name: string } } | DraftRefusal> {
  if (!account || account.workspaceId !== ctx.workspaceId || account.platform !== 'pinterest') {
    return BOARD_CREATE_FAILED;
  }
  let token: string | undefined;
  try {
    token = await ensureValidToken(asSocialAccount(account), 'pinterest', refreshPinterestToken);
  } catch (error) {
    // error-reporting: log-only — an expired or revoked Pinterest grant is
    // relayed to the model as a reconnect, not a defect.
    console.warn('[draft-input] Pinterest token refresh failed:', error instanceof Error ? error.message : error);
  }
  if (!token) return { error: 'pinterest_board_create_failed', message: PINTEREST_TOKEN_REFUSED, reconnect: true };

  try {
    const board = await createPinterestBoard(token, { name });
    if (!board?.id) return BOARD_CREATE_FAILED;
    ctx.boards.delete(account.id);
    return { board: { id: board.id, name: board.name ?? '' } };
  } catch (error) {
    if (!(error instanceof PinterestBoardCreateError)) {
      // The Pinterest helper failing in a way it does not classify is ours.
      await reportServerError(error, 'posts.create_pinterest_board');
      return BOARD_CREATE_FAILED;
    }
    // error-reporting: log-only — Pinterest refusing the board (duplicate
    // name, expired token) is relayed to the model, not a defect.
    console.warn('[draft-input] Pinterest refused the board:', error.status, error.message);
    return {
      error: 'pinterest_board_create_failed',
      message: error.isAuthFailure
        ? PINTEREST_TOKEN_REFUSED
        : `Pinterest did not create the board${error.reason ? `: ${error.reason}` : '.'}`,
      ...(error.isAuthFailure ? { reconnect: true } : {}),
    };
  }
}

// ---------------------------------------------------------------------------
// Remembered settings
// ---------------------------------------------------------------------------

/**
 * The account's remembered settings (`postDefaults`, its last published post)
 * for the keys this draft left unset. The composer starts a post from the same
 * values (`pickPostDefaults`). A remembered board that is gone on Pinterest is
 * dropped, so the usual board question happens instead of a pin to a dead id.
 */
export async function applyPostDefaults(
  ctx: DraftContext,
  account: DraftAccount,
  alreadySet: Json | null | undefined
): Promise<Json> {
  const platform = String(account.platform || '');
  const remembered = isObject(account.postDefaults) ? account.postDefaults : null;
  const picked = pickPostDefaults(platform, remembered) ?? {};
  const out: Json = {};
  for (const [key, value] of Object.entries(picked)) {
    if (alreadySet && key in alreadySet) continue;
    out[key] = value;
  }
  if (typeof out.boardId === 'string' && (await validateBoardChoice(ctx, account, out.boardId))) {
    delete out.boardId;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------

/**
 * Null when every URL is a file this workspace holds (its library, or a file
 * stored under it), else the `media_not_in_library` refusal for the whole
 * request. An outside URL saved on a draft would only fail at publish
 * ("Expected Firebase Storage URL" on Instagram, 2026-10-16), and so would a
 * link to a stored file that is not there (#3601).
 */
export async function assertLibraryMedia(
  workspaceId: string,
  mediaUrls: string[] | null | undefined
): Promise<(DraftRefusal & { notInLibrary: string[] }) | null> {
  if (!mediaUrls?.length) return null;
  const foreign = await mediaOutsideWorkspace(workspaceId, mediaUrls, new Set());
  if (!foreign.length) return null;
  return {
    error: 'media_not_in_library',
    message: notInLibraryMessage(
      "media_urls takes files already in this workspace's media library. " +
        "Any other link, another workspace's library file included, goes in with " +
        'add_media(url=...) first; list_media lists what is there.',
      foreign,
      workspaceId
    ),
    notInLibrary: foreign,
  };
}
