/**
 * The sentences the MCP tools hand the model about a post, and the composer
 * links that go with them.
 *
 * Written for the model, not the person: they name tools (`add_media`,
 * `update_post`, `attach_media`) and result fields (`mediaUrl`,
 * `settingsUrl`), because what they prevent is the model publishing anyway
 * instead of stopping to fix the post. The composer has its own translated
 * copy of the same rules; these are English-only, like every tool result.
 *
 * Ported word for word from agent-service `platform_rules.py` and `server.py`
 * (`_char_limit_info`, `_post_links`, `_draft_links`).
 * `post-readiness-contract.test.ts` checks every one against the Python's
 * output; the decisions live in `post-readiness.ts`.
 */

import { composeUrl } from '@/lib/compose/compose-focus';

/** How to attach media, for every media refusal that has no fix of its own. */
export const MEDIA_FIX_HINT =
  '`add_media(attach_to_post_ids=[...])` attaches media to this post; ' +
  '`mediaUrl` opens it in the Antwork composer with media open, where the ' +
  'user can add the file. Until the post has media, the platform rejects ' +
  'every publish.';

export const MEDIA_MIX_FIX_HINT =
  'Remove the extra media with `attach_media` (pass the URLs to keep), ' +
  'or split it into separate posts: one with the photos, one with the ' +
  'video. Do NOT retry publishing as-is.';

export const MEDIA_COUNT_FIX_HINT =
  'Keep at most the number of files the message names with `attach_media` ' +
  '(pass the URLs to keep), or split the rest into another post. Do NOT ' +
  'retry publishing as-is.';

export const MEDIA_FILE_FIX_HINT =
  'Ask the user for the file changed as the message says (cropped, smaller, ' +
  'or exported again), attach it, then send again. Do NOT retry publishing ' +
  'as-is — the platform rejects it every time.';

export const VIDEO_TOO_LONG_FIX_HINT =
  'Trim the video and attach the shorter cut, or move this post to a ' +
  'platform with a longer limit. Do NOT retry publishing as-is — the ' +
  'platform rejects it every time.';

export const VIDEO_TOO_SHORT_NEXT_STEP =
  'Ask the user for a longer cut (3 seconds or more for Instagram), attach it in ' +
  'place of this one with `attach_media`, then send again. Do NOT retry ' +
  'publishing as-is: the platform refuses the same file every time.';

export const TIKTOK_PRIVACY_MESSAGE =
  'TikTok will not accept this post without an audience setting, and it has ' +
  'to be chosen by the account owner rather than picked for them — TikTok\'s ' +
  'rules require the choice to be made per post, from the options TikTok ' +
  'returns for that specific account.';

export const TIKTOK_PRIVACY_FIX_HINT =
  'The user chooses who can see it in the Antwork composer: `settingsUrl` ' +
  'opens this post there with its TikTok settings open. Retrying before ' +
  'they have chosen fails the same way.';

export const TIKTOK_PRIVACY_DRAFT_FIX_HINT =
  'Ask the user before sending: publish_post and schedule_post answer ' +
  "`tiktok_choices_needed` with the creator's options, and take the user's " +
  'answers as `tiktok_settings`. The user can also choose them at ' +
  '`settingsUrl`, this post in the Antwork composer.';

export function characterLimitWarning(platform: string, count: number, limit: number, caption = false): string {
  return (
    `This text is ${count} characters — ${count - limit} over ${platform}'s ` +
    `${limit}-character ${caption ? 'caption limit for a post with media' : 'limit'}. Trim it before publishing or scheduling; ` +
    `${platform} will reject it as-is.`
  );
}

export function mediaRequirementMessage(displayName: string, requires: 'video' | 'media'): string {
  if (requires === 'video') {
    return (
      `${displayName} only publishes video posts — this post has no video ` +
      `attached, so ${displayName} would reject it.`
    );
  }
  return (
    `${displayName} requires an image or video — this post has no media ` +
    `attached, so ${displayName} would reject it.`
  );
}

export function unsupportedMediaMessage(displayName: string, types: string[]): string {
  return (
    `${displayName} does not support ${types.join(', ')} files. ` +
    'Remove the attachment or target a platform that accepts it.'
  );
}

export function textRequiredMessage(displayName: string): string {
  return (
    `This post has no text. ${displayName} rejects empty posts — write the ` +
    'copy with update_post before publishing or scheduling.'
  );
}

export function tooManyMentionsMessage(displayName: string, limit: number, count: number): string {
  return (
    `${displayName} allows ${limit} @mentions per caption and this ` +
    `post has ${count}. Remove ${count - limit} with update_post.`
  );
}

export function plainTextMentionsMessage(displayName: string): string {
  return (
    `@mentions publish as plain text on ${displayName}: it does ` +
    'not link or notify the account. Write the name without @ if that ' +
    'reads better.'
  );
}

export function untaggedLinkedInMentionsMessage(untagged: string[]): string {
  return (
    `On LinkedIn, ${untagged.join(', ')} will publish as plain text: a ` +
    'mention links only with a user_tags entry. For a company pass ' +
    '[{"company": "<its LinkedIn Page URL>"}]; people can only be ' +
    "tagged when they are the user's own connected accounts."
  );
}

export function derivedTitleMessage(displayName: string, limit: number, title: string): string {
  return (
    `${displayName} has no separate title field — it takes the first ${limit} ` +
    `characters of this post as the video title, so this one will be ` +
    `titled "${title}". Open with something that works as a ` +
    'title, or tell the user what the title will be.'
  );
}

function mediaWord(requires: 'video' | 'media'): string {
  return requires === 'video' ? 'a video' : 'an image or video';
}

/**
 * `get_post_context` on a network that cannot publish without media, read
 * before the first caption is written. On a network that needs media, an AI
 * that read the account "before drafting a first post" could stop there: the
 * model asked for the file first and the conversation ended. Facts, not
 * orders (ChatGPT flags imperative tool output).
 */
export function mediaFirstNote(displayName: string, requires: 'video' | 'media'): string {
  return (
    `${displayName} posts need ${mediaWord(requires)}. When the user has none to hand yet, ` +
    'create_post still saves the caption as a draft, and its `mediaUrl` opens that draft ' +
    'where they add the file later, from a phone or a computer.'
  );
}

const CHAT_MEDIA_PATHS =
  '`add_media` attaches a file to every post listed in `attach_to_post_ids` in one call.';

/**
 * The user-facing next step for a draft that cannot publish without media: one
 * line for the user, with the link to the post's media picker.
 */
export function mediaNextStepMessage(
  displayName: string,
  requires: 'video' | 'media',
  mediaUrl: string | null | undefined
): string {
  const where = mediaUrl
    ? `${mediaUrl} opens this post in the Antwork composer with media open`
    : "The post's `mediaUrl` opens it in the Antwork composer with media open";
  return (
    `Tell the user, in one line, that ${displayName} needs ` +
    `${mediaWord(requires)} on this post before it can go out. ` +
    `${where}. ${CHAT_MEDIA_PATHS} ` +
    'Do not draft another version in the meantime.'
  );
}

/**
 * What the model should do about a Pinterest board, given the account's
 * boards (null when they could not be loaded). Port of `board_instruction`
 * (agent-service `pinterest_boards.py`).
 */
export function boardInstruction(boards: ReadonlyArray<{ name: string }> | null): string {
  if (boards === null) {
    return (
      'Pinterest publishes every pin to a board, and the boards could not be ' +
      'loaded right now. If the user names a board, pass its id as ' +
      "`pinterest_board_id`; otherwise Antwork uses the account's first board."
    );
  }
  if (boards.length === 0) {
    return (
      'This Pinterest account has NO boards, and Pinterest cannot publish a pin ' +
      'without one. Tell the user before drafting. A board can be made by ' +
      'update_post with `platform_options: {"newBoardName": "<name>"}` ' +
      "on the draft (the pin is then set to it), in the draft's Pinterest " +
      'settings in the Antwork composer (`settingsUrl`), or on pinterest.com. ' +
      'Scheduling and publishing will refuse until one exists.'
    );
  }
  if (boards.length === 1) {
    return `Pins go to the account's only board, "${boards[0].name}". No need to ask.`;
  }
  return (
    'Pinterest publishes every pin to a board and this account has several. ' +
    'Ask the user which one (or infer it from the topic and say so), then pass ' +
    'its id as `pinterest_board_id` to create_post / update_post, or on its ' +
    'entry in create_post(posts=...). Without one, the first board is used.'
  );
}

/** The `prefilledSettings.message` on a draft that started from the account's last post. */
export const PREFILLED_SETTINGS_MESSAGE =
  'These settings were carried over from this account\'s last ' +
  'published post. Mention them; the user can change them at ' +
  '`settingsUrl` or ask you to.';

/** `editUrl`, `mediaUrl` and `settingsUrl` for one post: every post result carries them. */
export function postLinks(
  workspaceId: string | null | undefined,
  postId: string | null | undefined,
  baseUrl?: string
): { editUrl?: string; mediaUrl?: string; settingsUrl?: string } {
  return compact({
    editUrl: composeUrl(workspaceId, postId, null, baseUrl),
    mediaUrl: composeUrl(workspaceId, postId, 'media', baseUrl),
    settingsUrl: composeUrl(workspaceId, postId, 'settings', baseUrl),
  });
}

/**
 * `publishUrl` and `scheduleUrl` for a fresh draft. Both land on the composer
 * with the choice made and wait for the click: a link must never send, since
 * link previews and prefetchers open links too.
 */
export function draftLinks(
  workspaceId: string | null | undefined,
  postId: string | null | undefined,
  baseUrl?: string
): { publishUrl?: string; scheduleUrl?: string } {
  return compact({
    publishUrl: composeUrl(workspaceId, postId, 'publish', baseUrl),
    scheduleUrl: composeUrl(workspaceId, postId, 'schedule', baseUrl),
  });
}

function compact<T extends Record<string, string | null>>(links: T): { [K in keyof T]?: string } {
  const out: { [K in keyof T]?: string } = {};
  for (const key of Object.keys(links) as Array<keyof T>) {
    const value = links[key];
    if (value) out[key] = value;
  }
  return out;
}
