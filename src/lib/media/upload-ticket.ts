/**
 * One-time upload addresses for the agent's `PUT /uploads/{ticket}`, minted
 * from Next.js for `POST /api/v1/media` `{upload}` and, through the internal
 * `upload-ticket` route, for MCP `add_media(upload=...)`: the only writer of
 * `upload_tickets` since 2026-10-24.
 *
 * The agent already has the endpoint that takes a file of any size in one
 * request, streams it to storage, adds it to the library and attaches it
 * (`agent-service/app/uploads/router.py`). The API reuses it rather than
 * growing a second upload path: Next writes the ticket, the caller PUTs the
 * bytes to the agent, and large videos never pass through Next (Cloud Run's
 * 32 MiB HTTP/1 body cap).
 *
 * The document is exactly what `agent-service/app/uploads/tickets.py` used to
 * write and `_parse` reads, field for field; `test/fixtures/upload-ticket-contract.json`
 * pins it from both sides (`upload-ticket.test.ts`, `test_upload_ticket_from_next.py`):
 *
 * - id: 32 random bytes, URL-safe base64 without padding (43 characters),
 *   which is `secrets.token_urlsafe(32)` and what the agent's `_TICKET_ID` accepts;
 * - `uid`, `wid`, `post_ids` (at most `MAX_TICKET_POSTS`), `expireAt` (a
 *   Firestore timestamp `UPLOAD_TICKET_TTL_SECONDS` out), `used: false`,
 *   `createdAt` (server time), and `details` when the caller described the video.
 */

import { randomBytes } from 'crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import type { VideoDetails } from './video-details';
import { MAX_IMAGE_UPLOAD_BYTES, MAX_VIDEO_PDF_UPLOAD_BYTES } from './upload-limits';

export const UPLOAD_TICKETS_COLLECTION = 'upload_tickets';
/** `UPLOAD_TICKET_TTL` in `tickets.py`: the time to start the upload, not to finish it. */
export const UPLOAD_TICKET_TTL_SECONDS = 600;
/** `MAX_TICKET_POSTS` in `tickets.py`. */
export const MAX_TICKET_POSTS = 20;

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'];
const VIDEO_PDF_TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'application/pdf'];

/** The types the endpoint stores. */
export const UPLOAD_MIME_TYPES: readonly string[] = [...IMAGE_TYPES, ...VIDEO_PDF_TYPES];

/** The byte cap for a declared type, or null when the endpoint does not take it. Port of `upload_size_cap_for_mime`. */
export function uploadCapForMime(mimeType: string): number | null {
  if (IMAGE_TYPES.includes(mimeType)) return MAX_IMAGE_UPLOAD_BYTES;
  if (VIDEO_PDF_TYPES.includes(mimeType)) return MAX_VIDEO_PDF_UPLOAD_BYTES;
  return null;
}

/** The agent's public origin: `NEXT_PUBLIC_AGENT_SERVICE_URL` (the OAuth issuer), as the agent builds its own `uploadUrl`. */
export function agentPublicUrl(): string {
  return (process.env.NEXT_PUBLIC_AGENT_SERVICE_URL || 'https://api.antwork.io').replace(/\/+$/, '');
}

export interface MintedTicket {
  ticketId: string;
  uploadUrl: string;
  expiresAt: Date;
  postIds: string[];
}

/**
 * Write a ticket for one upload by `userId` into `workspaceId`, attaching to
 * `postIds`. The caller has checked the workspace and the posts are theirs;
 * the agent checks the posts again when the file lands.
 */
export async function mintUploadTicket(input: {
  userId: string;
  workspaceId: string;
  postIds: string[];
  /** A video's title, description and suggested time, saved with it when the bytes arrive. */
  details?: Partial<VideoDetails>;
  now?: Date;
}): Promise<MintedTicket> {
  const ticketId = randomBytes(32).toString('base64url');
  const expiresAt = new Date((input.now ?? new Date()).getTime() + UPLOAD_TICKET_TTL_SECONDS * 1000);
  const postIds = input.postIds.slice(0, MAX_TICKET_POSTS);
  await getAdminDb()
    .collection(UPLOAD_TICKETS_COLLECTION)
    .doc(ticketId)
    .create({
      uid: input.userId,
      wid: input.workspaceId,
      post_ids: postIds,
      expireAt: Timestamp.fromDate(expiresAt),
      used: false,
      createdAt: FieldValue.serverTimestamp(),
      ...(input.details && Object.keys(input.details).length ? { details: input.details } : {}),
    });
  return { ticketId, uploadUrl: `${agentPublicUrl()}/uploads/${ticketId}`, expiresAt, postIds };
}
