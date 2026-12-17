import type { PlatformError, PlatformSuccess } from '@/types/database';
import { approvalSummary, type ApprovalSummary } from '@/lib/posts/approval-summary';
import type { UserTag } from '@/types/database';
import { withTagUrls } from '@/lib/posts/tagged-mentions';
import { platformHold, platformHoldPayload } from '@/lib/socials/platform-hold';
import { youtubeChannelUrl } from '@/lib/platforms/display-handle';
import { waitingUntil } from '@/lib/posts/our-side-failure';
import { isTikTokProcessing } from '@/lib/platforms/tiktok/post-url';

/**
 * Internal documents to public JSON.
 *
 * Every `/api/v1` response goes through here, and the reason it is one module
 * rather than a few inline `map`s is the omissions. `social_accounts` carries
 * `accessToken` and `refreshToken`; `posts` carries `cloudTaskName`,
 * `deadLetteredTaskName` and the raw `platformStatus` union. None of those are
 * a customer's business, and every one of them would leak by default from a
 * route that spread the document and deleted what it remembered to.
 *
 * So these functions build the public shape field by field. Nothing reaches a
 * caller that is not named here, and `api-v1-serialize.test.ts` asserts that
 * for the fields that would actually hurt.
 */

/** Firestore Timestamp, Date, or absent. */
function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && 'toDate' in value) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

export interface PublicPost {
  object: 'post';
  id: string;
  workspaceId: string;
  accountId: string | null;
  platform: string | null;
  campaignId: string | null;
  /** The goal it was tagged with (Educate, Promote, …). */
  goal: string | null;
  status: string;
  text: string;
  mediaUrls: string[];
  /** Tagged accounts and companies, each with its page as `url` when one can be built. */
  userTags: Array<UserTag & { url?: string }>;
  scheduledFor: string | null;
  publishedAt: string | null;
  /** The post on the platform, once it exists. */
  publishedUrl: string | null;
  platformPostId: string | null;
  /**
   * True on a published TikTok video TikTok is still processing or reviewing:
   * it has no link yet, and `platformPostId` is TikTok's publish id until the
   * video id arrives (`isTikTokProcessing`).
   */
  processing: boolean;
  /**
   * Populated only on a failure, and only with sentences — never a stack.
   * `advice` is the platform-specific next step ("reconnect this account"),
   * which is the difference between a caller retrying and a caller guessing.
   * `waitingUntil`: the post is not failed but held, for YouTube's daily
   * upload allowance to reset or for its one send after LinkedIn's daily
   * share limit (#3628), and Antwork sends it on its own after then
   * (`waitingUntil` in our-side-failure.ts).
   */
  error: { message: string; advice: string | null; waitingUntil?: string } | null;
  /**
   * Its approval, when the workspace requires one: a draft with
   * `changes_requested` carries the reviewer's `note` (`approval-summary.ts`).
   */
  approval: ApprovalSummary | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/**
 * Pull the per-platform outcome out of `platformStatus`.
 *
 * That field is a union of a bare string and two object shapes, which is fine
 * internally and unpublishable as-is.
 */
function readPlatformStatus(
  platformStatus: unknown,
  platform: string | null,
): {
  publishedUrl: string | null;
  platformPostId: string | null;
  error: string | null;
  advice: string | null;
} {
  const empty = { publishedUrl: null, platformPostId: null, error: null, advice: null };
  if (!platform || !platformStatus || typeof platformStatus !== 'object') return empty;

  const entry = (platformStatus as Record<string, unknown>)[platform];
  if (!entry) return empty;
  if (typeof entry === 'string') return empty;
  if (typeof entry !== 'object') return empty;

  const status = (entry as { status?: string }).status;
  if (status === 'success') {
    const ok = entry as PlatformSuccess;
    return {
      publishedUrl: ok.publishedUrl ?? null,
      platformPostId: ok.postId ?? null,
      error: null,
      advice: null,
    };
  }

  const failed = entry as PlatformError;
  return {
    publishedUrl: null,
    platformPostId: null,
    error: typeof failed.errorMessage === 'string' ? failed.errorMessage : null,
    advice: typeof failed.actionableAdvice === 'string' ? failed.actionableAdvice : null,
  };
}

/** `clientNames`: the deciding client links' names (`clientLinkNames`), else `decidedBy` reads `client`. */
export function serializePost(
  id: string,
  data: Record<string, unknown>,
  clientNames: Map<string, string> = new Map(),
): PublicPost {
  const platform = (data.platform as string | undefined) ?? null;
  const content = (data.content as Record<string, unknown> | undefined) ?? {};
  const outcome = readPlatformStatus(data.platformStatus, platform);

  const errorMessage =
    outcome.error ?? (typeof data.errorMessage === 'string' ? data.errorMessage : null);
  const waiting = waitingUntil(data);

  return {
    object: 'post',
    id,
    workspaceId: String(data.workspaceId ?? ''),
    accountId: (data.accountId as string | undefined) ?? null,
    platform,
    campaignId: (data.campaignId as string | undefined) ?? null,
    goal: typeof data.goal === 'string' && data.goal ? data.goal : null,
    status: String(data.status ?? 'draft'),
    text: typeof content.text === 'string' ? content.text : '',
    mediaUrls: Array.isArray(content.mediaUrls) ? (content.mediaUrls as string[]) : [],
    userTags: withTagUrls(content.userTags),
    scheduledFor: toIso(data.scheduledFor),
    publishedAt: toIso(data.publishedAt),
    publishedUrl: outcome.publishedUrl,
    platformPostId: outcome.platformPostId,
    processing:
      data.status === 'published' &&
      !!platform &&
      isTikTokProcessing((data.platformStatus as Record<string, unknown> | undefined)?.[platform]),
    error: errorMessage
      ? { message: errorMessage, advice: outcome.advice, ...(waiting ? { waitingUntil: waiting.toISOString() } : {}) }
      : null,
    approval: approvalSummary(data.approval, clientNames, toIso),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export interface PublicAccount {
  object: 'account';
  id: string;
  workspaceId: string;
  platform: string;
  name: string;
  handle: string | null;
  accountType: string | null;
  active: boolean;
  /**
   * Whether the connection is usable, so a caller can spot a dead account
   * before a post fails on it rather than after.
   */
  tokenHealth: string;
  connectedAt: string | null;
  /** A platform holding a working connection (an Instagram checkpoint or action block), with what to do. */
  platformHold?: Record<string, unknown>;
  /** YouTube only: the channel's public URL, to tell a brand channel from the personal one. */
  channelUrl?: string;
}

export function serializeAccount(id: string, data: Record<string, unknown>): PublicAccount {
  return {
    object: 'account',
    id,
    workspaceId: String(data.workspaceId ?? ''),
    platform: String(data.platform ?? ''),
    name: String(data.accountName ?? ''),
    handle: (data.accountHandle as string | undefined) ?? null,
    accountType: (data.accountType as string | undefined) ?? null,
    active: data.isActive !== false,
    tokenHealth: String(data.tokenHealthStatus ?? 'unknown'),
    connectedAt: toIso(data.connectedAt),
    ...holdField(data),
    ...channelField(data),
  };
}

function channelField(data: Record<string, unknown>): { channelUrl?: string } {
  const channelUrl = youtubeChannelUrl(data);
  return channelUrl ? { channelUrl } : {};
}

function holdField(data: Record<string, unknown>): { platformHold?: Record<string, unknown> } {
  const hold = platformHold(data);
  return hold ? { platformHold: platformHoldPayload(hold) } : {};
}

export interface PublicWorkspace {
  object: 'workspace';
  id: string;
  name: string;
  website: string | null;
  logoUrl: string | null;
  /** The posting timezone set in the workspace, when there is one. */
  timezone: string | null;
  /** Preferred posting times, `HH:MM` in `timezone`. */
  preferredTimes: string[];
  /** Whether links to the workspace's own website get UTM tags when a post publishes. */
  tagOutboundLinks: boolean;
  /**
   * Bumped whenever the identity (name, website, logo) or settings change, so
   * a caller caching them knows when to refresh.
   */
  brandVersion: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export function serializeWorkspace(id: string, data: Record<string, unknown>): PublicWorkspace {
  const settings = (data.settings as Record<string, unknown> | undefined) ?? {};
  const schedule = (settings.defaultPostingSchedule as Record<string, unknown> | undefined) ?? {};
  return {
    object: 'workspace',
    id,
    name: String(data.name ?? ''),
    website: typeof data.website === 'string' && data.website ? data.website : null,
    logoUrl: typeof data.logoUrl === 'string' && data.logoUrl ? data.logoUrl : null,
    timezone: typeof schedule.timezone === 'string' && schedule.timezone ? schedule.timezone : null,
    preferredTimes: Array.isArray(schedule.preferredTimes)
      ? schedule.preferredTimes.filter((t): t is string => typeof t === 'string')
      : [],
    tagOutboundLinks: settings.tagOutboundLinks === true,
    brandVersion: typeof data.brandVersion === 'number' ? data.brandVersion : 0,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export interface PublicMedia {
  object: 'media';
  id: string;
  workspaceId: string;
  /** What `media` on a post takes. */
  url: string;
  name: string;
  type: string;
  size: number;
  /** Measured at upload for videos; null when unknown. */
  durationSec: number | null;
  uploadedAt: string | null;
}

export function serializeMedia(id: string, data: Record<string, unknown>): PublicMedia {
  return {
    object: 'media',
    id,
    workspaceId: String(data.workspaceId ?? ''),
    url: String(data.url ?? ''),
    name: String(data.name ?? ''),
    type: String(data.type ?? ''),
    size: typeof data.size === 'number' ? data.size : 0,
    durationSec: typeof data.durationSeconds === 'number' ? data.durationSeconds : null,
    uploadedAt: toIso(data.uploadedAt),
  };
}
