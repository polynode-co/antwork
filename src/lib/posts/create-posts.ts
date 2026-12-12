import { randomUUID } from 'crypto';
import { threadPartsFor, threadPartsProblem, threadPartsProblemMessage } from '@/lib/platforms/common/thread-chain';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import {
  isMediaRequired,
  isTextRequired,
  publishTypeFor,
  findUnsupportedMediaForPlatform,
  findMediaMixProblemForUrls,
  findMediaCountProblem,
  mediaCountMessage,
  mediaMixMessage,
} from '@/lib/platforms/common/media-specs';
import {
  checkDurationSeconds,
  checkDurationTooShort,
  maxDurationSecondsFor,
  minDurationSecondsFor,
} from '@/lib/platforms/common/video-duration-check';
import { getMediaDurationsByUrl } from '@/lib/media/media-durations';
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations';
import { readXTextLimit } from '@/lib/platforms/x/subscription';
import { mentionLimitMessage, mentionLimitProblem } from '@/lib/platforms/common/mention-rules';
import { cashtagLimitMessage, cashtagLimitProblem } from '@/lib/platforms/common/cashtag-rules';
import { pinterestBoardBlocker } from '@/lib/posts/pinterest-board-gate';
import { dispatchRefusal } from '@/lib/posts/dispatch-guards';
import { createCachedLookups } from '@/lib/posts/post-readiness';
import { userTagsForPlatform } from '@/lib/posts/user-tags';
import type { UserTag } from '@/types/database';
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window';
import { validateTokensForScheduledDate, ensureTokensValidForScheduledDate } from '@/lib/services/token-validation-service';
import { commitPost, PostQuotaExceededError } from '@/lib/posts/commit-post';
import { postQuotaRefusalText } from '@/lib/posts/post-quota-wording';
import { dailyCapCode, dailyCapMessage, isDailyCapRefusal, type DailyCapRefusal } from '@/lib/posts/daily-cap';
import {
  findExactDuplicate,
  findSimilarRecent,
  loadRecentPosts,
  similarAmong,
  type RecentPost,
  type SimilarPost,
} from '@/lib/posts/similar-posts';
import { isPostingGuardRefusal, postingGuardMessage, YOUTUBE_NOT_ON_API_MESSAGE } from '@/lib/posts/posting-guards';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import type { QuotaSurface } from '@/lib/quota-helpers';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { emitPostEvent } from '@/lib/webhooks/emit';
import { queueSlack } from '@/lib/slack/deliver';
import { DRAFT_DELAY_SECONDS } from '@/lib/slack/types';

const adminDb = getAdminDb();

export const SUPPORTED_PLATFORMS: Platform[] = ['x', 'linkedin', 'facebook', 'threads', 'instagram', 'youtube', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack'];

/**
 * Fan-out, at the action layer only. Lifted out of `/api/posts/create` so more
 * than one surface can reach it — the composer, the MCP tools, and the public
 * API — without any of them owning the rules.
 *
 * One call can target N social accounts and writes N INDEPENDENT post
 * documents, each with its own flat `accountId` + `platform`, its own Cloud
 * Task and its own `platformStatus`, grouped by a shared `campaignId`. That
 * grouping is the only thing the N posts have in common.
 *
 * This is deliberately NOT the pre-2026-05-20 model, which put `platforms[]`,
 * `platformTexts` and `platformStatus[...].accountResults` inside a single
 * document. Those fields stay deleted. A post is still bound to exactly one
 * account; what changed is that one user action can create several of them.
 *
 * The consequence that shapes everything here: a target can fail on its own
 * without taking the others down. X refusing a 500-character body must not
 * stop the LinkedIn post, and one expired token must not block the three
 * healthy accounts next to it. So validation rejects TARGETS rather than
 * requests, and the result is a per-target array.
 *
 * **This function never early-returns and never throws for a per-target
 * failure.** It runs every stage, records what happened, and hands the caller
 * a result. Surfaces that need to collapse a total failure into a single
 * status code — which `/api/posts/create` does, because the compose page and
 * the MCP tool parse those bodies — read `emptiedAt` and `diagnostics` and
 * build their own response. That mapping is a property of the surface, not of
 * the domain, which is why it does not live here.
 */

/** Why a target didn't make it. */
export type RejectionReason =
  | 'account_unresolved'
  | 'media_required'
  | 'unsupported_media'
  | 'video_too_long'
  // Under the platform's floor (Instagram: 3 seconds).
  | 'video_too_short'
  // A frame rate or resolution the platform refuses, read off the file.
  | 'video_unsupported'
  // A file over the platform's size cap, or an Instagram feed image's aspect ratio.
  | 'media_too_large'
  | 'image_aspect_ratio'
  | 'text_empty'
  | 'text_too_long'
  | 'invalid_thread'
  | 'too_many_mentions'
  | 'too_many_cashtags'
  | 'token_invalid'
  | 'token_refresh_failed'
  | 'quota_exceeded'
  | 'daily_cap_reached'
  | 'schedule_queue_full'
  | 'account_limit_reached'
  | 'not_bound'
  | 'schedule_failed'
  | 'pinterest_board_required'
  // A Slack post with no channel, on an account with no default one.
  | 'slack_channel_required'
  // A person Instagram already refused to tag on this account (untaggable-users.ts).
  | 'instagram_tag_unavailable'
  // A pin link Pinterest already blocked as spam on this account (blocked-links.ts).
  | 'pinterest_link_blocked'
  // TikTok's per-post audience, which only the account owner may choose.
  | 'tiktok_privacy_required'
  // A stored setting the platform refuses (a YouTube spoken language that is not a code).
  | 'invalid_option'
  // Platform-standing guards, see posting-guards.ts.
  | 'duplicate_post'
  | 'posting_too_close'
  // An X post with a link from a free account: X bills links 13x.
  | 'x_link_requires_paid'
  // Past the plan's X fair-use ceiling, or a link past its included links with no credit.
  | 'x_fair_use_reached'
  | 'x_link_credits_needed'
  // YouTube on the REST API (`youtube-send-gate.ts`).
  | 'youtube_not_available_via_api';

/** A dispatch-guard refusal (`dispatch-guards.ts`) as a rejection reason the API documents. */
const GUARD_REASONS: Record<string, RejectionReason> = {
  over_character_limit: 'text_too_long',
  text_required: 'text_empty',
  media_required: 'media_required',
  unsupported_media: 'unsupported_media',
  video_too_long: 'video_too_long',
  video_too_short: 'video_too_short',
  video_unsupported: 'video_unsupported',
  media_too_large: 'media_too_large',
  image_aspect_ratio: 'image_aspect_ratio',
  tiktok_privacy_required: 'tiktok_privacy_required',
  slack_channel_required: 'slack_channel_required',
  instagram_tag_unavailable: 'instagram_tag_unavailable',
  pinterest_link_blocked: 'pinterest_link_blocked',
  invalid_thread: 'invalid_thread',
  invalid_option: 'invalid_option',
};

export interface ResolvedTarget {
  /** The value the caller sent: a social_account doc ID, or a bare platform name on the legacy path. */
  ref: string;
  /** Set only when a real social_accounts doc was found in this workspace. */
  accountId: string | null;
  platform: Platform | null;
  /** Display name for error copy: the account's name, else the platform. */
  label: string | null;
  /**
   * The account doc's `isActive`, when the caller resolved it. Only
   * `requireResolvedAccount` reads it: a disconnected account takes no post.
   */
  active?: boolean;
}

/**
 * One post to write: the account it goes to and what is its own. Entries are
 * positional, so one account can appear several times (MCP `create_post`
 * variants: alternative versions for the same account, each its own draft).
 *
 * Absent fields fall back to the request's shared `content` /
 * `platformMetadata`, which is how the web and API bodies are expressed.
 */
export interface CreatePostEntry {
  ref: string;
  text?: string;
  /** This post's own `platformMetadata`, keyed by its account id. Replaces the shared map. */
  platformMetadata?: Record<string, unknown>;
  /** Stored as given (already resolved by the caller). Replaces the shared `content.userTags`. */
  userTags?: UserTag[];
  hashtags?: string[];
  goal?: string;
  /** This post's own media (API `posts[].media`). Replaces the shared `content.mediaUrls`. */
  mediaUrls?: string[];
}

/** The web and API bodies (`targets` + `texts` keyed by ref) as entries. */
export function entriesFromTargets(targets: string[], texts: Record<string, string> = {}): CreatePostEntry[] {
  return targets.map(ref => (typeof texts[ref] === 'string' ? { ref, text: texts[ref] } : { ref }));
}

export interface TargetResult {
  ref: string;
  accountId: string | null;
  platform: Platform | null;
  postId?: string;
  /** `duplicate`: with `refuseDuplicates`, nothing was written; `duplicateOf` is the post it repeats. */
  status: 'queued' | 'rejected' | 'failed' | 'duplicate';
  reason?: RejectionReason;
  error?: string;
  /** A `docIdFor` draft that already existed: a retried request, nothing was written. */
  existing?: true;
  /** With `checkSimilar`: this account's near-duplicate posts from the last 30 days. Informational. */
  similarRecent?: SimilarPost[];
  /** With `refuseDuplicates`, on a `duplicate` result: the unsent post of this account with the same text and media. */
  duplicateOf?: { postId: string; status: string; at: string | null };
  /**
   * `queued` for approval, not for publishing: the workspace requires approval
   * (Agency), so the post is `pending_approval` with no Cloud Task until a
   * person approves it.
   */
  pendingApproval?: true;
}

/**
 * Which validation stage left no targets standing, or `null` if some survived.
 *
 * Load-bearing, and the reason it is not derivable from `diagnostics`. The
 * route this was lifted from returned the moment a stage emptied the list, so
 * with two targets — one failing on media, one on text — it answered with the
 * TEXT error, because the media stage still had a survivor when it finished.
 * Reading the diagnostics arrays in order would answer with the media error
 * instead. This records the stage that actually emptied it.
 */
export type EmptiedStage = 'media' | 'text' | 'token' | 'token_refresh' | 'pinterest_board' | null;

/** Everything a surface needs to rebuild its own error body. */
export interface CreatePostsDiagnostics {
  platformsMissingMedia: string[];
  unsupportedMediaErrors: string[];
  overLengthVideoErrors: string[];
  shortVideoErrors: string[];
  emptyTextTargets: string[];
  textValidationErrors: string[];
  tokenErrors: string[];
  failedAccounts: Array<{ accountId: string; accountName?: string; platform?: string; error: string }>;
  refreshFailedAccounts: string[];
  /** Pinterest targets refused because the account has no board to pin to. */
  pinterestBoardErrors: string[];
  /** Set on the first target refused by the plan limit. */
  quota?: PostQuotaExceededError['quota'];
  /** Set on the first target refused by its account's daily cap. */
  dailyCap?: DailyCapRefusal;
  /** Set on the first target whose post was written but could not be enqueued. */
  scheduleFailure?: { postId: string; message: string };
  /** Set on the first target that committed without an account to dispatch to. */
  notBound?: { postId: string };
}

export interface CreatePostsInput {
  /**
   * The authenticated principal, recorded as `createdBy`. The posts' `ownerId`
   * and quota are the workspace owner's (`workspaceBillingOwner`).
   */
  ownerId: string;
  workspaceId: string;
  /**
   * Account doc IDs, or bare platform names on the legacy path. Caller order is
   * preserved. Ignored when `entries` is given.
   */
  targets?: string[];
  /** One per post to write, in order. Defaults to `entriesFromTargets(targets, texts)`. */
  entries?: CreatePostEntry[];
  content: Record<string, unknown> | undefined;
  /** Per-account copy, keyed by the same ref as `targets`. Absent entries use the shared body. */
  texts?: Record<string, string>;
  scheduledDate: Date;
  isDraft: boolean;
  publishNow: boolean;
  /** The document's `status` field. Defaults to `'scheduled'`. */
  status?: string;
  platformMetadata?: unknown;
  /** Join an existing campaign. Omit to let a multi-target call mint one. */
  campaignId?: string;
  createdVia: 'web' | 'mcp' | 'api';
  surface: QuotaSurface;
  /**
   * Targets already resolved by the caller, to skip the batched read.
   *
   * The public API has to resolve them before it can validate `options`
   * against each target's platform, and resolving twice is a second Firestore
   * batch on every request for data that cannot change in between.
   */
  resolved?: Map<string, ResolvedTarget>;
  /**
   * Refuse a target that is not a real, active account in this workspace,
   * drafts included. Off for the web and API bodies, whose drafts may still
   * name a bare platform (the publish worker refuses those later). On for MCP:
   * a draft bound to no account is a post the model cannot send.
   */
  requireResolvedAccount?: boolean;
  /**
   * A deterministic document id per entry, drafts only. The write becomes
   * `doc(id).create()`, so a retried request (an agent that timed out after
   * Next committed) finds its posts instead of writing them twice.
   */
  docIdFor?: (index: number) => string;
  /** MCP: the draft carries a time the model proposed (`post_created.has_proposed_time`). */
  hasProposedTime?: boolean;
  /**
   * Answer each written post's near-duplicates on its account as
   * `similarRecent` (`findSimilarRecent`). One query per post, so it is on for
   * an explicit create (MCP, the API, the composer's create) and off for
   * draft autosaves.
   */
  checkSimilar?: boolean;
  /** Posts the near-duplicate check leaves out: the drafts this create replaces. */
  similarExcludeIds?: readonly string[];
  /**
   * Do not write an entry whose text (trimmed, whitespace collapsed, case
   * folded) and media equal an unsent post of its account (draft, scheduled,
   * pending approval) from the last 30 days: its result is `duplicate`, naming
   * that post (`findExactDuplicate`). MCP only: an agent that retries or
   * re-creates a draft it already made, then deletes the copy. A person in the
   * composer making a copy on purpose is not refused, nor an API integration,
   * whose retries carry an `Idempotency-Key`. Uses the `checkSimilar` read,
   * done once per account before the write instead of once per post after it.
   */
  refuseDuplicates?: boolean;
  /** With `refuseDuplicates`: when entry 0 is a duplicate, write nothing (create_post's versions of one post). */
  duplicateOfFirstStops?: boolean;
  /**
   * The drafts this create replaces (the composer sends a loaded draft as a
   * fresh post, then deletes the draft). Stored on each new post so an AI
   * asking for the deleted draft's id hears where it went (MCP get_post).
   * A pointer only: the posting guards and the daily cap never leave these
   * out, because the client names them and nothing checks it deletes them.
   * They need not: a draft is not committed, so no guard counts it, and the
   * composer edits and publishes a scheduled post in place
   * (`saveScheduledEdit`) instead of replacing it (2026-11-19).
   */
  replacesPostIds?: readonly string[];
}

export interface CreatePostsResult {
  /** Every target, in caller order, including the ones that were refused. */
  posts: TargetResult[];
  /** The subset that reached a Cloud Task (or a draft document). */
  queued: TargetResult[];
  campaignId?: string;
  emptiedAt: EmptiedStage;
  diagnostics: CreatePostsDiagnostics;
}

/**
 * Re-exported because every surface needs the rule while each phrases the
 * refusal its own way. Defined in `schedule-window.ts`, which has no imports.
 */
export { MAX_SCHEDULE_DAYS };

/**
 * Whether `scheduledDate` is past the owner's scheduling window. `maxDays`
 * comes from `ownerScheduleAheadDays`: Free's 30, or `null` on a paid plan,
 * which schedules any time.
 */
export function isBeyondScheduleHorizon(
  scheduledDate: Date,
  now: Date = new Date(),
  maxDays: number | null = MAX_SCHEDULE_DAYS,
): boolean {
  if (maxDays === null) return false;
  const max = new Date(now);
  max.setDate(max.getDate() + maxDays);
  return scheduledDate > max;
}

/**
 * Resolve every target in one batched read.
 *
 * This used to be up to three separate `social_accounts.doc(id).get()` calls
 * per target — once for the media rules, once for the character limit, once to
 * write the flat fields. At N targets that was 3N round trips for data that
 * cannot change mid-request.
 */
export async function resolveTargets(refs: string[], workspaceId: string): Promise<Map<string, ResolvedTarget>> {
  const resolved = new Map<string, ResolvedTarget>();
  const unique = Array.from(new Set(refs.filter((r): r is string => typeof r === 'string' && r.length > 0)));
  if (unique.length === 0) return resolved;

  let snapshots: Awaited<ReturnType<typeof adminDb.getAll>> = [];
  try {
    snapshots = await adminDb.getAll(...unique.map(ref => adminDb.collection('social_accounts').doc(ref)));
  } catch (err) {
    // error-reporting: log-only — falls back to treating each value as a
    // platform name, exactly as the per-target lookup used to on a throw.
    console.warn('[posts/create] batched account lookup failed:', err);
  }

  const byRef = new Map(snapshots.map(snap => [snap.id, snap]));

  for (const ref of unique) {
    const snap = byRef.get(ref);
    const data = snap?.exists ? snap.data() : undefined;

    if (data?.platform && data.workspaceId === workspaceId) {
      const platform = String(data.platform).toLowerCase() as Platform;
      resolved.set(ref, {
        ref,
        accountId: ref,
        platform: SUPPORTED_PLATFORMS.includes(platform) ? platform : null,
        label: data.accountName || platform,
      });
      continue;
    }

    // Legacy path: the caller sent a bare platform name rather than an account
    // doc ID. Validation still applies; the flat fields just don't get written,
    // which is what the publish worker keys off to refuse the post.
    const asPlatform = ref.toLowerCase() as Platform;
    if (SUPPORTED_PLATFORMS.includes(asPlatform)) {
      resolved.set(ref, { ref, accountId: null, platform: asPlatform, label: asPlatform });
      continue;
    }

    resolved.set(ref, { ref, accountId: null, platform: null, label: null });
  }

  return resolved;
}

/** A resolved target at its position in the request, with what is its own. */
type Target = ResolvedTarget & { index: number; entry: CreatePostEntry };

/** Firestore's ALREADY_EXISTS, the answer `create()` gives for an id that is taken. */
const ALREADY_EXISTS = 6;

/**
 * Write a draft under a fixed id. False when that id already holds a post of
 * this workspace's: the same request, retried, so the earlier write stands.
 */
async function createDraftOnce(postId: string, postData: Record<string, unknown>): Promise<boolean> {
  const ref = adminDb.collection('posts').doc(postId);
  try {
    await ref.create(postData);
    return true;
  } catch (error) {
    if ((error as { code?: unknown })?.code !== ALREADY_EXISTS) throw error;
    // error-reporting: log-only — a retried request finding its own draft.
    const existing = await ref.get();
    if (existing.data()?.workspaceId === postData.workspaceId) return false;
    throw error;
  }
}

/**
 * `post_created` for a draft the user's AI wrote. The composer fires it from
 * the browser for its own drafts, so only the MCP surface sends it from here,
 * with the properties the agent sent before the write moved to Next.js.
 */
async function capturePostCreated(
  ownerId: string,
  workspaceId: string,
  postId: string,
  postData: Record<string, unknown>,
  text: string,
  hasProposedTime: boolean,
): Promise<void> {
  await captureServer(
    ownerId,
    EVENTS.POST_CREATED,
    {
      via: 'mcp',
      platform: postData.platform ?? null,
      workspace_id: workspaceId,
      post_id: postId,
      // Always a draft: a time on it only proposes one.
      status: 'draft',
      scheduled: false,
      has_proposed_time: hasProposedTime,
      // Code points, as the agent counted.
      char_count: Array.from(text).length,
      has_campaign: Boolean(postData.campaignId),
    },
    { setOnce: { first_post_at: new Date().toISOString() } },
    { surface: 'mcp' },
  );
}

export async function createPosts(input: CreatePostsInput): Promise<CreatePostsResult> {
  const {
    ownerId,
    workspaceId,
    content,
    scheduledDate,
    isDraft,
    publishNow,
    status,
    platformMetadata,
    createdVia,
    surface,
  } = input;
  // Members are free: a post counts against the workspace owner's quota.
  const billingOwnerId = await workspaceBillingOwner(workspaceId, ownerId);

  const entries: CreatePostEntry[] = input.entries ?? entriesFromTargets(input.targets ?? [], input.texts);
  const targets = entries.map(e => e.ref);
  const textFor = (target: Target): string => {
    const override = target.entry.text;
    return typeof override === 'string' ? override : ((content?.text as string | undefined) ?? '');
  };
  const sharedMedia = (content?.mediaUrls as string[] | undefined) || [];
  /** This target's media: its entry's own, else the request's. */
  const mediaFor = (target: Target): string[] => target.entry.mediaUrls ?? sharedMedia;
  /**
   * This target's `platformMetadata`: its entry's own, else the shared map
   * (own entry when keyed by ref). A map keyed by any of this request's
   * targets is account-keyed, so a target with no entry of its own gets none
   * rather than its siblings' (an added LinkedIn account was given the X
   * version's `threadParts`, 2026-11-19). Only a map keyed by none of them is
   * passed through whole.
   */
  const metadataKeyedByTarget =
    !!platformMetadata && typeof platformMetadata === 'object' &&
    targets.some(ref => Object.prototype.hasOwnProperty.call(platformMetadata, ref));
  const metadataFor = (target: Target): unknown => {
    if (target.entry.platformMetadata !== undefined) return target.entry.platformMetadata;
    if (!platformMetadata || typeof platformMetadata !== 'object') return undefined;
    const own = (platformMetadata as Record<string, unknown>)[target.ref];
    if (own !== undefined) return { [target.ref]: own };
    return metadataKeyedByTarget ? undefined : platformMetadata;
  };

  const diagnostics: CreatePostsDiagnostics = {
    platformsMissingMedia: [],
    unsupportedMediaErrors: [],
    overLengthVideoErrors: [],
    shortVideoErrors: [],
    emptyTextTargets: [],
    textValidationErrors: [],
    tokenErrors: [],
    failedAccounts: [],
    refreshFailedAccounts: [],
    pinterestBoardErrors: [],
  };
  let emptiedAt: EmptiedStage = null;

  const resolved = input.resolved ?? (await resolveTargets(targets, workspaceId));

  // Targets still in the running, in the order the caller sent them. Keyed by
  // position, not ref: one account can take several entries.
  let viable: Target[] = entries
    .map((entry, index): Target | null => {
      // An empty ref on a draft is a draft with no account picked yet: the
      // composer saves half-written posts, and the account comes later.
      const target = resolved.get(entry.ref)
        ?? (isDraft && entry.ref === '' ? { ref: '', accountId: null, platform: null, label: null } : undefined);
      return target ? { ...target, index, entry } : null;
    })
    .filter((t): t is Target => !!t);

  const rejections = new Map<number, TargetResult>();
  const reject = (target: Target, reason: RejectionReason, error: string) => {
    rejections.set(target.index, {
      ref: target.ref,
      accountId: target.accountId,
      platform: target.platform,
      status: 'rejected',
      reason,
      error,
    });
    viable = viable.filter(t => t.index !== target.index);

    // Recorded at the point of refusal, because nothing downstream can.
    // A rejected target never becomes a post document, so it leaves no trace
    // in Firestore, and the publish worker it never reaches emits nothing
    // either. Without this, "the post only went to one of my two accounts"
    // is unanswerable after the fact — which is exactly what happened on
    // 2026-09-07.
    //
    // Deliberately not awaited: a target was already refused for a reason the
    // caller is about to be told, and blocking that response on an analytics
    // round trip would make the refusal slower than the success.
    void captureServer(ownerId, EVENTS.POST_TARGET_REJECTED, {
      workspace_id: workspaceId,
      platform: target.platform,
      // No account id and no message: the reason is the countable thing, and
      // an error string carries user copy into a property breakdown.
      reason,
      target_count: targets.length,
      created_via: createdVia,
    });
  };

  if (input.requireResolvedAccount) {
    for (const target of [...viable]) {
      if (!target.accountId || !target.platform || target.active === false) {
        reject(target, 'account_unresolved', 'This account is not connected to this workspace');
      }
    }
  }

  // YouTube is not on the public REST API, drafts included: every YouTube
  // upload is approved by its channel owner in Antwork or their AI chat
  // (`youtube-send-gate.ts`). The target fails alone.
  if (String(input.surface).startsWith('api')) {
    for (const target of [...viable]) {
      if (target.platform === 'youtube') reject(target, 'youtube_not_available_via_api', YOUTUBE_NOT_ON_API_MESSAGE);
    }
  }

  // CRITICAL: Validate media and text requirements BEFORE creating anything in
  // Firestore. A target that fails here is dropped from the batch and never
  // written.
  if (!isDraft && viable.length > 0) {
    // Every file any target carries, for the one durations read below.
    const allMedia = Array.from(new Set(viable.flatMap(mediaFor)));

    console.log('Validating media requirements:', {
      targetCount: viable.length,
      targets: viable.map(t => t.ref),
      mediaUrlsCount: allMedia.length,
    });

    // Video lengths, for the platform duration caps. Read once for the whole
    // call and only when a target platform actually has a cap we enforce and
    // there is media to measure — LinkedIn's 30-minute ceiling is not worth a
    // Firestore query.
    let mediaDurations: Map<string, number> | null = null;
    const durationsFor = async (): Promise<Map<string, number>> => {
      if (!mediaDurations) {
        mediaDurations = await getMediaDurationsByUrl(workspaceId, allMedia);
      }
      return mediaDurations;
    };

    for (const target of [...viable]) {
      const { platform, label, ref } = target;
      const mediaUrls = mediaFor(target);
      const hasMedia = mediaUrls.length > 0;

      // Couldn't determine the platform — an account ID that doesn't exist,
      // or belongs to another workspace. Previously this was silently skipped
      // and left for the publish endpoint to reject hours later, from a Cloud
      // Task, with nobody watching.
      if (!platform) {
        console.log(`Rejecting unresolved target: ${ref}`);
        reject(target, 'account_unresolved', 'This account is not connected to this workspace');
        continue;
      }

      const displayName = label || platform;
      const requiresMedia = isMediaRequired(platform);
      console.log(`Platform ${platform} (${displayName}): requiresMedia=${requiresMedia}, hasMedia=${hasMedia}`);

      if (requiresMedia && !hasMedia) {
        diagnostics.platformsMissingMedia.push(displayName);
        reject(target, 'media_required', `${displayName} requires an image or video to be attached`);
        continue;
      }

      // Reject attached media whose type the platform doesn't accept at all
      // (e.g. a PDF attached to an X post). X silently drops the upload otherwise.
      if (hasMedia) {
        const unsupported = findUnsupportedMediaForPlatform(platform, mediaUrls);
        if (unsupported.length > 0) {
          const types = Array.from(new Set(unsupported.map(u => u.mediaType))).join(', ');
          const message = `${displayName} does not support ${types} files`;
          diagnostics.unsupportedMediaErrors.push(message);
          reject(target, 'unsupported_media', message);
          continue;
        }

        // Photos and a video together, or two videos, on a platform whose post
        // is one or the other (Facebook). The publisher used to send the video
        // and drop the photos. Same reason code as above: the platform does not
        // accept what is attached, and the API's documented reasons stay put.
        const mix = findMediaMixProblemForUrls(platform, mediaUrls);
        if (mix) {
          const message = mediaMixMessage(platform, mix);
          diagnostics.unsupportedMediaErrors.push(message);
          reject(target, 'unsupported_media', message);
          continue;
        }

        // More files than the platform's publisher sends (a Telegram album
        // takes 10). Only that target fails; the others keep every file.
        const tooMany = findMediaCountProblem(platform, mediaUrls.length);
        if (tooMany) {
          const message = mediaCountMessage(platform, tooMany);
          diagnostics.unsupportedMediaErrors.push(message);
          reject(target, 'unsupported_media', message);
          continue;
        }
      }

      // Reject a video the platform will refuse for its length. Until now
      // this was measured inside the publisher, which meant the post was
      // written, scheduled, dispatched and downloaded before anyone learned
      // it could never publish — and by then the user had left.
      //
      // Only ever refuses on a duration we recorded at upload. An unknown
      // length falls through to the publisher's own check, exactly as before.
      if (hasMedia && (maxDurationSecondsFor(platform) || minDurationSecondsFor(platform))) {
        const durations = await durationsFor();
        let tooLong: string | null = null;
        let tooShort: string | null = null;
        for (const url of mediaUrls) {
          // Deliberately the platform's display name rather than the
          // account's: "YouTube Shorts accepts up to 3:00" names the rule,
          // and with two accounts on different platforms it is the only way
          // to tell which one refused.
          const problem = checkDurationSeconds(platform, durations.get(url));
          if (problem) { tooLong = problem; break; }
          tooShort = tooShort ?? checkDurationTooShort(platform, durations.get(url));
        }
        if (tooLong) {
          diagnostics.overLengthVideoErrors.push(tooLong);
          reject(target, 'video_too_long', tooLong);
          continue;
        }
        if (tooShort) {
          diagnostics.shortVideoErrors.push(tooShort);
          reject(target, 'video_too_short', tooShort);
          continue;
        }
      }
    }

    if (viable.length === 0) emptiedAt = 'media';
    if (viable.length > 0) console.log('✓ Media requirements validation passed');

    // Text, per target. With per-account copy this is genuinely a per-target
    // check: a body forked down to 250 characters passes on X while the
    // shared 1,500-character version passes on LinkedIn.
    for (const target of [...viable]) {
      const platform = target.platform!;
      const displayName = target.label || platform;
      const postText = textFor(target).trim();

      // A caption-optional platform (TikTok) or a story (Instagram, Facebook)
      // takes an empty body as-is; there is no length to check either.
      if (!postText) {
        if (!isTextRequired(platform, { publishType: publishTypeFor(metadataFor(target), target.ref, target.accountId), hasMedia: mediaFor(target).length > 0 })) continue;
        diagnostics.emptyTextTargets.push(displayName);
        reject(target, 'text_empty', 'Post text is required for all social platforms');
        continue;
      }

      // With media, Telegram's limit is the 1024-character caption one. An X
      // post over 280 reads its account once: a subscriber may post 25,000.
      const hasTargetMedia = mediaFor(target).length > 0;
      let validation = validateTextForPlatform(platform, postText, undefined, { hasMedia: hasTargetMedia });
      if (!validation.valid && platform === 'x' && target.accountId) {
        const accountLimit = await readXTextLimit(target.accountId);
        if (accountLimit) validation = validateTextForPlatform(platform, postText, accountLimit, { hasMedia: hasTargetMedia });
      }
      if (!validation.valid) {
        const message = `${displayName}: ${validation.error || `Text exceeds ${platform} character limit`}`;
        diagnostics.textValidationErrors.push(message);
        reject(target, 'text_too_long', message);
        continue;
      }
      // An X thread chain: every part within the limit, at most one link.
      // Keyed as the other per-account settings are read (`publishTypeFor`): the ref, then the account id.
      const refParts = threadPartsFor(metadataFor(target), target.ref);
      const chainParts = refParts.length ? refParts : threadPartsFor(metadataFor(target), target.accountId);
      const chain = threadPartsProblem(platform, chainParts, postText);
      if (chain) {
        const message = `${displayName}: ${threadPartsProblemMessage(platform, chain)}`;
        diagnostics.textValidationErrors.push(message);
        reject(target, 'invalid_thread', message);
        continue;
      }
      const mentions = mentionLimitProblem(platform, postText);
      if (mentions) {
        const message = `${displayName}: ${mentionLimitMessage(mentions)}`;
        diagnostics.textValidationErrors.push(message);
        reject(target, 'too_many_mentions', message);
        continue;
      }
      const cashtags = cashtagLimitProblem(platform, postText);
      if (cashtags) {
        const message = `${displayName}: ${cashtagLimitMessage(cashtags)}`;
        diagnostics.textValidationErrors.push(message);
        reject(target, 'too_many_cashtags', message);
      }
    }

    if (viable.length === 0 && !emptiedAt) emptiedAt = 'text';
    if (viable.length > 0) console.log('✓ Text validation passed for all targets');

    // The dispatch guards every other way into `scheduled` runs
    // (`dispatch-guards.ts`): what the checks above do not cover, such as a
    // TikTok post with no audience chosen, hashtags folded past the limit, or
    // a library file whose URL has no extension. After them, so a refusal
    // they already give keeps its reason and sentence. One set of library
    // reads for the whole call.
    const lookups = createCachedLookups();
    for (const target of [...viable]) {
      const metadata = metadataFor(target);
      const refusal = await dispatchRefusal(
        null,
        {
          platform: target.platform,
          accountId: target.accountId ?? target.ref,
          content: {
            text: textFor(target),
            hashtags: target.entry.hashtags ?? content?.hashtags,
            mediaUrls: mediaFor(target),
          },
          platformMetadata: metadata,
        },
        workspaceId,
        lookups
      );
      if (refusal) {
        const message = String(refusal.message ?? refusal.error);
        diagnostics.textValidationErrors.push(message);
        reject(target, GUARD_REASONS[String(refusal.error)] ?? 'unsupported_media', message);
      }
    }
    if (viable.length === 0 && !emptiedAt) emptiedAt = 'text';

    // Token health, per target. This used to 400 the whole request if any one
    // account was dead, which for a fan-out means a single stale LinkedIn
    // connection silently cancels the X and Threads posts next to it.
    const accountIds = viable.map(t => t.accountId).filter((id): id is string => !!id);

    if (accountIds.length > 0) {
      console.log(`Validating tokens for ${accountIds.length} account(s) before scheduling post...`);

      const tokenValidation = await validateTokensForScheduledDate(accountIds, scheduledDate);
      diagnostics.tokenErrors = tokenValidation.errors;
      const failedAccounts = tokenValidation.results
        .filter(r => !r.isValid)
        .map(r => ({
          accountId: r.accountId,
          accountName: r.accountName,
          platform: r.platform,
          error: r.error || 'Token is invalid',
        }));
      diagnostics.failedAccounts = failedAccounts;

      for (const failure of failedAccounts) {
        for (const target of viable.filter(t => t.accountId === failure.accountId)) {
          reject(target, 'token_invalid', failure.error);
        }
      }

      if (viable.length === 0 && !emptiedAt) emptiedAt = 'token';

      // Warnings mean the token is refreshable. Only refresh what's still in
      // the batch — an account already rejected above is nobody's problem.
      const survivingIds = viable.map(t => t.accountId).filter((id): id is string => !!id);
      if (tokenValidation.warnings.length > 0 && survivingIds.length > 0) {
        console.log(`Token warnings detected, attempting auto-refresh:`, tokenValidation.warnings);

        const refreshResult = await ensureTokensValidForScheduledDate(survivingIds, scheduledDate);

        if (refreshResult.failed > 0) {
          const refreshFailed = refreshResult.results.filter(r => !r.success).map(r => r.accountId);
          diagnostics.refreshFailedAccounts = refreshFailed;
          console.error(`❌ Failed to refresh ${refreshResult.failed} token(s):`, refreshFailed);

          for (const accountId of refreshFailed) {
            for (const target of viable.filter(t => t.accountId === accountId)) {
              reject(target, 'token_refresh_failed', 'Unable to refresh this account. Please reconnect it.');
            }
          }

          if (viable.length === 0 && !emptiedAt) emptiedAt = 'token_refresh';
        }

        if (refreshResult.refreshed > 0) {
          console.log(`✓ Successfully refreshed ${refreshResult.refreshed} token(s) before scheduling`);
        }
      } else if (tokenValidation.warnings.length === 0) {
        console.log('✓ All tokens are valid for scheduled date');
      }
    }
  }

  // Pinterest cannot publish a pin without a board. Checked after tokens so a
  // dead account is reported as that, not as "no boards". Drafts are exempt:
  // the user can still pick or create a board before scheduling.
  if (!isDraft) {
    for (const target of [...viable]) {
      if (target.platform !== 'pinterest' || !target.accountId) continue;
      // Same keying the write below uses: this target's own entry when the
      // caller keyed by ref, else the metadata as sent.
      const blocker = await pinterestBoardBlocker(target.accountId, metadataFor(target));
      if (blocker) {
        diagnostics.pinterestBoardErrors.push(blocker);
        reject(target, 'pinterest_board_required', blocker);
      }
    }
    if (viable.length === 0 && !emptiedAt) emptiedAt = 'pinterest_board';
  }

  // An agent re-creating a post it already drafted (`refuseDuplicates`). The
  // account's recent posts are read once here, before anything is written,
  // and answer `similarRecent` below too, so this costs no extra read.
  const duplicates = new Map<number, TargetResult>();
  let recentByAccount: Map<string, RecentPost[] | null> | null = null;
  /** This call's own documents (a retried request's drafts) and the drafts it replaces. */
  const ownIds = new Set<string>([
    ...(input.similarExcludeIds ?? []),
    ...(input.docIdFor ? entries.map((_, i) => input.docIdFor!(i)) : []),
  ]);
  if (input.refuseDuplicates) {
    const accountIds = Array.from(new Set(viable.map(t => t.accountId).filter((id): id is string => !!id)));
    recentByAccount = new Map(
      await Promise.all(
        accountIds.map(async id => [id, await loadRecentPosts({ workspaceId, accountId: id })] as const)
      )
    );
    for (const target of [...viable]) {
      const recent = target.accountId ? recentByAccount.get(target.accountId) : null;
      if (!recent) continue;
      const match = findExactDuplicate(textFor(target), mediaFor(target), recent.filter(p => !ownIds.has(p.id)));
      if (!match) continue;
      duplicates.set(target.index, {
        ref: target.ref,
        accountId: target.accountId,
        platform: target.platform,
        postId: match.id,
        status: 'duplicate',
        duplicateOf: { postId: match.id, status: match.status, at: match.at },
      });
      viable = viable.filter(t => t.index !== target.index);
    }
    if (input.duplicateOfFirstStops && duplicates.has(0)) viable = [];
  }

  // Group the fan-out. A single-target call gets no campaign — there is
  // nothing to group it with, and writing one would put a meaningless
  // utm_campaign on every link the post carries.
  const campaignId: string | undefined = input.campaignId
    ? input.campaignId
    : (viable.length > 1 ? randomUUID() : undefined);

  const results = new Map<number, TargetResult>([...rejections, ...duplicates]);
  /** Drafts this call created for an AI client or the API: `queueSlack` below. */
  const aiDraftIds: string[] = [];
  const resultFor = (target: Target, rest: Omit<TargetResult, 'ref' | 'accountId' | 'platform'>) =>
    results.set(target.index, { ref: target.ref, accountId: target.accountId, platform: target.platform, ...rest });

  // The write loop is deliberately sequential. On a capped plan every
  // `commitPost` transaction shares one read set — the same owner and cycle
  // range — so running them concurrently makes Firestore contend and retry
  // them serially anyway, with a real chance of exhausting the retries.
  //
  // A failure on one target records that target and CONTINUES. Returning
  // early here would strand the remaining targets as uncreated while the
  // ones already committed are live and about to publish.
  const writtenText = new Map<number, string>();
  for (const target of viable) {
    const now = Timestamp.now();
    const targetText = textFor(target);
    writtenText.set(target.index, targetText);
    const { entry } = target;

    // Built fresh per target. This was one shared mutable object that got
    // `accountId` / `platform` / `campaignId` assigned onto it, which in a
    // loop would leak the first target's binding into every later post.
    const targetContent: Record<string, unknown> = { ...(content || {}), text: targetText };
    // Structured mentions are per platform (a LinkedIn URN means nothing to
    // X), and this document is bound to one account. Keep only its own
    // platform's tags; when the platform is unknown (legacy bare-name refs
    // that did not resolve), leave them as sent rather than guess.
    if (entry.userTags !== undefined) {
      // The caller resolved this entry's tags for its account: kept as given.
      if (entry.userTags.length > 0) targetContent.userTags = entry.userTags;
      else delete targetContent.userTags;
    } else if (target.platform && Array.isArray(content?.userTags)) {
      const own = userTagsForPlatform(content.userTags as UserTag[], target.platform);
      if (own.length > 0) targetContent.userTags = own;
      else delete targetContent.userTags;
    }
    if (entry.hashtags !== undefined) targetContent.hashtags = entry.hashtags;
    if (entry.mediaUrls !== undefined) targetContent.mediaUrls = entry.mediaUrls;

    const postData: Record<string, unknown> = {
      workspaceId,
      // The workspace owner pays and carries the quota; `createdBy` is who wrote it.
      ownerId: billingOwnerId,
      content: targetContent,
      scheduledFor: Timestamp.fromDate(scheduledDate),
      status: status || 'scheduled',
      createdAt: now,
      updatedAt: now,
      createdBy: ownerId,
      updatedBy: ownerId,
      // Provenance, for the publish worker. It runs hours later from a Cloud
      // Task with only the doc to go on, so it cannot otherwise say whether a
      // published post was drafted in the composer, by the user's LLM, or by a
      // server calling the public API — the question the MCP-first thesis
      // rests on. `publishNow` is a request flag that isn't persisted anywhere
      // else, so "post now" and "schedule" are indistinguishable after the
      // fact without this.
      createdVia,
      publishTrigger: publishNow ? 'now' : 'scheduled',
    };

    // Keyed by account ID, so give each post only its own entry rather than
    // every sibling's. Anything not account-keyed is passed through whole.
    const ownMetadata = metadataFor(target);
    if (ownMetadata && typeof ownMetadata === 'object') postData.platformMetadata = ownMetadata;

    if (entry.goal) postData.goal = entry.goal;

    if (target.accountId && target.platform) {
      postData.accountId = target.accountId;
      postData.platform = target.platform;
    }

    if (campaignId) {
      postData.campaignId = campaignId;
    }

    if (input.replacesPostIds?.length) {
      postData.replacesPostIds = [...input.replacesPostIds];
    }

    let postId: string;
    if (isDraft) {
      // Drafts are free and never touch the quota, so they keep the plain write.
      let created = true;
      if (input.docIdFor) {
        postId = input.docIdFor(target.index);
        created = await createDraftOnce(postId, postData);
      } else {
        postId = (await adminDb.collection('posts').add(postData)).id;
      }
      resultFor(target, { postId, status: 'queued', ...(created ? {} : { existing: true as const }) });
      if (created && createdVia !== 'web') aiDraftIds.push(postId);
      if (created && createdVia === 'mcp') {
        await capturePostCreated(ownerId, workspaceId, postId, postData, targetText, !!input.hasProposedTime);
      }
      continue;
    }

    try {
      const committed = await commitPost({
        ownerId: billingOwnerId,
        workspaceId,
        toStatus: 'scheduled',
        deliverAt: scheduledDate,
        surface,
        fields: postData,
        publishNow: !!publishNow,
        actorId: ownerId,
      });
      postId = committed.postId;
      if (committed.status === 'pending_approval') {
        // Held for approval: accepted, with no task and no `post_scheduled`
        // until a person approves it (`approve-post.ts` replays the send).
        resultFor(target, { postId, status: 'queued', pendingApproval: true });
        continue;
      }
    } catch (error) {
      if (error instanceof PostQuotaExceededError) {
        // error-reporting: log-only — a plan limit refusal, answered with a 429 —
        // a product outcome, not a defect
        if (!diagnostics.quota) diagnostics.quota = error.quota;
        results.set(target.index, {
          ref: target.ref,
          accountId: target.accountId,
          platform: target.platform,
          status: 'rejected',
          reason: 'quota_exceeded',
          // Compose renders this straight into a toast, so it stays a human
          // sentence. The machine code lives in `reason`.
          error: postQuotaRefusalText(error.quota),
        });
        continue;
      }
      if (isDailyCapRefusal(error)) {
        // error-reporting: log-only — the account's daily cap, a product
        // outcome. This target fails alone; the rest of a campaign proceeds.
        if (!diagnostics.dailyCap) diagnostics.dailyCap = error;
        results.set(target.index, {
          ref: target.ref,
          accountId: target.accountId,
          platform: target.platform,
          status: 'rejected',
          reason: dailyCapCode(error),
          error: dailyCapMessage(error),
        });
        continue;
      }
      if (isPostingGuardRefusal(error)) {
        // error-reporting: log-only — a platform-standing refusal: a product
        // outcome. The target fails alone; the others still go.
        results.set(target.index, {
          ref: target.ref,
          accountId: target.accountId,
          platform: target.platform,
          status: 'rejected',
          // `youtube_consent_needed` never reaches the API (its YouTube targets are refused first).
          reason: error.code as RejectionReason,
          error: postingGuardMessage(error),
        });
        continue;
      }
      throw error;
    }

    const postRef = adminDb.collection('posts').doc(postId);

    // Single-account posts derive the platform from the bound account; we
    // wrote it above. Without one there is nothing to dispatch to.
    const platform = (postData.platform as string | undefined) ?? '';
    if (!platform) {
      if (!diagnostics.notBound) diagnostics.notBound = { postId };
      results.set(target.index, {
        ref: target.ref,
        accountId: target.accountId,
        platform: target.platform,
        postId,
        status: 'failed',
        reason: 'not_bound',
        error: 'Cannot schedule: post is not bound to a connected social account.',
      });
      continue;
    }

    try {
      const cloudTaskName = await CloudTasksService.schedulePost(postId, scheduledDate, platform, !!publishNow);
      await postRef.update({
        cloudTaskName,
        updatedAt: Timestamp.now(),
        updatedBy: ownerId,
      });
    } catch (taskError) {
      // Reported. Cloud Tasks is ours — queue name, IAM, the OIDC audience —
      // and when enqueueing fails the post is marked failed and simply never
      // publishes at the time the user chose. Nothing else surfaces that.
      await reportServerError(taskError, 'api.posts.create_cloud_task', {
        distinctId: ownerId,
      });

      // Update post status to indicate task creation failed
      await postRef.update({
        status: 'failed',
        errorMessage: 'Failed to schedule task',
        updatedAt: Timestamp.now(),
        updatedBy: ownerId,
      });

      // "We accepted your post and then lost it." The post exists, is
      // permanently dead, and the user was told it was scheduled. This is the
      // highest-signal churn event in the product and it emitted nothing.
      await captureServer(ownerId, EVENTS.POST_PUBLISH_FAILED, {
        post_id: postId,
        workspace_id: workspaceId,
        platform: postData.platform ?? null,
        reason: 'scheduling_failed',
        retryable: false,
        created_via: createdVia,
      });
      await emitPostEvent('post.failed', postId, workspaceId);

      const message = taskError instanceof Error ? taskError.message : 'Unknown error';
      if (!diagnostics.scheduleFailure) diagnostics.scheduleFailure = { postId, message };
      results.set(target.index, {
        ref: target.ref,
        accountId: target.accountId,
        platform: target.platform,
        postId,
        status: 'failed',
        reason: 'schedule_failed',
        error: message,
      });
      continue;
    }

    // The funnel's middle step. Emitted here rather than in the browser
    // because this is the single choke point every surface passes through —
    // the compose page, the MCP `create_post` tool, and the public API. A
    // browser-side event would miss every post an AI client scheduled.
    await captureServer(ownerId, EVENTS.POST_SCHEDULED, {
      post_id: postId,
      workspace_id: workspaceId,
      platform: postData.platform ?? null,
      // `publishNow` still goes through Cloud Tasks, so it is a scheduled
      // post with a zero delay rather than a separate path.
      publish_now: !!publishNow,
      campaign_id: campaignId ?? null,
      scheduled_for: scheduledDate.toISOString(),
    });
    // A publish-now is news when it lands (`post.published` / `post.failed`).
    if (!publishNow) await emitPostEvent('post.scheduled', postId, workspaceId);

    results.set(target.index, {
      ref: target.ref,
      accountId: target.accountId,
      platform: target.platform,
      postId,
      status: 'queued',
    });
  }

  // Caller order, so the client can line results up against the accounts it
  // sent without matching on IDs.
  const posts = entries.map((_, index) => results.get(index)).filter((r): r is TargetResult => !!r);

  // An AI's or an integration's drafts go to the workspace's Slack once they
  // have waited a few minutes unsent (`slack/deliver.ts` re-reads them, so one
  // the user published from the chat meanwhile is never posted). The composer's
  // own drafts are the person at the keyboard: nothing to tell them.
  if (aiDraftIds.length) await queueSlack('drafts', workspaceId, { postIds: aiDraftIds }, DRAFT_DELAY_SECONDS);

  if (input.checkSimilar) {
    await Promise.all(
      [...results.entries()].map(async ([index, r]) => {
        if (r.status !== 'queued' || !r.postId || !r.accountId || r.existing) return;
        const preloaded = recentByAccount?.get(r.accountId);
        if (preloaded !== undefined) {
          // Read before the write: add the posts this call wrote on the
          // account, which the old after-the-write read saw.
          if (!preloaded) return;
          const written: RecentPost[] = [...results.entries()]
            .filter(([i, o]) => i !== index && o.status === 'queued' && o.postId && !o.existing && o.accountId === r.accountId)
            .map(([i, o]) => ({
              id: o.postId!,
              text: writtenText.get(i) ?? '',
              status: isDraft ? 'draft' : 'scheduled',
              at: scheduledDate.toISOString(),
              media: [],
              createdAt: null,
            }));
          const excluded = new Set([...ownIds, r.postId]);
          const similar = similarAmong(writtenText.get(index) ?? '', [...preloaded.filter(p => !excluded.has(p.id)), ...written], new Set([r.postId]));
          if (similar.length) r.similarRecent = similar;
          return;
        }
        const similar = await findSimilarRecent({
          workspaceId,
          accountId: r.accountId,
          text: writtenText.get(index) ?? '',
          excludeId: r.postId,
          excludeIds: input.similarExcludeIds,
        });
        if (similar.length) r.similarRecent = similar;
      })
    );
  }

  return {
    posts,
    queued: posts.filter(p => p.status === 'queued'),
    campaignId,
    emptiedAt,
    diagnostics,
  };
}
