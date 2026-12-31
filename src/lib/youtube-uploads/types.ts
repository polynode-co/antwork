import type { YouTubePostConfig } from '@/lib/platforms/youtube/config';
import type { PlatformError, PlatformSuccess } from '@/types/database';

/**
 * A video the channel's owner approved in the web app, on its way to YouTube.
 * One document per approved video in `youtube_uploads`, in the shape of a post
 * (`content`, `platformMetadata`, `platformStatus`), so the publisher and the
 * failure messages read it as one. It is not a post: nothing outside the web
 * app reads this collection.
 */
export const YOUTUBE_UPLOADS = 'youtube_uploads';

/** One document per file: the owner's "Not for YouTube", and the upload that holds it. */
export const YOUTUBE_QUEUE_STATE = 'youtube_queue_state';

/** One document per workspace: when its owner was last there, and which emails went out. */
export const YOUTUBE_REMINDERS = 'youtube_reminders';

/** Where approved copies live. Not part of the library, and closed to every client by `storage.rules`. */
export const FROZEN_PREFIX = 'youtube-uploads';

/**
 * - `preparing`: approved, its private copy being made. Seconds.
 * - `scheduled`: waits for its time, or for a daily limit to reset.
 * - `uploading`: a worker is sending it.
 * - `published`: YouTube has it.
 * - `failed`: the owner has to do something.
 *
 * - `canceled`: let go, and deleted as soon as its copy is. Shown nowhere.
 */
export type UploadStatus = 'preparing' | 'scheduled' | 'uploading' | 'published' | 'failed' | 'canceled';

export interface UploadApproval {
  by: string;
  byName: string | null;
  at: Date;
  /** The version of the video's text the approver was looking at (`VideoSource.version`). */
  version: string;
}

export interface FrozenFiles {
  videoPath: string;
  coverPath: string | null;
  /** Set once the copies were deleted. */
  deletedAt?: Date;
}

/**
 * What the owner has to do about a failed upload.
 * - `reconnect`: the channel no longer lets Antwork upload.
 * - `edit`: YouTube refused the video or its details; `detail` says why.
 * - `retry`: it broke off, and nothing was published.
 * - `limit`: a daily limit held it back for a week, so it is no longer tried.
 * - `check`: it broke off at the very end, and YouTube no longer says whether it went up.
 */
export type UploadProblem = 'reconnect' | 'edit' | 'retry' | 'limit' | 'check';

/** One worker's turn at sending, and what the next one needs to carry on. */
export interface UploadAttempt {
  token: string;
  /** How many turns this approval has had. */
  count: number;
  /** Until when no other worker may take it. */
  heldUntil: Date | null;
  /** YouTube's address for this upload, which knows how much of it arrived. */
  session: string | null;
  /** The last chunk was on its way: a lost answer may be a published video. */
  lastChunkSent: boolean;
  /** Approved again since: carry the session on only if it already finished. */
  replaced?: boolean;
  /** The owner was asked to look at the channel and sent it again: a session YouTube forgot starts over. */
  checked?: boolean;
}

export interface YouTubeUpload {
  id: string;
  workspaceId: string;
  /** The workspace's owner, who pays for it. */
  ownerId: string;
  accountId: string;
  platform: 'youtube';
  status: UploadStatus;
  /** `youtube_queue_state` document of the file. */
  fileId: string;
  fileName: string;
  /** The library or post file it was copied from. */
  sourceUrl: string;
  durationSeconds: number | null;
  content: { text: string; mediaUrls: string[] };
  platformMetadata: Record<string, YouTubePostConfig>;
  approval: UploadApproval;
  frozen: FrozenFiles | null;
  /** When it goes up. Approved for now: the moment of the approval. */
  scheduledFor: Date;
  /** The time the owner chose, when a limit moved `scheduledFor`. */
  movedFrom?: Date | null;
  /** The next moment the sweep looks at it. Cleared once nothing is left to do. */
  sweepAt?: Date | null;
  platformStatus?: { youtube?: PlatformSuccess | (PlatformError & { failedAt?: Date }) };
  publishedAt?: Date | null;
  attempt?: UploadAttempt | null;
  progress?: { sent: number; total: number; startedAt: Date } | null;
  problem?: UploadProblem | null;
  /** The owner was emailed about this failure. Cleared when it is sent again. */
  failureEmailAt?: Date | null;
  /** It was in a daily summary. */
  summaryAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What the reviewer answers, as it will be uploaded. */
export interface UploadAnswers {
  accountId: string;
  title: string;
  description: string;
  privacyStatus: 'public' | 'unlisted' | 'private';
  madeForKids: boolean;
  containsSyntheticMedia: boolean;
  /** ISO 8601, or null for now. */
  at: string | null;
  categoryId?: string;
  playlist?: string;
  tags?: string[];
  /** A cover image from the library, or null for a frame of the video. */
  thumbnailUrl?: string | null;
}
