/**
 * The error codes and rejection reasons `/docs/api` describes, in table order.
 *
 * Lives outside the page because a Next page file may export only its page
 * fields, and because `api-docs-sync.test.ts` compares these lists against
 * what the route sources actually emit — in both directions, so an
 * undocumented code and a documented-but-dead one both fail the suite.
 */

/** Order of the error-code table: by status, then roughly by when a caller hits it. */
export const DOCUMENTED_ERROR_CODES = [
  'api_key_missing',
  'api_key_malformed',
  'api_key_unknown',
  'api_key_revoked',
  'insufficient_scope',
  'subscription_inactive',
  'invalid_body',
  'accounts_required',
  'too_many_accounts',
  'invalid_text',
  'invalid_texts',
  'invalid_media',
  'media_not_hosted',
  'invalid_scheduled_for',
  'scheduled_for_in_past',
  'scheduled_for_too_far',
  'workspace_required',
  'workspace_not_found',
  'invalid_option',
  'no_targets_accepted',
  'invalid_status',
  'invalid_limit',
  'invalid_cursor',
  'post_not_found',
  'idempotency_in_flight',
  'idempotency_key_reused',
  'rate_limit_burst',
  'rate_limit_daily',
  'internal_error',
] as const

export const DOCUMENTED_REJECTION_REASONS = [
  'account_unresolved',
  'platform_not_available',
  'text_empty',
  'text_too_long',
  'too_many_mentions',
  'media_required',
  'unsupported_media',
  'video_too_long',
  'token_invalid',
  'token_refresh_failed',
  'quota_exceeded',
  'daily_cap_reached',
  'schedule_queue_full',
  'duplicate_post',
  'posting_too_close',
  'schedule_failed',
] as const
