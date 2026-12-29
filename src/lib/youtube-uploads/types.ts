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
