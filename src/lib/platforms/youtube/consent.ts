import { createHash } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { getMediaDurationsByUrl } from '@/lib/media/media-durations';
import { detectMediaTypeFromUrl } from '@/lib/media/media-types';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import type { ApprovalIntent, PostApproval } from '@/types/database';
import { readYouTubeConfig } from './config';
import { youtubeApprovalUrl } from './approval-url';
import { notifyYouTubeConsentPending } from './consent-notify';

/**
 * Per-upload consent for YouTube.
 *
 * Every YouTube upload is approved by the channel's owner before it happens,
 * for the exact version that goes out: the video, title, description,
 * visibility, made-for-kids and the altered-or-synthetic disclosure
 * (`youtubeConsentVersion`). A later change to any of them voids the consent;
 * a new time does not. A consented post that is scheduled goes out at its time.
 *
 * Where a consent comes from (`source`):
 * - `chat`: the user said yes in their AI conversation to the summary the
 *   send returned (`youtube_consent_needed`, MCP `youtube_consent`);
 * - `app`: the user tapped Approve on Antwork's YouTube approval page;
 * - `composer`: the user clicked Publish or Schedule in the web composer.
 *
 * `commitPost` asks `youtubeSendGate` before every schedule or publish of a
 * YouTube post, and the publish worker checks again before the upload
 * (`hasValidYouTubeConsent`), so no surface can send one without it. Nothing
 * on YouTube goes out on its own: a routine's or a repeat's YouTube post is
 * held (`holdForYouTubeConsent`) until the owner approves it. The public REST
 * API does not reach YouTube at all (`youtube_not_available_via_api`).
 *
 * Each consent is kept twice: on the post (`youtubeConsent`, what the gate
 * reads) and as a record in `youtube_consents` (who, how, from which client,
 * when, and the version), which is the history shown to the channel owner.
 */

type Json = Record<string, unknown>;

export const YOUTUBE_CONSENTS = 'youtube_consents';

export type YouTubeConsentSource = 'chat' | 'app' | 'composer';

/** What a post carries once its owner approved this version. */
export interface YouTubeConsent {
  versionHash: string;
  source: YouTubeConsentSource;
  userId: string;
  /** The AI client the consent was given in (`claude`, `chatgpt`, …), for `chat`. */
  client?: string | null;
  at: Date;
  /** The `youtube_consents` record. */
  recordId?: string;
}

/** A consent to record with this send. */
export interface YouTubeConsentGrant {
  source: YouTubeConsentSource;
  userId: string;
  client?: string | null;
  /** How many posts the user approved in one answer (a batch), for the event. */
  batchSize?: number;
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

function contentOf(post: Json): Json {
  return isObject(post.content) ? post.content : {};
}

function mediaUrlsOf(post: Json): string[] {
  const urls = contentOf(post).mediaUrls;
  return Array.isArray(urls) ? urls.filter((u): u is string => typeof u === 'string' && !!u) : [];
}

/** The settings the channel owner approves, as they will be uploaded. */
export function youtubeConsentFields(post: Json) {
  const accountId = str(post.accountId);
  const config = readYouTubeConfig(post.platformMetadata, accountId);
  const text = str(contentOf(post).text);
  return {
    accountId,
    video: mediaUrlsOf(post),
    // The publisher's own fallbacks: the title is the start of the text, the description the text.
    title: str(config.title) || text.slice(0, 100),
    description: str(config.description) || text,
    visibility: str(config.privacyStatus) || 'public',
    madeForKids: typeof config.madeForKids === 'boolean' ? config.madeForKids : null,
    containsSyntheticMedia: typeof config.containsSyntheticMedia === 'boolean' ? config.containsSyntheticMedia : null,
  };
}

/**
 * The version a consent is for: a hash of the video, title, description,
 * visibility, made-for-kids and disclosure on this channel. The time is not
 * in it, so moving a consented post keeps its consent.
 */
export function youtubeConsentVersion(post: Json): string {
  const f = youtubeConsentFields(post);
  const canonical = JSON.stringify([
    f.accountId,
    f.video,
    f.title,
    f.description,
    f.visibility,
    f.madeForKids,
    f.containsSyntheticMedia,
  ]);
  return createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}

export function isYouTubePost(post: Json | undefined): boolean {
  return str(post?.platform).toLowerCase() === 'youtube';
}

/** The post's consent, when it has one for the version it holds now. */
export function hasValidYouTubeConsent(post: Json): boolean {
  const consent = post.youtubeConsent;
  return isObject(consent) && consent.versionHash === youtubeConsentVersion(post);
}

/** The post's stored consent, valid or not. */
export function storedYouTubeConsent(post: Json): YouTubeConsent | null {
  const consent = post.youtubeConsent;
  if (!isObject(consent) || typeof consent.versionHash !== 'string') return null;
  return consent as unknown as YouTubeConsent;
}

export { youtubeApprovalUrl };

const DESCRIPTION_CLIP = 200;

function fileNameOf(url: string): string {
  try {
    const path = new URL(url).pathname;
    const last = decodeURIComponent(path.split('/').pop() || '');
    return last || url;
  } catch {
    // error-reporting: log-only — not a URL; the raw value names the file.
    return url;
  }
}

function asIso(value: unknown): string | null {
  const date = (value as { toDate?: () => Date } | undefined)?.toDate?.() ?? value;
  if (date instanceof Date && !Number.isNaN(date.getTime())) return date.toISOString();
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  return null;
}

export interface YouTubeConsentSummary {
  postId: string;
  video: { fileName: string; url: string; durationSec: number | null }[];
  thumbnailUrl: string | null;
  title: string;
  descriptionStart: string;
  visibility: string;
  madeForKids: boolean | null;
  alteredOrSyntheticContent: boolean | null;
  playlist: string | null;
  /** When it goes out: the time asked for, or null for now. */
  scheduledFor: string | null;
  approveUrl: string;
}

/** What the owner is shown before they approve one post's upload. */
export async function youtubeConsentSummary(
  postId: string,
  post: Json,
  workspaceId: string,
  at?: Date | null,
): Promise<YouTubeConsentSummary> {
  const f = youtubeConsentFields(post);
  const config = readYouTubeConfig(post.platformMetadata, f.accountId);
  const videos = f.video.filter((u) => detectMediaTypeFromUrl(u) !== 'image');
  const durations = videos.length ? await getMediaDurationsByUrl(workspaceId, videos) : new Map<string, number>();
  const description = f.description;
  return {
    postId,
    video: (videos.length ? videos : f.video).map((url) => ({
      fileName: fileNameOf(url),
      url,
      durationSec: durations.get(url) ?? null,
    })),
    thumbnailUrl: str(config.thumbnailUrl) || null,
    title: f.title,
    descriptionStart: description.length <= DESCRIPTION_CLIP ? description : `${description.slice(0, DESCRIPTION_CLIP - 1).trimEnd()}…`,
    visibility: f.visibility,
    madeForKids: f.madeForKids,
    alteredOrSyntheticContent: f.containsSyntheticMedia,
    playlist: str(config.playlist) || null,
    scheduledFor: at === undefined ? asIso(post.scheduledFor) : at ? at.toISOString() : null,
    approveUrl: youtubeApprovalUrl(workspaceId, [postId]),
  };
}

/** The consent to write on the post with this send, and the record to keep once the post is written. */
export interface YouTubeConsentWrite {
  field: YouTubeConsent;
  grant: YouTubeConsentGrant;
}

/** The post field for a consent given now to this version of the post. */
export function youtubeConsentWrite(post: Json, grant: YouTubeConsentGrant): YouTubeConsentWrite {
  return {
    field: {
      versionHash: youtubeConsentVersion(post),
      source: grant.source,
      userId: grant.userId,
      client: grant.client ?? null,
      at: new Date(),
    },
    grant,
  };
}

/**
 * Keep the record of a consent written on a post: who, how, which client,
 * when and the version. Its id goes back on the post's `youtubeConsent`.
 */
export async function recordYouTubeConsent(
  postId: string,
  workspaceId: string,
  write: YouTubeConsentWrite,
): Promise<string> {
  const db = getAdminDb();
  const ref = db.collection(YOUTUBE_CONSENTS).doc();
  await ref.set({
    postId,
    workspaceId,
    versionHash: write.field.versionHash,
    userId: write.field.userId,
    source: write.field.source,
    client: write.field.client ?? null,
    at: write.field.at,
  });
  await db.collection('posts').doc(postId).update({ 'youtubeConsent.recordId': ref.id });
  await captureServer(write.grant.userId, EVENTS.YOUTUBE_CONSENT_GIVEN, {
    post_id: postId,
    workspace_id: workspaceId,
    source: write.grant.source,
    client: write.grant.client ?? null,
    posts_count: write.grant.batchSize ?? 1,
  });
  return ref.id;
}

/**
 * A YouTube post's content changed under its consent: the consent goes, and
 * the next send asks again. False when the edit keeps it (a new time, or a
 * post with no consent).
 */
export function youtubeConsentLost(before: Json, after: Json): boolean {
  if (!isYouTubePost(after) && !isYouTubePost(before)) return false;
  if (!hasValidYouTubeConsent(before)) return false;
  return youtubeConsentVersion(before) !== youtubeConsentVersion(after);
}

export async function reportYouTubeConsentInvalidated(postId: string, post: Json, actorId: string, surface: string): Promise<void> {
  await captureServer(actorId || str(post.ownerId), EVENTS.YOUTUBE_CONSENT_INVALIDATED, {
    post_id: postId,
    workspace_id: str(post.workspaceId) || null,
    edit_surface: surface,
    previous_source: storedYouTubeConsent(post)?.source ?? null,
  });
}

export interface HoldForYouTubeConsentInput {
  postId?: string;
  workspaceId: string;
  ownerId: string;
  requestedBy: string;
  deliverAt: Date;
  publishNow: boolean;
  fields: Json;
  /** Who held it: a routine, a repeat, the publish worker. */
  reason: 'routine' | 'recurrence' | 'automatic' | 'publish_check';
  /** The publish worker, running in the post's own task: there is no other task to cancel. */
  keepTask?: boolean;
}

/**
 * Hold a YouTube send for its owner: `pending_approval` with an approval of
 * kind `youtube_consent`, the time it asked for, and no Cloud Task. The owner
 * approves it on Antwork's YouTube approval page (`approveYouTubePosts`), from
 * the AI on its next call, or from the email this sends.
 */
export async function holdForYouTubeConsent(input: HoldForYouTubeConsentInput): Promise<{ postId: string }> {
  const { postId, workspaceId, ownerId, requestedBy, deliverAt, publishNow, fields, reason } = input;
  const db = getAdminDb();
  const stored: Json = postId ? ((await db.collection('posts').doc(postId).get()).data() ?? {}) : {};
  const existingTask = typeof stored.cloudTaskName === 'string' && stored.cloudTaskName ? stored.cloudTaskName : null;
  if (existingTask && !input.keepTask) await CloudTasksService.cancelScheduledPost(existingTask);

  const intent: ApprovalIntent = publishNow ? { kind: 'now' } : { kind: 'at', at: deliverAt.toISOString() };
  const approval: PostApproval = { state: 'pending', kind: 'youtube_consent', requestedAt: new Date(), requestedBy, intent };
  const held = {
    ...fields,
    status: 'pending_approval',
    scheduledFor: deliverAt,
    workspaceId,
    ownerId,
    approval,
    updatedAt: new Date(),
  };
  let id: string;
  if (postId) {
    await db.collection('posts').doc(postId).update({
      ...held,
      ...(existingTask ? { cloudTaskName: FieldValue.delete() } : {}),
    });
    id = postId;
  } else {
    const ref = db.collection('posts').doc();
    await ref.set(held);
    id = ref.id;
  }

  await captureServer(ownerId, EVENTS.YOUTUBE_CONSENT_REQUESTED, {
    post_id: id,
    workspace_id: workspaceId,
    reason,
    intent: intent.kind,
    posts_count: 1,
    approve_url: youtubeApprovalUrl(workspaceId, [id]),
  });
  // The owner hears about it by email, at most hourly per workspace. Never throws.
  await notifyYouTubeConsentPending(workspaceId);
  return { postId: id };
}

/** Is this post waiting for its owner's YouTube consent (not an Agency approval)? */
export function isYouTubeConsentHold(post: Json | undefined): boolean {
  return post?.status === 'pending_approval' && isObject(post.approval) && post.approval.kind === 'youtube_consent';
}
