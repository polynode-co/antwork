/**
 * YouTube caption tracks as a post setting (`platformMetadata[accountId].captions`)
 * and as a change to a live video (#2766): the shape and its checks. No
 * imports, so the composer, the drafts route and the publisher share it.
 */

/** One caption track's text, in bytes. A 2-hour SRT is about 150 KB. */
export const CAPTION_MAX_BYTES = 200 * 1024;
/** Caption tracks in one change, and on one post. */
export const CAPTIONS_MAX_TRACKS = 5;

export interface YouTubeCaptionInput {
  /** BCP-47 language code: `en`, `ar`, `pt-BR`. */
  language: string;
  /** The track's name as viewers see it; empty is YouTube's default track. */
  name?: string;
  /** The SRT or WebVTT file's text. */
  srt: string;
}

const LANGUAGE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** A BCP-47 language code as YouTube takes it: `en`, `ar`, `pt-BR`, `es-419`. */
export function isLanguageCode(value: string): boolean {
  return LANGUAGE.test(value.trim());
}

/**
 * Why a video's spoken language (`defaultAudioLanguage`) cannot go to
 * YouTube, or null when it can: empty (YouTube guesses) or a language code.
 * The dispatch guard refuses with this sentence (#3614).
 */
export function spokenLanguageProblem(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return 'The video\'s spoken language must be a language code such as "en", "es" or "pt-BR".';
  const language = value.trim();
  if (!language || isLanguageCode(language)) return null;
  const shown = Array.from(language).slice(0, 40).join('');
  return `The video's spoken language "${shown}" is not a language code YouTube takes. Use a code such as "en", "es" or "pt-BR" in the post's YouTube settings.`;
}

/** What is wrong with one caption track, or null when it can go up. */
export function captionProblem(caption: unknown): string | null {
  if (!caption || typeof caption !== 'object' || Array.isArray(caption)) {
    return 'each caption must be an object {language, name?, srt}.';
  }
  const c = caption as Record<string, unknown>;
  if (typeof c.language !== 'string' || !isLanguageCode(c.language)) {
    return 'each caption needs `language`, a language code such as "en", "ar" or "pt-BR".';
  }
  if (c.name !== undefined && c.name !== null && (typeof c.name !== 'string' || c.name.length > 150)) {
    return 'a caption `name` must be text of at most 150 characters.';
  }
  if (typeof c.srt !== 'string' || !c.srt.trim()) {
    return 'each caption needs `srt`, the SRT or WebVTT file\'s text.';
  }
  if (new TextEncoder().encode(c.srt).length > CAPTION_MAX_BYTES) {
    return `a caption track is over ${CAPTION_MAX_BYTES / 1024} KB.`;
  }
  if (!/-->/.test(c.srt)) return 'a caption `srt` must be SRT or WebVTT text, with timings like 00:00:01,000 --> 00:00:04,000.';
  return null;
}

/** A list of caption tracks, normalized, or the problem with it. */
export function normalizeCaptions(value: unknown): { captions: YouTubeCaptionInput[] } | { problem: string } {
  if (!Array.isArray(value)) return { problem: 'captions must be a list of {language, name?, srt}.' };
  if (value.length > CAPTIONS_MAX_TRACKS) return { problem: `captions takes at most ${CAPTIONS_MAX_TRACKS} tracks at a time.` };
  const captions: YouTubeCaptionInput[] = [];
  for (const entry of value) {
    const problem = captionProblem(entry);
    if (problem) return { problem: `captions: ${problem}` };
    const c = entry as Record<string, unknown>;
    const name = typeof c.name === 'string' ? c.name.trim() : '';
    captions.push({ language: (c.language as string).trim(), ...(name ? { name } : {}), srt: c.srt as string });
  }
  return { captions };
}
