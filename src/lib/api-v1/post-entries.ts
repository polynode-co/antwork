import { extractFirebaseStorageUrl } from '@/lib/platforms/common/media-specs';
import { isMediaUrl } from '@/lib/media/library';
import type { DraftSpec } from '@/lib/posts/draft-entries';
import { MAX_TARGETS_PER_REQUEST } from './constants';

/**
 * The `posts[]` form of `POST /api/v1/posts`: one entry per post, each with
 * its own account, copy, hashtags, tags, media and options. It maps 1:1 onto
 * the draft builder (`draft-entries.ts`) the MCP tools use, then onto
 * `createPosts` entries. An `accountId` named twice is two posts on that
 * account (variants); more than one entry is a campaign.
 *
 * This file only checks the shape. Everything about the account, its
 * platform and its settings is the builder's, so the API refuses what MCP
 * refuses, for the same reason.
 */

/** Top-level fields that belong to the `accounts` form; each has a per-post twin in `posts[]`. */
const ACCOUNTS_FORM_FIELDS = ['accounts', 'text', 'texts', 'media', 'options'] as const;

export type ParsedPostEntries =
  | { ok: true; specs: DraftSpec[] }
  | { ok: false; code: string; message: string; param: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fail = (code: string, message: string, param: string): ParsedPostEntries => ({ ok: false, code, message, param });

export function parsePostEntries(body: Record<string, unknown>): ParsedPostEntries {
  const mixed = ACCOUNTS_FORM_FIELDS.find((field) => body[field] !== undefined);
  if (mixed) {
    return fail(
      'invalid_body',
      `\`posts\` and \`${mixed}\` cannot be sent together. With \`posts\`, each entry carries its own account, text, media and options.`,
      mixed,
    );
  }

  const posts = body.posts;
  if (!Array.isArray(posts) || posts.length === 0) {
    return fail('invalid_body', '`posts` must be a non-empty array of post entries.', 'posts');
  }
  if (posts.length > MAX_TARGETS_PER_REQUEST) {
    return fail('too_many_accounts', `A single request can create at most ${MAX_TARGETS_PER_REQUEST} posts.`, 'posts');
  }

  const specs: DraftSpec[] = [];
  for (const [i, entry] of posts.entries()) {
    const at = `posts[${i}]`;
    if (!isObject(entry)) return fail('invalid_body', 'Each entry in `posts` must be an object.', at);

    if (typeof entry.accountId !== 'string' || !entry.accountId) {
      return fail(
        'accounts_required',
        'Each post needs an `accountId`. List them with GET /api/v1/accounts.',
        `${at}.accountId`,
      );
    }
    if (entry.text !== undefined && typeof entry.text !== 'string') {
      return fail('invalid_text', '`text` must be a string.', `${at}.text`);
    }
    if (entry.goal !== undefined && entry.goal !== null && (typeof entry.goal !== 'string' || !entry.goal.trim())) {
      return fail('invalid_body', '`goal` must be a non-empty string, e.g. "Educate" or "Promote".', `${at}.goal`);
    }
    if (
      entry.hashtags !== undefined &&
      (!Array.isArray(entry.hashtags) || entry.hashtags.some((t) => typeof t !== 'string'))
    ) {
      return fail('invalid_hashtags', '`hashtags` must be an array of strings.', `${at}.hashtags`);
    }
    if (entry.userTags !== undefined && (!Array.isArray(entry.userTags) || !entry.userTags.every(isObject))) {
      return fail('invalid_user_tags', '`userTags` must be an array of objects.', `${at}.userTags`);
    }
    if (entry.options !== undefined && entry.options !== null && !isObject(entry.options)) {
      return fail('invalid_option', '`options` must be an object of setting → value.', `${at}.options`);
    }

    let mediaUrls: string[] | undefined;
    if (entry.media !== undefined) {
      if (!Array.isArray(entry.media) || entry.media.some((m) => typeof m !== 'string')) {
        return fail('invalid_media', '`media` must be an array of media ids or URLs.', `${at}.media`);
      }
      mediaUrls = entry.media as string[];
      // Same rule as the `accounts` form: only Antwork-hosted files publish. A
      // media id is resolved by the route, once it knows the workspace.
      const unreachable = mediaUrls.find((url) => isMediaUrl(url) && !extractFirebaseStorageUrl(url));
      if (unreachable) {
        return fail(
          'media_not_hosted',
          `\`${unreachable}\` is not an Antwork media URL. Media must be uploaded to your library before it can be attached; an arbitrary external URL cannot be published.`,
          `${at}.media`,
        );
      }
    }

    specs.push({
      accountId: entry.accountId,
      text: typeof entry.text === 'string' ? entry.text : '',
      ...(typeof entry.goal === 'string' ? { goal: entry.goal.trim() } : {}),
      ...(entry.hashtags !== undefined ? { hashtags: entry.hashtags as string[] } : {}),
      ...(entry.userTags !== undefined ? { userTags: entry.userTags } : {}),
      ...(entry.options !== undefined && entry.options !== null ? { platformOptions: entry.options } : {}),
      ...(mediaUrls ? { mediaUrls } : {}),
    });
  }
  return { ok: true, specs };
}
