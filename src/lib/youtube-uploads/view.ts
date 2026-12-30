import { readYouTubeConfig } from '@/lib/platforms/youtube/config';
import type { UploadProblem, UploadStatus, YouTubeUpload } from './types';

/** An upload as the page gets it: no storage paths, no task names. */
export interface UploadView {
  id: string;
  fileId: string;
  fileName: string;
  status: UploadStatus;
  accountId: string;
  title: string;
  description: string;
  privacyStatus: string;
  madeForKids: boolean | null;
  containsSyntheticMedia: boolean | null;
  categoryId: string | null;
  playlist: string | null;
  tags: string[];
  hasCover: boolean;
  /** The library file, for the thumbnail and the preview. */
  videoUrl: string;
  durationSeconds: number | null;
  scheduledFor: string;
  /** The time the owner chose, when a daily limit moved it. */
  movedFrom: string | null;
  approvedBy: string | null;
  approvedAt: string;
  publishedAt: string | null;
  url: string | null;
  progress: { sent: number; total: number; startedAt: string } | null;
  problem: UploadProblem | null;
  /** YouTube's reason, for `edit`. */
  problemDetail: string | null;
}

export function uploadView(upload: YouTubeUpload): UploadView {
  const config = readYouTubeConfig(upload.platformMetadata, upload.accountId);
  const outcome = upload.platformStatus?.youtube;
  return {
    id: upload.id,
    fileId: upload.fileId,
    fileName: upload.fileName,
    status: upload.status,
    accountId: upload.accountId,
    title: config.title ?? '',
    description: config.description ?? '',
    privacyStatus: config.privacyStatus ?? 'public',
    madeForKids: config.madeForKids ?? null,
    containsSyntheticMedia: config.containsSyntheticMedia ?? null,
    categoryId: config.categoryId ?? null,
    playlist: config.playlist ?? null,
    tags: Array.isArray(config.tags) ? config.tags : [],
    hasCover: Boolean(config.thumbnailUrl),
    videoUrl: upload.sourceUrl,
    durationSeconds: upload.durationSeconds,
    scheduledFor: upload.scheduledFor.toISOString(),
    movedFrom: upload.movedFrom?.toISOString() ?? null,
    approvedBy: upload.approval.byName,
    approvedAt: upload.approval.at.toISOString(),
    publishedAt: upload.publishedAt?.toISOString() ?? null,
    url: outcome?.status === 'success' ? (outcome.publishedUrl ?? null) : null,
    progress: upload.progress ? { ...upload.progress, startedAt: upload.progress.startedAt.toISOString() } : null,
    problem: upload.status === 'failed' ? (upload.problem ?? 'retry') : null,
    problemDetail: outcome?.status === 'failed' ? (outcome.actionableAdvice || null) : null,
  };
}
