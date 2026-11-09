import { streamedInit, streamedMultipart, type StoredFile } from '../common/storage-stream';

/**
 * Upload a video to a Facebook Page in chunks (`upload_phase` start / transfer
 * / finish on `graph-video.facebook.com`) and publish it.
 *
 * The single-request upload this replaces (`POST graph.facebook.com/{page}/videos`
 * with the whole file as `source`) answered 413 with an empty body for 44 MB
 * and 57 MB Reels, far under the
 * 1 GB Facebook takes. Chunked upload is what Facebook documents for videos
 * of any size: Facebook picks each chunk's range, so no request carries the
 * whole file, and each chunk is streamed from storage rather than held in
 * memory (`storage-stream.ts`).
 *
 * Reference: https://developers.facebook.com/docs/graph-api/reference/page/videos/
 * (`upload_phase`, `file_size`, `upload_session_id`, `start_offset`,
 * `video_file_chunk`).
 */

const GRAPH_VIDEO = 'https://graph-video.facebook.com/v21.0';

/** More chunks than this means Facebook is not advancing; stop rather than loop. */
const MAX_CHUNKS = 2000;

export interface FacebookVideoUpload {
  pageId: string;
  accessToken: string;
  file: StoredFile;
  size: number;
  fileName: string;
  contentType: string;
  /** The post text, sent as the video's description. */
  description: string;
  fetchImpl?: typeof fetch;
}

/** Thrown with Facebook's status and body, in the same shape the publisher always threw. */
function uploadError(phase: string, status: number, body: string): Error {
  return new Error(`Facebook video upload failed (${status}): ${phase}: ${body}`);
}

async function postForm(
  fetchImpl: typeof fetch,
  url: string,
  fields: Record<string, string>,
  phase: string,
): Promise<Record<string, unknown>> {
  const res = await fetchImpl(url, { method: 'POST', body: new URLSearchParams(fields) });
  const text = await res.text();
  if (!res.ok) throw uploadError(phase, res.status, text);
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    // error-reporting: log-only — a 2xx whose body is not JSON is reported as
    // the upload failure below, with the body attached
    throw uploadError(phase, res.status, text);
  }
}

/** Uploads and publishes the video; returns its id. */
export async function uploadFacebookVideo(input: FacebookVideoUpload): Promise<string> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const url = `${GRAPH_VIDEO}/${input.pageId}/videos`;

  const started = await postForm(
    fetchImpl,
    url,
    { access_token: input.accessToken, upload_phase: 'start', file_size: String(input.size) },
    'start',
  );
  const sessionId = String(started.upload_session_id ?? '');
  const videoId = String(started.video_id ?? '');
  if (!sessionId || !videoId) throw uploadError('start', 200, JSON.stringify(started));

  let start = Number(started.start_offset ?? 0);
  let end = Number(started.end_offset ?? 0);
  for (let i = 0; start < end; i++) {
    if (i >= MAX_CHUNKS) throw uploadError('transfer', 200, `no progress after ${MAX_CHUNKS} chunks at offset ${start}`);
    const from = start;
    const to = end - 1; // Facebook's end_offset is exclusive; a storage range is inclusive
    const chunk: StoredFile = {
      createReadStream: () => input.file.createReadStream({ start: from, end: to }),
      download: () => input.file.download({ start: from, end: to }),
    };
    const multipart = streamedMultipart(
      {
        access_token: input.accessToken,
        upload_phase: 'transfer',
        upload_session_id: sessionId,
        start_offset: String(from),
      },
      { name: 'video_file_chunk', filename: input.fileName, contentType: input.contentType, size: to - from + 1, file: chunk },
    );
    const res = await fetchImpl(url, streamedInit({ method: 'POST', headers: multipart.headers, body: multipart.body }));
    const text = await res.text();
    if (!res.ok) throw uploadError('transfer', res.status, text);
    let next: Record<string, unknown>;
    try {
      next = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // error-reporting: log-only — reported as the upload failure, with the body
      throw uploadError('transfer', res.status, text);
    }
    start = Number(next.start_offset ?? end);
    end = Number(next.end_offset ?? end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw uploadError('transfer', res.status, text);
  }

  const finished = await postForm(
    fetchImpl,
    url,
    {
      access_token: input.accessToken,
      upload_phase: 'finish',
      upload_session_id: sessionId,
      published: 'true',
      description: input.description,
    },
    'finish',
  );
  if (finished.success === false) throw uploadError('finish', 200, JSON.stringify(finished));
  return videoId;
}
