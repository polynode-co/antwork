import { assessPost, type DraftAssessment, type MediaLookups } from './post-readiness';
import { publishVerdict, type PublishVerdict } from './publish-verdict';

/**
 * The composer's two server answers for one post, and the draft shape both of
 * its routes take.
 *
 * - `/api/posts/draft` saves the draft, then answers with these for the state
 *   it wrote.
 * - `/api/posts/check` writes nothing: it answers for the state on screen, so
 *   the validation bar has a verdict for a post never saved and for text typed
 *   since the last save.
 *
 * Both answers are advice: `readiness` is `assessPost`'s draft phase,
 * `publish` is `publishVerdict` (what would stop a send now). A failure in
 * either answers null; the send runs every check again and answers for itself.
 * MCP and the REST API answer with their own results, untouched by this.
 */

type Json = Record<string, unknown>;

/** A draft as the composer sends it: `buildTargetDraftPayload`'s output, time as ISO. */
export interface ComposerDraft {
  content: Json & { text: string; mediaUrls: string[] };
  accountId?: string;
  scheduledFor: Date;
  platformMetadata?: Json;
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The draft, or the 400 message for the first field that is wrong. */
export function parseComposerDraft(raw: unknown, field = 'draft'): ComposerDraft | string {
  if (!isObject(raw)) return `${field} is required`;
  const content = raw.content;
  if (!isObject(content)) return `${field}.content is required`;
  const text = content.text ?? '';
  if (typeof text !== 'string') return `${field}.content.text must be a string`;
  const mediaUrls = content.mediaUrls ?? [];
  if (!Array.isArray(mediaUrls) || mediaUrls.some((u) => typeof u !== 'string')) {
    return `${field}.content.mediaUrls must be a list of URLs`;
  }
  if (content.userTags !== undefined && !Array.isArray(content.userTags)) {
    return `${field}.content.userTags must be a list`;
  }
  if (raw.accountId !== undefined && raw.accountId !== null && typeof raw.accountId !== 'string') {
    return `${field}.accountId must be a string`;
  }
  const scheduledFor = new Date(String(raw.scheduledFor ?? ''));
  if (Number.isNaN(scheduledFor.getTime())) return `${field}.scheduledFor must be a date`;
  if (raw.platformMetadata !== undefined && !isObject(raw.platformMetadata)) {
    return `${field}.platformMetadata must be an object`;
  }
  return {
    content: { ...content, text, mediaUrls: mediaUrls as string[] },
    ...(typeof raw.accountId === 'string' && raw.accountId ? { accountId: raw.accountId } : {}),
    scheduledFor,
    ...(raw.platformMetadata !== undefined ? { platformMetadata: raw.platformMetadata as Json } : {}),
  };
}

export interface ComposerAnswers {
  readiness: DraftAssessment | null;
  publish: PublishVerdict | null;
}

/** Readiness never fails the request: it is advice. */
async function readinessOf(
  postId: string | null,
  workspaceId: string,
  post: Json,
  lookups?: MediaLookups,
): Promise<DraftAssessment | null> {
  try {
    const content = isObject(post.content) ? post.content : {};
    return await assessPost(
      {
        id: postId,
        workspaceId,
        platform: (post.platform as string | undefined) ?? null,
        accountId: (post.accountId as string | undefined) ?? null,
        content: content as ComposerDraft['content'],
        userTags: content.userTags,
        platformMetadata: post.platformMetadata,
      },
      { phase: 'draft', workspaceId, lookups },
    );
  } catch (error) {
    // error-reporting: log-only — readiness is advice; the send runs the same
    // rules and refuses for itself.
    console.warn('[composer-verdict] readiness failed:', error);
    return null;
  }
}

/** The same: advice, so a failure answers null. */
async function publishOf(
  postId: string | null,
  workspaceId: string,
  ownerOf: () => Promise<string>,
  post: Json,
  lookups?: MediaLookups,
): Promise<PublishVerdict | null> {
  // Nothing sends a post bound to no account, so there is nothing to judge.
  if (!post.accountId) return null;
  try {
    return await publishVerdict({ postId, workspaceId, ownerId: await ownerOf(), post, lookups });
  } catch (error) {
    // error-reporting: log-only — the send runs every one of these checks
    // again and answers for itself.
    console.warn('[composer-verdict] publish verdict failed:', error);
    return null;
  }
}

/**
 * Both answers for `post` (as stored: `content.*`, `accountId`, `platform`,
 * `platformMetadata`), read side by side. `postId` is null for a post never
 * saved; it only names links, which the composer does not show.
 */
export async function composerAnswers(input: {
  postId: string | null;
  workspaceId: string;
  /** The billing owner, whose tier sets the daily cap. Asked only for a bound post. */
  ownerOf: () => Promise<string>;
  post: Json;
  lookups?: MediaLookups;
}): Promise<ComposerAnswers> {
  const { postId, workspaceId, ownerOf, post, lookups } = input;
  const [readiness, publish] = await Promise.all([
    readinessOf(postId, workspaceId, post, lookups),
    publishOf(postId, workspaceId, ownerOf, post, lookups),
  ]);
  return { readiness, publish };
}
