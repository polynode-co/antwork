/**
 * What a library video can say about itself besides its file: a title, a
 * description and the time someone suggested for it. All optional, all plain
 * text, on the `media` document. Client-safe.
 */

/** Counted as `String.length` does; the agent counts the same way (`_text_length`, agent-service/app/mcp/server.py). */
export const VIDEO_TITLE_MAX = 500;
export const VIDEO_DESCRIPTION_MAX = 5000;

export interface VideoDetails {
  title: string | null;
  description: string | null;
  /** ISO 8601. */
  suggestedAt: string | null;
}

/** Which door a file came in through. Kept for our own use; no surface returns it. */
export type MediaSavedVia = 'ai' | 'web' | 'api';

export type VideoDetailsResult =
  | { ok: true; details: Partial<VideoDetails> }
  | { ok: false; field: keyof VideoDetails; message: string };

/**
 * An offset is required: "2027-01-14T17:00" means a different moment on the
 * server than on the person's phone.
 */
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

function text(value: unknown, max: number): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length > max) return undefined;
  return trimmed || null;
}

/** The details a request sets. A field left out stays as it is; null or an empty text clears it. */
export function parseVideoDetails(body: Record<string, unknown>): VideoDetailsResult {
  const details: Partial<VideoDetails> = {};
  if (body.title !== undefined) {
    const title = text(body.title, VIDEO_TITLE_MAX);
    if (title === undefined) return { ok: false, field: 'title', message: `title must be text of at most ${VIDEO_TITLE_MAX} characters.` };
    details.title = title;
  }
  if (body.description !== undefined) {
    const description = text(body.description, VIDEO_DESCRIPTION_MAX);
    if (description === undefined) {
      return { ok: false, field: 'description', message: `description must be text of at most ${VIDEO_DESCRIPTION_MAX} characters.` };
    }
    details.description = description;
  }
  if (body.suggestedAt !== undefined) {
    const raw = body.suggestedAt;
    if (raw === null || raw === '') details.suggestedAt = null;
    else if (typeof raw === 'string' && ISO_WITH_ZONE.test(raw.trim()) && !Number.isNaN(Date.parse(raw))) {
      details.suggestedAt = new Date(raw).toISOString();
    } else {
      return {
        ok: false,
        field: 'suggestedAt',
        message: 'The suggested time must be an ISO 8601 date and time with its offset, such as 2027-01-14T17:00:00+01:00.',
      };
    }
  }
  return { ok: true, details };
}

/**
 * Whether the library offers to edit a video's details: with the YouTube page,
 * which uses them all, or wherever a title or a description is already set. A
 * time on its own shows nothing while no page uses it.
 */
export function offersVideoDetails(video: Partial<VideoDetails>, youtubePage: boolean): boolean {
  return youtubePage || Boolean(video.title || video.description);
}

/** The details that say something, or null when none does. */
export function givenVideoDetails(details: Partial<VideoDetails>): Partial<VideoDetails> | null {
  const given = Object.entries(details).filter(([, value]) => value);
  return given.length ? (Object.fromEntries(given) as Partial<VideoDetails>) : null;
}

/** The document fields for these details, a cleared one as null. */
export function videoDetailFields(details: Partial<VideoDetails>): Record<string, unknown> {
  return {
    ...(details.title !== undefined ? { title: details.title } : {}),
    ...(details.description !== undefined ? { description: details.description } : {}),
    ...(details.suggestedAt !== undefined ? { suggestedAt: details.suggestedAt ? new Date(details.suggestedAt) : null } : {}),
  };
}

/** The details stored on a library document (`suggestedAt` a Firestore timestamp, a Date or ISO text). */
export function readVideoDetails(doc: Record<string, unknown>): VideoDetails {
  const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
  const raw = doc.suggestedAt as { toDate?: () => Date } | Date | string | null | undefined;
  const at = raw && typeof raw === 'object' && 'toDate' in raw && raw.toDate ? raw.toDate() : raw ? new Date(raw as string | Date) : null;
  return {
    title: str(doc.title),
    description: str(doc.description),
    suggestedAt: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null,
  };
}
