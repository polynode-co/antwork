// Database types for Antwork hierarchy
import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import type { ReachBasis } from '@/lib/metrics/metric-model';
import type { PaidPlan } from '@/lib/billing/entitlements';

export interface PostMetrics {
  likes: number;
  comments: number;
  shares: number;        // reposts/retweets/reshares
  impressions: number;   // views
  saves?: number;        // Instagram
  clicks?: number;       // LinkedIn
  bookmarks?: number;    // X
  reach?: number;        // Facebook/Instagram/LinkedIn
  linkClicks?: number;   // clicks to the post's destination URL
  profileVisits?: number; // profile visits driven by the post
  follows?: number;      // followers gained from the post
  watchTimeSeconds?: number; // total watch time across all views, seconds
  quotes?: number;       // X quote posts; also counted in `shares`
}

export interface PlatformMetrics {
  metrics: PostMetrics;
  fetchedAt: Date;
  platformPostId: string;
  /**
   * Counters carried forward from an earlier read because this one failed.
   *
   * Written by `applyMonotonicGuard` since it was introduced, and until now
   * declared nowhere and read by nothing — so a stale number was displayed
   * identically to a fresh measurement. The analytics read model surfaces these
   * as `unreadable`, with the `fetchedAt` date, rather than as fact.
   */
  degradedFields?: CumulativeMetricField[];
  /**
   * Counters whose meaning changed on this read, so they are not comparable
   * with the previous snapshot. Consumed by daily-rollup, which zeroes their
   * delta for that day. See the Instagram views migration.
   */
  rebasedFields?: CumulativeMetricField[];
  /**
   * What this row's reach-family number actually counts, where it varies per
   * read (X's scope, Facebook's object kind, a platform mid-migration).
   * Absent means "use the static capability table".
   */
  basis?: Partial<Record<CumulativeMetricField, ReachBasis>>;
  /**
   * Fields this post's type cannot have (watch time on a photo). Written from
   * the fetcher's `inapplicable`; the read model renders them as
   * `unsupported` / `not_available_for_type` rather than never fetched.
   */
  inapplicableFields?: CumulativeMetricField[];
}

export interface PlatformError {
  status: 'failed';
  statusCode?: number;
  errorMessage: string;
  actionableAdvice: string;
  /**
   * When the publish worker recorded this failure (a Firestore Timestamp).
   * Absent on failures written before 2026-11-25 and on the early refusals;
   * read by `youtubeUploadLimitHold`, which falls back to the post's `updatedAt`.
   */
  failedAt?: unknown;
}

export interface PlatformSuccess {
  status: 'success';
  /**
   * The platform's id for the post. On TikTok this is the publish id
   * (`v_pub_…`) until TikTok reveals the video id, then the video id; see
   * `tiktok/publish-status.ts`.
   */
  postId?: string;
  publishedUrl?: string;
  /** TikTok only: the Content Posting API `publish_id`, kept once the video id replaces it in `postId`. */
  publishId?: string;
  /**
   * X thread chains: the replies after `postId`, and where the chain stopped
   * if it did (`thread-chain.ts`). Absent on a single post.
   */
  thread?: { total: number; replyIds: string[]; failedPart?: number; errorMessage?: string };
  /**
   * TikTok only: `postId` was read without rounding (`parseTikTokStatusJson`).
   * Absent on ids stored before that, which the metrics refresh re-resolves.
   */
  videoIdExact?: boolean;
  /**
   * TikTok only: a public video TikTok took but has not made public yet, so
   * `postId` is still the publish id and there is no link. Removed when the
   * metrics refresh resolves the video id (`isTikTokProcessing`).
   */
  processing?: boolean;
}

/**
 * TikTok only: the video went to the creator's TikTok inbox (TikTok's
 * "upload to inbox" flow, the post's `sendToApp` setting), where they add a
 * sound and post it in the TikTok app. Not published: the post's `status` is
 * `waiting_in_app`, and nothing that reads `success` counts it.
 */
export interface PlatformSentToApp {
  status: 'sent_to_app';
  /** The Content Posting API `publish_id`, to ask TikTok whether it was posted. */
  publishId: string;
}

export interface User {
  /**
   * Which pricing world this user lives in. Read it through
   * `resolveBillingModel`, never raw: an absent value is resolved from the
   * document's `createTime`, and a document born after the plans launch is
   * `plans` whatever it stores.
   */
  billingModel?: 'legacy' | 'usage' | 'plans';
  /**
   * Free / Pro / Business / Scale / Agency plans (`billingModel: 'plans'`), written
   * server-side only: the no-card trial's end, and the paid subscription the
   * Stripe webhook mirrors (`proPlan` names which plan). `entitlements.ts`
   * reads them.
   */
  proTrialEndsAt?: Date;
  /**
   * When the trial began (the sign-up, a chosen trial, or the migration), so
   * the trial emails can say how long it was. Server-side only.
   */
  proTrialStartedAt?: Date;
  /**
   * The paid plan the no-card trial gives (`builder` | `business` | `scale` |
   * `agency`); absent means Pro (`PLANS.trialPlan`). Changing it never moves
   * `proTrialEndsAt`, and `proTrialEndsAt` is never deleted, so it records
   * that the account's one trial has been used. Server-side only.
   */
  trialPlan?: 'builder' | 'business' | 'scale' | 'agency';
  /**
   * The founding offer for users who were here before the plans: until this
   * date, a yearly Pro, Business, Scale or Agency checkout takes `PLANS.foundingOffer`'s
   * coupon (50% off the first year), and so does a monthly payer's switch to
   * yearly (`changePaidPlan`). Stamped by the plans migration
   * (`--founding-offer`); cleared once a yearly plan is live.
   */
  foundingOfferEndsAt?: Date;
  /**
   * Until when a user moved from the old model keeps it: Free's accounts,
   * unlimited posts (`activeGraceEnd`). Set by the plans migration.
   */
  freeGraceEndsAt?: Date;
  /** When the founding offer's 7-day reminder went out (`sweepFoundingOffers`); it goes once. */
  foundingOfferEndingNotifiedAt?: Date;
  /** When the grace's 3-day notice went out (`sweepFreeGrace`); it goes once. */
  freeGraceEndingNotifiedAt?: Date;
  /** When the grace's day-of notice went out (`sweepFreeGrace`); it goes once. */
  freeGraceEndsTodayNotifiedAt?: Date;
  /** When the grace's end held the queue past Free (`sweepFreeGrace`); latches it. */
  freeGraceEndedAt?: Date;
  proSubscriptionId?: string;
  proStatus?: string;
  proInterval?: 'month' | 'year';
  proPlan?: PaidPlan;
  proCancelAtPeriodEnd?: boolean;
  /**
   * When a plan the user chose to end ended and held the queue past Free
   * (`syncProSubscription`, #3399). The in-app "you're on Free" notice reads it.
   */
  proPlanEndedAt?: Date;
  /** A downgrade waiting for the renewal: the plan and period it moves to (`scheduleDowngrade`). */
  proScheduledPlan?: PaidPlan;
  proScheduledInterval?: 'month' | 'year';
  /** Per billing period, before tax, after discounts (cents). */
  proAmountCents?: number;
  proCurrentPeriodEnd?: Date;
  /**
   * A paid plan given for free (`compPlan` in `entitlements.ts`): its limits
   * and features, never billed, no trial and no founding offer. Set by hand or
   * by the plans migration (`--comp=<uid>:<plan>`).
   */
  compPlan?: PaidPlan;
  /**
   * Connected accounts included before per-account billing starts.
   *
   * Absent means `FREE_ACCOUNT_ALLOWANCE`; `null` means unlimited, which is how
   * an account is comped. Set by hand; there is deliberately no UI for it.
   */
  accountAllowance?: number | null;
  /** The per-account usage subscription, distinct from the legacy plan one. */
  accountSubscriptionId?: string;
  id: string;
  email: string;
  displayName: string;
  photoURL?: string;
  createdAt: Date;
  updatedAt: Date;
  subscriptionStatus: 'active' | 'trialing' | 'canceled' | 'past_due';
  stripeCustomerId?: string;
}

export interface Workspace {
  id: string;
  name: string;
  /** Brand website URL (formerly stored on brand_dna.brandIdentity.website). */
  website?: string;
  /** Workspace logo (formerly stored on brand_dna.brandIdentity.branding.logo). */
  logoUrl?: string;
  /**
   * Monotonic counter bumped whenever brand-identifying fields (name,
   * website, logoUrl, settings) change. Surfaced in MCP responses so
   * host-memory caches can invalidate when it differs.
   */
  brandVersion?: number;
  ownerId: string; // User ID who owns this workspace
  // Read by every Firestore rule and workspace query. The owner, plus anyone
  // who accepted an invite (`lib/workspaces/invites.ts`).
  members: string[];
  /** When each invited member joined, keyed by uid. Absent for the owner. */
  memberJoinedAt?: Record<string, Date>;
  /**
   * Each invited member's role, keyed by uid (`lib/workspace-access.ts`). The
   * owner has none: they are always the owner. A missing entry is an editor.
   * Only enforced when the owner is on Agency.
   */
  memberRoles?: Record<string, 'admin' | 'editor'>;
  createdAt: Date;
  updatedAt: Date;
  // Soft-delete fields
  deletedAt?: Date;       // When soft-delete was initiated
  deletedBy?: string;     // userId who deleted
  purgeAfter?: Date;      // deletedAt + 30 days — hard-delete deadline
  isActive?: boolean;     // false = soft-deleted (undefined/true = active, backward-compatible)
  settings: {
    socialMediaConnections: {
      x?: boolean;
      linkedin?: boolean;
      facebook?: boolean;
      threads?: boolean;
      youtube?: boolean;
      instagram?: boolean;
      tiktok?: boolean;
      pinterest?: boolean;
      bluesky?: boolean;
      discord?: boolean;
      mastodon?: boolean;
      telegram?: boolean;
      google_business?: boolean;
      slack?: boolean;
    };
    // Selected social accounts for posting (account IDs from social_accounts collection)
    selectedSocialAccounts?: {
      linkedin?: string[]; // Array of LinkedIn account IDs to post from
      x?: string[];
      facebook?: string[];
      threads?: string[];
      youtube?: string[];
      instagram?: string[];
      tiktok?: string[];
      pinterest?: string[];
      bluesky?: string[];
      discord?: string[];
      mastodon?: string[];
      telegram?: string[];
      google_business?: string[];
      slack?: string[];
    };
    defaultPostingSchedule?: {
      timezone: string;
      preferredTimes: string[]; // Array of time strings like "09:00", "18:00"
    };
    /**
     * Append UTM parameters to links on this workspace's own `website` when a
     * post publishes, so a click stops arriving as "direct".
     *
     * Off by default, deliberately. This rewrites text a person wrote, and
     * doing that silently is a trust problem — it has to be a choice. Only
     * own-domain links are touched, author-set parameters are never
     * overwritten, and a post that would breach the platform's character limit
     * ships untagged rather than failing. See `src/lib/social-utm.ts`.
     */
    tagOutboundLinks?: boolean;
    /**
     * Hold every send for a person to approve (Agency only; set from the web
     * app, never MCP or the API, so the agent cannot switch its own gate off).
     * Inert when the owner's plan has no approvals.
     */
    requireApproval?: boolean;
  };
}

/** What the sender asked for when a send was held: publish now, or at a time (ISO 8601). */
export type ApprovalIntent = { kind: 'at'; at: string } | { kind: 'now' };

/**
 * A post's approval (Agency). `approved` lets `commitPost` through, retries
 * included, until the post's text, media or account change.
 */
export interface PostApproval {
  state: 'pending' | 'approved' | 'changes_requested';
  /**
   * `youtube_consent`: a YouTube send held for the channel owner's yes
   * (`platforms/youtube/consent.ts`), decided by any member who may send
   * posts, on any plan. Absent: an Agency approval (`requireApproval`).
   */
  kind?: 'youtube_consent';
  requestedAt: Date;
  /** Who sent it. */
  requestedBy: string;
  decidedAt?: Date;
  /** A member's uid, or `client:<linkId>` from a client link. */
  decidedBy?: string;
  decidedVia?: 'app' | 'client_link';
  /** With `changes_requested`: what to change. */
  note?: string;
  intent: ApprovalIntent;
}

/** Structured mention/tag for platform-specific tagging */
export interface UserTag {
  /** Username or display name (e.g. "johndoe", "Acme Corp"). For a LinkedIn mention, the exact name LinkedIn links. */
  username: string;
  /** LinkedIn Page vanity name ("acme-corp"), also accepted as `@acme-corp` in the text. */
  handle?: string;
  /** Platform-specific identifier. LinkedIn URN (urn:li:person:xxx or urn:li:organization:xxx), Instagram username, etc. */
  platformId?: string;
  /** Which platform this tag applies to. If omitted, applies to all platforms on the post. */
  platform?: 'linkedin' | 'instagram' | 'x' | 'facebook' | 'threads' | 'tiktok' | 'youtube' | 'pinterest' | 'bluesky' | 'discord' | 'mastodon' | 'telegram' | 'google_business' | 'slack';
  /** Tag type — mention inserts @name in text, photo_tag tags user in image (Instagram only) */
  type?: 'mention' | 'photo_tag';
  /** Position coordinates for Instagram photo tags (0.0 to 1.0) */
  x?: number;
  y?: number;
  /** Instagram: which carousel image the tag sits on (0-based); absent = the first. */
  mediaIndex?: number;
}


export interface ScheduledPost {
  id: string;
  workspaceId: string; // Reference to workspace
  ownerId: string; // User ID who owns this post
  content: {
    text: string;
    hashtags?: string[];
    mentions?: string[];
    /** Structured mentions for platform-specific tagging (LinkedIn annotations, Instagram user_tags) */
    userTags?: UserTag[];
    mediaUrls?: string[];
  };
  scheduledFor: Date;
  /**
   * Single-account binding. Each post targets exactly one social_account doc
   * by its Firestore ID. `platform` is derived from the account at write time.
   */
  accountId?: string;
  platform?: 'x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest' | 'bluesky' | 'discord' | 'mastodon' | 'telegram' | 'google_business' | 'slack';
  /** Optional opaque grouping ID for related drafts (cross-account variants of one idea). */
  campaignId?: string;
  /**
   * `pending_approval`: a send held until a person approves it (Agency,
   * `settings.requireApproval`); `approval` says what was asked. Only
   * `commitPost` writes it, never a caller's `status` (`updatePost` allowlist).
   * `waiting_in_app`: a TikTok post sent to the creator's TikTok app to finish
   * there (`sendToApp`); only the publish route writes it, and it is never
   * published or counted as published (`PlatformSentToApp`).
   */
  status: 'draft' | 'scheduled' | 'published' | 'failed' | 'pending_approval' | 'waiting_in_app';
  /** The approval this post is waiting on or was given (`approval-gate.ts`, `approve-post.ts`). */
  approval?: PostApproval;
  /**
   * YouTube: the channel owner's consent to upload this exact version
   * (`platforms/youtube/consent.ts`). Written only by `commitPost`; void once
   * the video, title, description, visibility, made-for-kids or disclosure change.
   */
  youtubeConsent?: {
    versionHash: string;
    source: 'chat' | 'app' | 'composer';
    userId: string;
    client?: string | null;
    at: Date;
    recordId?: string;
  };
  /**
   * Which surface authored this post. Read by the publish worker, which runs
   * later from a Cloud Task with only the document to go on and otherwise
   * cannot attribute a publish to the composer vs. the user's LLM.
   * `api` is the REST API (`/api/v1/posts`). Absent on posts created before
   * this shipped.
   */
  createdVia?: 'web' | 'mcp' | 'api';
  /**
   * Whether the user asked to publish immediately or at a future time. Both
   * paths write `status: 'scheduled'` and go through Cloud Tasks, so they are
   * otherwise indistinguishable once the request is over.
   */
  publishTrigger?: 'now' | 'scheduled' | 'retry';
  /**
   * Who re-queued a failed post, set with `publishTrigger: 'retry'` by
   * `requeueFailedPost`: the web's Retry, the user's AI (`mcp`), the REST API,
   * the Slack button, or Antwork's own retry of a failure on its side
   * (`internal_retry`).
   */
  retrySurface?: 'web' | 'mcp' | 'api' | 'slack' | 'internal_retry';
  /** Cloud Tasks task name for cancellation. Single task per post (single-account). */
  cloudTaskName?: string;
  /**
   * When the post's Cloud Task ran out of attempts.
   *
   * Cloud Tasks has no dead-letter queue: once `max_attempts` is spent the task
   * is discarded and the queue keeps nothing. This is the dead-letter record —
   * set only when the attempts were genuinely exhausted, never when a permanent
   * error gave up early, so it separates "the transport kept failing" from "the
   * platform said no". Set alongside `status: 'failed'`, so a dead-lettered
   * post stays replayable through the normal retry path.
   */
  deadLetteredAt?: Date;
  /** The task that died, from `X-CloudTasks-TaskName`. Last trace it existed. */
  deadLetteredTaskName?: string | null;
  /**
   * A copy with no Cloud Tasks queue (`publishesWithoutQueue`): the last
   * delivery `/api/cron/publish-due` sent for this post's current
   * `scheduledFor` (`for`), its attempt and when. Stands in for the queue's
   * own retry count; a new `scheduledFor` starts again at attempt 0.
   */
  queuelessDispatch?: { for: Date; attempt: number; at: Date };
  /**
   * Set when the post failed for good on Antwork's side in a way that clears
   * by itself once we fix it (`isRecoverableOnOurSide`, e.g. our X app's
   * monthly spend cap). The hourly retry-our-side-failures cron requeues it
   * for `OUR_SIDE_RETRY_WINDOW_MS` after `firstAt` (`kind` can widen it).
   * `retryAfter` holds it back until then: a YouTube upload waiting on our
   * project's daily allowance, or held back for its paid reserve
   * (`takeYouTubeUploadSlot`, #3493), retries after the next midnight Pacific,
   * and reads as waiting, not failed (`waitingUntil`). Deleted on any other
   * failure and on publishing, so only an our-side failure is ever retried.
   * The one hold that is not ours: LinkedIn's daily share limit
   * (`linkedin_share_limit`, #3628), sent again once, 24 hours after the
   * refusal; kept through that send, so a second refusal is final.
   */
  ourSideFailure?: { firstAt: Date; attempts: number; kind?: 'youtube_upload_quota' | 'linkedin_share_limit'; retryAfter?: Date };
  createdAt: Date;
  updatedAt: Date;
  createdBy: string; // User ID who created this post
  updatedBy: string; // User ID who last updated this post
  publishedAt?: Date;
  /** When a `waiting_in_app` post's video reached the creator's TikTok app. */
  sentToAppAt?: Date;
  errorMessage?: string;
  // Planning labels from content plan
  theme?: string; // e.g., "Product Education"
  postFocus?: string; // Free text (1-2 sentences) describing the post focus
  planPostNumber?: number | null;
  // New planning labels
  goal?: string; // e.g., "Educate", "Entertain", "Start a conversation"
  voice?: string; // e.g., "Expert", "Casual", "Bold / opinionated"
  targetAudience?: string; // Target audience segment for this post
  // Per-platform publishing status
  platformStatus?: {
    x?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    linkedin?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    facebook?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    threads?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    youtube?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    instagram?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    tiktok?: 'success' | 'failed' | PlatformError | PlatformSuccess | PlatformSentToApp;
    pinterest?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    bluesky?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    discord?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    mastodon?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    telegram?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    google_business?: 'success' | 'failed' | PlatformError | PlatformSuccess;
    slack?: 'success' | 'failed' | PlatformError | PlatformSuccess;
  };
  // Per-platform engagement metrics (likes, comments, shares, impressions)
  platformMetrics?: {
    x?: PlatformMetrics;
    linkedin?: PlatformMetrics;
    facebook?: PlatformMetrics;
    instagram?: PlatformMetrics;
    threads?: PlatformMetrics;
    youtube?: PlatformMetrics;
    tiktok?: PlatformMetrics;
    pinterest?: PlatformMetrics;
    bluesky?: PlatformMetrics;
    discord?: PlatformMetrics;
    mastodon?: PlatformMetrics;
    telegram?: PlatformMetrics;
    google_business?: PlatformMetrics;
    slack?: PlatformMetrics;
  };
  metricsUpdatedAt?: Date;
  // Soft-delete marker for published posts whose analytics we want to preserve.
  // When set, the post is hidden from lists but metrics_history is kept.
  deletedAt?: Date;
  deletedBy?: string;
  // Per-platform record of successful platform-side deletions (LinkedIn/X/etc.).
  // Populated by /api/posts/delete/[platform] Cloud Tasks workers.
  platformDeletedAt?: {
    x?: Date;
    linkedin?: Date;
    facebook?: Date;
    instagram?: Date;
    threads?: Date;
    youtube?: Date;
    tiktok?: Date;
    pinterest?: Date;
    bluesky?: Date;
    discord?: Date;
    mastodon?: Date;
    telegram?: Date;
    google_business?: Date;
    slack?: Date;
  };
  /**
   * What happened to the first comment (`platformMetadata[accountId].firstComment`),
   * written by the publish route after the post went out. Absent when none was
   * set. A `failed` here never means the post failed.
   */
  firstCommentStatus?: {
    status: 'posted' | 'skipped' | 'failed';
    commentId?: string;
    reason?: string;
    message?: string;
    at?: Date;
  };
  // Platform-specific metadata (e.g., Pinterest board IDs per account)
  platformMetadata?: {
    [accountId: string]: {
      boardId?: string; // For Pinterest accounts
      [key: string]: unknown; // Allow other platform-specific metadata
    };
  };
}

export interface SocialAccount {
  id: string;
  workspaceId: string; // Workspace ID this account belongs to
  // The workspace owner, who pays for the account. Not who connected it:
  // members are free, so an account a member connects is billed to the owner.
  ownerId: string;
  connectedBy?: string; // User ID of the member who last connected it (absent before teams)
  platform: 'x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest' | 'bluesky' | 'discord' | 'mastodon' | 'telegram' | 'google_business' | 'slack';
  accountId: string; // Platform-specific account ID (Page ID for Facebook, Instagram User ID, etc.)
  accountName: string; // Display name on the platform
  accountHandle: string; // @username or handle
  accountType?: 'personal' | 'organization' | 'page'; // Type of account (for LinkedIn, Facebook, etc.)
  profileImageUrl?: string;
  /**
   * Usable right now. Set false by a user disconnect AND, at ~18 other sites,
   * automatically when a token dies — every platform publisher and token
   * module under `src/lib/platforms`, plus the token-refresh and
   * connection-health services. It is therefore NOT a billing signal: an expired token would
   * stop the charge and a reconnect would restart it. Use `billingState`.
   */
  isActive: boolean;
  /**
   * Whether this account occupies a paid slot. Written only by deliberate
   * user action — connect, disconnect, delete — and never by a publisher or a
   * token refresher.
   *
   * Absent on documents created before this field existed; treat missing as
   * `billable` when `isActive`, which is what the backfill does.
   *
   *   pending_payment  connected, but the checkout for it has not completed.
   *                    Holds the OAuth tokens so the connection survives the
   *                    trip to Stripe, and MUST NOT be publishable.
   *   billable         occupies a paid slot.
   *   released         the user gave it back.
   *   abandoned        the checkout expired; tokens are discarded.
   *   paused           above the Free/Pro plan's account limit (a trial ended
   *                    or Pro was cancelled). Keeps its tokens, MUST NOT
   *                    publish, and comes back when the user upgrades.
   */
  billingState?: 'pending_payment' | 'billable' | 'released' | 'abandoned' | 'paused';
  /** The Checkout session a `pending_payment` account is waiting on. */
  pendingCheckoutSessionId?: string;
  /**
   * Rewritten on every reconnect, so it is "last connected", not "first".
   * Kept as-is because the UI shows it; use `firstConnectedAt` for anything
   * that needs a stable origin date.
   */
  connectedAt: Date;
  /** Set once and never rewritten, unlike `connectedAt`. */
  firstConnectedAt?: Date;
  lastSyncAt?: Date;
  accessToken?: string; // Encrypted
  refreshToken?: string; // Encrypted
  /** Set by `publicSocialAccount` in place of the token, which the browser never receives. */
  hasRefreshToken?: boolean;
  /**
   * Set by GET /api/workspace/[id]/social-accounts, never stored: the network
   * would refuse this account's first comment until it is reconnected (#3371).
   */
  firstCommentNeedsReconnect?: boolean;
  expiresAt?: Date;
  /**
   * When the REFRESH token dies, for platforms where it has a life of its own.
   *
   * `expiresAt` is the access token and rolls forward on every refresh;
   * this does not move, because refreshing does not extend it. Set once at the
   * OAuth callback and never rewritten. See `lib/socials/refresh-token-ceiling`.
   */
  refreshTokenExpiresAt?: Date;
  tokenHealthStatus?: 'healthy' | 'expiring_soon' | 'expired' | 'needs_reconnection'; // Token health status
  /** Settings of the account's last published post that pre-fill the next. See `lib/platforms/post-defaults.ts`. */
  postDefaults?: Record<string, string | boolean>;
  lastHealthCheckAt?: Date; // Last time token health was validated
  /** YouTube only: its stored data goes from this moment (`lib/youtube-data/stamp.ts`). Removed once it has. */
  youtubeDataDeleteAfter?: Date;
  /** The day it has to be gone by. */
  youtubeDataDeleteBy?: Date;
  youtubeDataDeleteReason?: string;
  /** Set when it was deleted; cleared by a reconnect. */
  youtubeDataDeletedAt?: Date;
  /** When a reader last pressed Refresh for this account's metrics (`manualRefreshAccounts`); its rest is counted from here. */
  metricsRefreshRequestedAt?: Date;
  /**
   * Consecutive health sweeps that found this connection dead and beyond our
   * power to refresh. Reset to 0 by any healthy check or successful refresh.
   *
   * Exists so the nightly warning has an end. Past `MAX_WARNING_SWEEPS` the
   * health-check cron stops emitting `social_account_token_expiring` for this
   * account — see `lib/socials/reconnect-warning`. It is NOT a disable flag and
   * nothing outside that cron reads it: the account stays `isActive`, stays on
   * the Socials page and keeps its Reconnect button.
   *
   * Absent on documents written before this field existed; treat missing as 0.
   */
  unrecoverableSweeps?: number;
  /**
   * Last time Instagram refused this account's refresh with its "log in to
   * www.instagram.com and follow the instructions" checkpoint. The account is
   * kept publishable (the token works again once the owner clears it); this
   * only records when it was last seen. See `token-refresh-service`. Also the
   * mark for the same Meta checkpoint on Threads and on a Facebook Page
   * (`platform-hold.ts`).
   */
  instagramCheckpointAt?: Date;
  /** Instagram restricted the account, subcode 2207050 (`platform-hold.ts`); cleared by the next successful publish. */
  instagramRestrictedAt?: Date;
  /** X restricted the account (`platform-hold.ts`); cleared by the next successful publish. */
  xRestrictedAt?: Date;
  /**
   * Facebook last refused this Page's access token for an upload
   * (`lib/platforms/facebook/page-token-refusal.ts`, #3659). A second refusal
   * after it, with no publish or reconnect between, is a reconnect. Cleared by
   * the next successful publish.
   */
  facebookPageTokenRefusedAt?: Date;
  /**
   * Pinterest refused Antwork's app access to the account (403, code 6410),
   * seen at connect or publish (`platform-hold.ts`). Wording only: nothing is
   * held. Cleared by a reconnect whose boards lookup answers, or a successful publish.
   */
  pinterestAppAccessRefusedAt?: Date;
  /**
   * When Instagram last blocked this account's actions ("to protect our
   * community"). Its posts are held for a day after it without calling
   * Instagram, which could extend the block; cleared by the next publish that
   * succeeds. See `platform-hold.ts`.
   */
  instagramActionBlockedAt?: Date;
  /**
   * When TikTok last refused a video for this account's app because too many
   * wait there. Posts sent to the app stop for a minute after it without
   * calling TikTok (`platforms/tiktok/pending-share-hold.ts`).
   */
  tiktokPendingShareLimitAt?: Date;
  webhookUrl?: string; // Webhook URL for platforms that support webhooks
  /**
   * Instagram only: how it was connected, which decides the Graph host
   * (`platforms/instagram/graph-host.ts`). `instagram_business_login` is
   * Instagram Login (graph.instagram.com, 60-day token refreshed in place);
   * `unified_login` is Meta's Unified Login (graph.facebook.com, a system-user
   * token that never expires); `facebook_login` the old Page-linked connect.
   */
  loginType?: 'instagram_business_login' | 'unified_login' | 'facebook_login';
  facebookPageId?: string; // Facebook Page ID (for Instagram accounts connected via Facebook)
  facebookPageName?: string; // Facebook Page name (for Instagram accounts connected via Facebook)
  mainAccessToken?: string; // Main access token (for Instagram accounts connected via Facebook Pages)
  appScopedUserId?: string; // App-scoped user ID (for Facebook/Instagram/Threads data deletion matching)
  /**
   * Bluesky only: the account's PDS (`https://…`), where every authenticated
   * AT Protocol call goes. Resolved from the DID document at connect, so a
   * self-hosted PDS works. `accountId` is the DID, `accountHandle` the handle.
   */
  pdsUrl?: string;
  /**
   * Discord only: the channel and server the webhook posts into, read from
   * the webhook at connect and used to build message links. `accountId` is the
   * webhook id and `accessToken` its token (the secret half of the URL).
   */
  discordChannelId?: string;
  discordGuildId?: string;
  /**
   * Mastodon only: the account's server, as an https origin
   * (`https://mastodon.social`). Every API call for the account goes there.
   * `accountId` is `<server host>:<account id>`, because a numeric account id
   * is only unique on its own server; `accountHandle` is `name@host`.
   */
  instanceUrl?: string;
  /**
   * Mastodon only: the server's own post limit
   * (`configuration.statuses.max_characters`, read at connect; 500 by
   * default). The publisher holds a post to it.
   */
  maxCharacters?: number;
  /**
   * X only: the account's X subscription (`subscription_type` on users/me:
   * `Basic`, `Premium`, `PremiumPlus` or `None`), read at connect and on the
   * daily follower read. Any tier but `None` posts up to 25,000 characters
   * (`accountTextLimit`); absent means not read yet, held to 280.
   */
  xSubscriptionType?: string;
  /**
   * X only: when X last refused a post over 280 from this account ("cannot
   * create Posts longer than 280 characters") although `xSubscriptionType`
   * said subscriber (#3415). Holds the account to 280 for 30 days, or until
   * the daily read sees the tier change (`isXLongPostHeld`).
   */
  xLongPostRefusedAt?: unknown;
  /**
   * Google Business Profile only: the Business Profile account that holds the
   * location (`accounts/123`), which the v4 `localPosts` path needs alongside
   * it. `accountId` is the location's own id (the `456` of `locations/456`);
   * the access and refresh tokens are the Google user's, the same on every
   * location connected in one consent.
   */
  googleBusinessAccountName?: string;
  /** Google Business Profile only: the location's language, sent as each post's `languageCode`. */
  googleBusinessLanguageCode?: string;
  /**
   * Google Business Profile only: the location's address line, shown under
   * its name (without "@") so two branches can be told apart. A location has
   * no handle, so `accountHandle` is empty.
   */
  googleBusinessAddress?: string;
  /**
   * Slack only: one account is one Slack workspace. `accountId` is the team
   * id (`T…`) and `accountName` the workspace's name; `accessToken` is the
   * connecting person's user token (`xoxp-…`), so posts appear as them, not
   * as a bot. The channel is chosen per post (`platformMetadata[id].channelId`).
   * The team's URL (`https://acme.slack.com/`) builds message links.
   * `slackChannelName` is only on accounts connected before 2026-11-05, one
   * channel each, whose `accountId` was that channel (`slack/channels.ts`).
   */
  slackTeamId?: string;
  slackTeamName?: string;
  slackTeamUrl?: string;
  slackChannelName?: string;
  /** The Slack user the token belongs to (`U…`). */
  slackUserId?: string;
  /**
   * Slack only: the channel a post with no channel of its own goes to, the
   * one this account's last published post went to (`slack/channels.ts`).
   * Absent until a first post names one.
   */
  defaultChannelId?: string;
  defaultChannelName?: string;
  /** Slack only: a pre-2026-11-05 account's own channel, where its posts from then went. */
  slackLegacyChannelId?: string;
  // The voice-profile fields (voiceAnalysis, voiceProfileStatus,
  // voicePostCount, lastVoiceSyncAt, voiceGenerationStartedAt) were dropped
  // from this type when the extraction pipeline was removed. The data is left
  // in Firestore untouched — nothing reads or writes it now, and typing it
  // would invite something to start again.
}

// In-memory type for posts fetched back from a platform.
export interface PlatformPost {
  id: string;
  workspaceId: string;
  socialAccountId: string;
  platform: SocialAccount['platform'];
  platformPostId: string;
  text: string;
  mediaType?: 'text' | 'image' | 'video' | 'carousel' | 'reel';
  engagementMetrics?: { likes?: number; comments?: number; shares?: number; views?: number };
  publishedAt: Date;
  /**
   * Set when the post is not published yet: the network will publish it at
   * this time (YouTube: a private video with a `status.publishAt` ahead).
   * `publishedAt` is then the upload time, not a publish.
   */
  scheduledFor?: Date;
  fetchedAt: Date;
  permalink?: string;
  /** The post's files where the platform's read gives them (`platform-post-media.ts`). */
  mediaUrls?: string[];
  /**
   * The network's own preview image of the post (a video's cover or
   * thumbnail, else its first image), from the same read. Never returned as
   * is: `fetchPlatformPosts` turns it into a signed `previewUrl` (`preview-url.ts`).
   */
  previewImageUrl?: string;
  /** A video's length in seconds, where the network's read gives it. */
  durationSeconds?: number;
}

// Helper types for creating new documents
export interface CreateScheduledPostData {
  workspaceId: string;
  content: ScheduledPost['content'];
  scheduledFor: Date;
  accountId?: string;
  platform?: ScheduledPost['platform'];
}

// Hierarchy query types
export interface UserHierarchy {
  user: User;
  workspaces: Workspace[];
}

