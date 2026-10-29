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
  'account_under_review',
  'workspace_limit',
  'storage_limit_reached',
  'role_forbidden',
  'invalid_body',
  'accounts_required',
  'too_many_accounts',
  'invalid_text',
  'invalid_texts',
  'invalid_media',
  'media_not_hosted',
  'media_not_in_library',
  'invalid_hashtags',
  'invalid_user_tags',
  'invalid_scheduled_for',
  'scheduled_for_in_past',
  'scheduled_for_too_far',
  'workspace_required',
  'workspace_not_found',
  'no_targets_accepted',
  'invalid_status',
  'invalid_limit',
  'invalid_cursor',
  'invalid_filter',
  'invalid_name',
  'invalid_website',
  'invalid_logo_url',
  'invalid_timezone',
  'invalid_preferred_times',
  'invalid_tag_outbound_links',
  'post_not_found',
  'post_already_published',
  'post_not_editable',
  'not_published',
  'comments_requires_upgrade',
  'comments_unsupported',
  'reconnect_for_comments',
  'campaign_not_found',
  'too_many_posts',
  'account_not_found',
  'account_inactive',
  'media_not_found',
  'media_in_use',
  'remote_http_error',
  'not_a_file',
  'unsupported_type',
  'too_large',
  'empty_file',
  'blocked_url',
  'fetch_timeout',
  'fetch_failed',
  'url_ingest_rate_limited',
  'platform_read_rate_limited',
  'storage_failed',
  'platform_error',
  'idempotency_in_flight',
  'idempotency_key_reused',
  'rate_limit_burst',
  'rate_limit_daily',
  'internal_error',
] as const

export const DOCUMENTED_REJECTION_REASONS = [
  'account_unresolved',
  'platform_not_available',
  'invalid_option',
  'tiktok_settings_need_the_creator',
  'unknown_pinterest_board',
  'pinterest_board_create_failed',
  'invalid_instagram_tag',
  'linkedin_company_wrong_platform',
  'linkedin_company_not_in_text',
  'linkedin_company_invalid',
  'linkedin_company_not_found',
  'linkedin_company_lookup_failed',
  'text_empty',
  'text_too_long',
  'too_many_mentions',
  'media_required',
  'unsupported_media',
  'video_too_long',
  'tiktok_privacy_required',
  'tiktok_choices_needed',
  'tiktok_creator_unavailable',
  'pinterest_board_required',
  'token_invalid',
  'token_refresh_failed',
  'account_pending_payment',
  'quota_exceeded',
  'daily_cap_reached',
  'schedule_queue_full',
  'duplicate_post',
  'posting_too_close',
  'x_link_requires_paid',
  'schedule_failed',
] as const

/**
 * Documented, never returned any more. `platform_not_available` refused an
 * account on a platform the API did not publish to; every platform is on the
 * API now. It stays in the table, marked deprecated, so an integration that
 * branches on it still finds it.
 */
export const DEPRECATED_REJECTION_REASONS: ReadonlyArray<(typeof DOCUMENTED_REJECTION_REASONS)[number]> = [
  'platform_not_available',
]
