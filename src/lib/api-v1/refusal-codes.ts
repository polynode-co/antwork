/**
 * Engine refusal codes as the public API names them.
 *
 * The engine refuses a post in three places, each with its own vocabulary:
 * `createPosts` (`RejectionReason`, already the API's names), the dispatch
 * guards (`dispatch-guards.ts`), and the draft builder (`draft-input.ts`,
 * `draft-entries.ts`), whose codes the agent relays to the model. The same
 * condition can carry two names: over the limit is `text_too_long` in
 * `createPosts` and `over_character_limit` in the guards. The API keeps the
 * names it already documented, so callers branching on them do not break, and
 * takes every other engine code 1:1.
 *
 * `api-docs-sync.test.ts` reads this table: every value is a documented
 * rejection reason. `api-v1-parity.test.ts` maps the internal `drafts` route's
 * refusals through it and holds them equal to the API's.
 */

/** Engine code → public reason. Values are documented in `DOCUMENTED_REJECTION_REASONS`. */
export const ENGINE_TO_PUBLIC = {
  // Dispatch guards: two keep the names the API documented first.
  over_character_limit: 'text_too_long',
  text_required: 'text_empty',
  media_required: 'media_required',
  unsupported_media: 'unsupported_media',
  video_too_long: 'video_too_long',
  video_too_short: 'video_too_short',
  video_unsupported: 'video_unsupported',
  media_too_large: 'media_too_large',
  image_aspect_ratio: 'image_aspect_ratio',
  // An X thread chain that cannot go out whole (#2722).
  invalid_thread: 'invalid_thread',
  too_many_mentions: 'too_many_mentions',
  too_many_cashtags: 'too_many_cashtags',
  tiktok_privacy_required: 'tiktok_privacy_required',
  // A TikTok post sent without the user's choices for it (or with ones TikTok
  // does not offer), and TikTok saying the creator cannot post right now.
  tiktok_choices_needed: 'tiktok_choices_needed',
  tiktok_creator_unavailable: 'tiktok_creator_unavailable',
  pinterest_board_required: 'pinterest_board_required',
  slack_channel_required: 'slack_channel_required',
  instagram_tag_unavailable: 'instagram_tag_unavailable',
  pinterest_link_blocked: 'pinterest_link_blocked',
  // Draft input: the account, the settings, the board, the tags.
  account_unresolved: 'account_unresolved',
  invalid_option: 'invalid_option',
  tiktok_settings_need_the_creator: 'tiktok_settings_need_the_creator',
  unknown_pinterest_board: 'unknown_pinterest_board',
  unknown_slack_channel: 'unknown_slack_channel',
  invalid_instagram_tag: 'invalid_instagram_tag',
  linkedin_company_wrong_platform: 'linkedin_company_wrong_platform',
  linkedin_company_not_in_text: 'linkedin_company_not_in_text',
  linkedin_company_invalid: 'linkedin_company_invalid',
  linkedin_company_not_found: 'linkedin_company_not_found',
  linkedin_company_lookup_failed: 'linkedin_company_lookup_failed',
  // The account guard (`account-guard.ts`): a dead token is the name the
  // create already gives it; an account waiting on payment has its own.
  account_needs_reconnect: 'token_invalid',
  account_pending_payment: 'account_pending_payment',
  // The commit's plan refusal, as the agent's routes word it.
  post_quota_exceeded: 'quota_exceeded',
  // A retry of a YouTube post within 24 hours of its channel's daily upload
  // limit (`youtube-upload-limit.ts`, #3385).
  youtube_upload_limit: 'youtube_upload_limit',
  // Edit only: `newBoardName` on PATCH /posts/{id}, which Pinterest refused.
  pinterest_board_create_failed: 'pinterest_board_create_failed',
} as const;

/**
 * The drafts route still answers some refusals with the agent's sentence and
 * no code (`prepareDraft` for `caller: 'mcp'`, `normalizePlatformOptions`),
 * because the model reads them verbatim. These are the sentences that name an
 * account; every other sentence refuses an argument (a setting, a board id on
 * the wrong platform), which the API calls `invalid_option`.
 */
const ACCOUNT_SENTENCES = [/^Social account '[\s\S]*' not found in this workspace/, /^Account is bound to an unknown platform/];

const isCode = (value: string) => /^[a-z][a-z0-9_]*$/.test(value);

/**
 * The public reason for an engine refusal: a guard payload, a draft-builder
 * refusal, or a `createPosts` reason. A code missing from the table is
 * returned unchanged (1:1); the contract test fails when one reaches the API
 * undocumented.
 */
export function publicRefusalCode(refusal: { error?: unknown } | string): string {
  const error = typeof refusal === 'string' ? refusal : String(refusal.error ?? '');
  if (Object.prototype.hasOwnProperty.call(ENGINE_TO_PUBLIC, error)) {
    return ENGINE_TO_PUBLIC[error as keyof typeof ENGINE_TO_PUBLIC];
  }
  if (isCode(error)) return error;
  if (ACCOUNT_SENTENCES.some((pattern) => pattern.test(error))) return 'account_unresolved';
  return 'invalid_option';
}
