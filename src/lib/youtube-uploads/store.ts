import { createHash } from 'crypto';
import { getAdminDb } from '@/lib/firebase-admin';
import { mediaUsageKey } from '@/lib/media/usage-key';
import type { YouTubePostConfig } from '@/lib/platforms/youtube/config';
import { YOUTUBE_QUEUE_STATE, YOUTUBE_REMINDERS, YOUTUBE_UPLOADS, type YouTubeUpload } from './types';

/**
 * Reads and the few writes shared by approval, sending and clean-up.
 *
 * `youtube_queue_state/{fileId}` is where a file is held: an approval writes
 * `upload` there in the same transaction that creates the upload, and every
 * path that could send the file again (a second approval, a post for YouTube)
 * looks there first. That is what keeps a video from going up twice.
 */

type Json = Record<string, unknown>;

/** The YouTube version of a post written in the composer: what its review starts from. */
export interface Prefill {
  accountId: string;
  url: string;
  title: string;
  description: string;
  /** ISO 8601, or null when it was sent with "Post now" (`now`). */
  suggestedAt: string | null;
  now: boolean;
  config: YouTubePostConfig;
  /** No library video or post carried the file, so this is what keeps it on the list. */
  standalone: boolean;
}

export interface FileState {
  workspaceId: string;
  /** The owner's own answer about this file. */
  mark?: 'not_for_youtube' | 'already_on_youtube' | null;
  /** The upload holding the file. */
  upload?: { id: string; accountId: string } | null;
  /** Handed over by the composer for the review. */
  prefill?: Prefill | null;
  updatedAt?: Date;
}

export const uploadsCollection = () => getAdminDb().collection(YOUTUBE_UPLOADS);
export const stateCollection = () => getAdminDb().collection(YOUTUBE_QUEUE_STATE);
export const remindersCollection = () => getAdminDb().collection(YOUTUBE_REMINDERS);

/** One id per file and workspace, the same for the library's link and a post's (`mediaUsageKey`). */
export function fileIdOf(workspaceId: string, url: string): string {
  return createHash('sha256').update(`${workspaceId}|${mediaUsageKey(url)}`).digest('hex').slice(0, 40);
}

export function toDate(value: unknown): Date | null {
  const date =
    value && typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function'
      ? (value as { toDate: () => Date }).toDate()
      : value instanceof Date || typeof value === 'string' || typeof value === 'number'
        ? new Date(value)
        : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** A stored upload with its times as dates. */
export function readUpload(id: string, data: Json): YouTubeUpload {
  const approval = (data.approval ?? {}) as Json;
  const attempt = data.attempt as YouTubeUpload['attempt'];
  const progress = data.progress as YouTubeUpload['progress'];
  return {
    ...(data as unknown as YouTubeUpload),
    id,
    approval: { ...(approval as unknown as YouTubeUpload['approval']), at: toDate(approval.at) ?? new Date(0) },
    scheduledFor: toDate(data.scheduledFor) ?? new Date(0),
    movedFrom: toDate(data.movedFrom),
    attempt: attempt ? { ...attempt, heldUntil: toDate(attempt.heldUntil) } : null,
    progress: progress ? { ...progress, startedAt: toDate(progress.startedAt) ?? new Date(0) } : null,
    publishedAt: toDate(data.publishedAt),
    createdAt: toDate(data.createdAt) ?? new Date(0),
    updatedAt: toDate(data.updatedAt) ?? new Date(0),
  };
}

export async function getUpload(workspaceId: string, uploadId: string): Promise<YouTubeUpload | null> {
  const snap = await uploadsCollection().doc(uploadId).get();
  const data = snap.data();
  return data && data.workspaceId === workspaceId ? readUpload(uploadId, data) : null;
}

/**
 * Whether an upload approved on the page holds one of these files for this
 * channel. Asked before a YouTube post is sent, and again by the worker right
 * before it calls YouTube.
 */
export async function heldByUpload(workspaceId: string, accountId: string, mediaUrls: unknown): Promise<boolean> {
  if (!workspaceId || !accountId || !Array.isArray(mediaUrls)) return false;
  const ids = new Set(mediaUrls.filter((u): u is string => typeof u === 'string' && !!u).map((u) => fileIdOf(workspaceId, u)));
  const states = await Promise.all([...ids].map((id) => stateCollection().doc(id).get()));
  return states.some((snap) => (snap.data()?.upload as FileState['upload'])?.accountId === accountId);
}

/** Why a YouTube post with a held file is not sent. */
export const HELD_BY_UPLOAD_MESSAGE =
  'This video is already approved for this channel on the YouTube page in Antwork, so it was not uploaded a second time.';
