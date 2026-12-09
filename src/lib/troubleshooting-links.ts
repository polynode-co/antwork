import type { PlatformError } from '@/types/database';
import {
  isXSpendCap,
  isYouTubeProjectUploadQuota,
  isYouTubeUploadLimit,
} from '@/lib/platforms/common/error-parser';
import { failureKind } from '@/lib/posts/failure-kind';

/**
 * Where each failure a person can meet is explained: a page under
 * `/docs/troubleshooting` and the section anchor on it.
 *
 * The anchors are the `id`s in `docsTroubleshooting.<page>.sections` (both
 * locales share them), so a link from the app, an email, an MCP answer
 * (`agent-service/app/mcp/help_links.py` keeps the same table for the MCP
 * codes) or a REST error lands on the case it is about.
 * `test/unit/troubleshooting-links.test.ts` fails on an anchor that no section
 * carries.
 */

const BASE = '/docs/troubleshooting';

export const TROUBLESHOOTING_PAGES = {
  hub: BASE,
  connect: `${BASE}/connect-account`,
  instagramConnect: `${BASE}/instagram-connect`,
  facebookConnect: `${BASE}/facebook-connect`,
  instagram: `${BASE}/instagram-disconnected`,
  postFailed: `${BASE}/post-failed`,
  media: `${BASE}/media`,
  autopilot: `${BASE}/autopilot`,
  disconnected: `${BASE}/account-disconnected`,
  signIn: `${BASE}/sign-in`,
  planLimits: `${BASE}/plan-limits`,
  comments: `${BASE}/comments`,
} as const;

/** Platforms with their own section on the post-failed page; the rest share `other-networks`. */
const POST_FAILED_PLATFORM_SECTIONS = new Set([
  'instagram',
  'tiktok',
  'x',
  'youtube',
  'facebook',
  'pinterest',
  'linkedin',
  'threads',
]);

/** Platforms with their own section on the account-disconnected page. */
const DISCONNECTED_PLATFORM_SECTIONS: Record<string, string> = {
  x: 'x',
  twitter: 'x',
  youtube: 'youtube',
  tiktok: 'tiktok',
  linkedin: 'linkedin',
  facebook: 'facebook',
  pinterest: 'pinterest',
  threads: 'pinterest',
};

/** Where a connect that failed on the network's side is explained, per platform. */
export function connectHelpPath(platform: string): string {
  const page = TROUBLESHOOTING_PAGES.connect;
  // Instagram and Facebook have their own guides (`connect-guides.ts`).
  if (platform === 'instagram') return TROUBLESHOOTING_PAGES.instagramConnect;
  if (platform === 'facebook') return TROUBLESHOOTING_PAGES.facebookConnect;
  if (platform === 'youtube') return `${page}#youtube`;
  if (platform === 'bluesky' || platform === 'discord' || platform === 'mastodon' || platform === 'telegram') return `${page}#others`;
  return `${page}#window-closed`;
}

/** Where a comments refusal (`CommentsUnsupportedReason`, or a reconnect) is explained. */
export function commentsHelpPath(reason: string): string {
  const page = TROUBLESHOOTING_PAGES.comments;
  switch (reason) {
    case 'no_comments_api':
    case 'discord_webhook':
    case 'telegram_bot':
      return `${page}#no-api`;
    case 'linkedin_personal':
      return `${page}#linkedin-personal`;
    case 'story':
      return `${page}#story`;
    case 'reconnect':
    case 'reconnect_for_comments':
      return `${page}#reconnect`;
    case 'comments_requires_upgrade':
      return `${page}#plan`;
    default:
      // coming_soon, youtube_comments_scope, meta_reply_permission, meta_comments_permission
      return `${page}#not-yet`;
  }
}

/** Where to reconnect an account of this platform: Instagram has its own page. */
export function reconnectHelpPath(platform: string): string {
  if (platform === 'instagram') return TROUBLESHOOTING_PAGES.instagram;
  const section = DISCONNECTED_PLATFORM_SECTIONS[platform];
  return `${TROUBLESHOOTING_PAGES.disconnected}#${section ?? 'reconnect'}`;
}

/**
 * The section that explains a failed post, from what the publish route stored
 * on it. The specific causes people meet most go to their own section; the
 * rest to the platform's section, which lists that platform's reasons.
 */
export function postFailureHelpPath(
  platform: string,
  error: Pick<PlatformError, 'statusCode' | 'errorMessage' | 'actionableAdvice'>,
): string {
  const p = platform === 'twitter' ? 'x' : platform;
  const message = error.errorMessage || '';
  const page = TROUBLESHOOTING_PAGES.postFailed;
  if (p === 'youtube' && (isYouTubeProjectUploadQuota(message) || /upload allowance for antwork/i.test(message))) {
    return `${page}#youtube-allowance`;
  }
  if (p === 'youtube' && isYouTubeUploadLimit(message)) return `${page}#youtube`;
  if (p === 'x' && (isXSpendCap(message) || error.statusCode === 402)) return `${page}#x-monthly-limit`;
  const kind = failureKind(p, error);
  if (kind === 'reconnect') return reconnectHelpPath(p);
  if (kind === 'retry' && /fetch failed|temporar|servers|internal error|retried automatically/i.test(`${message} ${error.actionableAdvice ?? ''}`)) {
    return `${page}#temporary`;
  }
  return `${page}#${POST_FAILED_PLATFORM_SECTIONS.has(p) ? p : 'other-networks'}`;
}

/**
 * The REST API's error codes a person can act on, and where each is explained.
 * Sent as `doc_url` beside the message (`src/lib/api-v1/errors.ts`).
 */
export const API_ERROR_HELP: Readonly<Record<string, string>> = {
  post_quota_exceeded: `${TROUBLESHOOTING_PAGES.planLimits}#posts`,
  quota_exceeded: `${TROUBLESHOOTING_PAGES.planLimits}#posts`,
  social_account_limit_reached: `${TROUBLESHOOTING_PAGES.planLimits}#accounts`,
  account_limit_reached: `${TROUBLESHOOTING_PAGES.planLimits}#accounts`,
  daily_cap_reached: `${TROUBLESHOOTING_PAGES.planLimits}#daily`,
  schedule_queue_full: `${TROUBLESHOOTING_PAGES.planLimits}#queue`,
  posting_too_close: `${TROUBLESHOOTING_PAGES.planLimits}#spacing`,
  duplicate_post: `${TROUBLESHOOTING_PAGES.planLimits}#spacing`,
  scheduled_for_in_past: `${TROUBLESHOOTING_PAGES.planLimits}#schedule-window`,
  scheduled_for_too_far: `${TROUBLESHOOTING_PAGES.planLimits}#schedule-window`,
  analytics_requires_upgrade: `${TROUBLESHOOTING_PAGES.planLimits}#analytics`,
  storage_limit_reached: `${TROUBLESHOOTING_PAGES.planLimits}#storage`,
  x_link_requires_paid: `${TROUBLESHOOTING_PAGES.postFailed}#x-links`,
  x_link_credits_needed: `${TROUBLESHOOTING_PAGES.postFailed}#x-links`,
  x_fair_use_reached: `${TROUBLESHOOTING_PAGES.postFailed}#x-links`,
  tiktok_privacy_required: `${TROUBLESHOOTING_PAGES.postFailed}#tiktok`,
  tiktok_choices_needed: `${TROUBLESHOOTING_PAGES.postFailed}#tiktok`,
  media_required: `${TROUBLESHOOTING_PAGES.media}#required`,
  media_not_hosted: `${TROUBLESHOOTING_PAGES.media}#login`,
  reconnect_required: `${TROUBLESHOOTING_PAGES.disconnected}#reconnect`,
  account_needs_reconnect: `${TROUBLESHOOTING_PAGES.disconnected}#reconnect`,
  reconnect_for_comments: `${TROUBLESHOOTING_PAGES.comments}#reconnect`,
  comments_requires_upgrade: `${TROUBLESHOOTING_PAGES.comments}#plan`,
  comments_unsupported: `${TROUBLESHOOTING_PAGES.comments}#no-api`,
};

/** `path` as an absolute antwork.io URL, in the reader's locale (for emails and API answers). */
export function troubleshootingUrl(path: string, locale?: string): string {
  return `https://antwork.io${locale === 'es' ? '/es' : ''}${path}`;
}

/** `{ doc_url }` for a REST error code that has a troubleshooting section, else nothing: spread it into an error body. */
export function apiErrorDocUrl(code: string): { doc_url?: string } {
  const path = API_ERROR_HELP[code];
  return path ? { doc_url: troubleshootingUrl(path) } : {};
}
