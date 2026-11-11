import rules from '@/lib/platforms/common/platform-rules.json';

/**
 * What a person can still change on a live post, and where.
 *
 * A bare "already published" leaves an agent asked to change a live post to
 * stop, or to recreate the post, which publishes a duplicate. This answers per platform: what Antwork changes itself (text, on
 * `LIVE_EDIT_PLATFORMS`), the manual path with the link to open, and that
 * creating it again is a second post. The figures live in `publishedEdits` in
 * platform-rules.json, which the MCP server reads for the refusals it gives
 * before reaching Next.js.
 */

type Json = Record<string, unknown>;

interface PublishedEditRule {
  name: string;
  antwork: string[];
  where: string;
  how: string;
  url?: string;
}

const RULES = rules.publishedEdits as unknown as Record<string, PublishedEditRule | string>;

export const DUPLICATE_NOTE =
  'Creating or publishing it again in Antwork publishes a second post beside this one; it does not replace it.';

export interface PublishedEditGuidance {
  /** What Antwork can change on the live post: `['text']` or nothing. */
  canChangeInAntwork: string[];
  /** Where a person makes any other change, and the link to open. */
  manualEdit: { where: string; how: string; url?: string };
  /** The whole answer as one paragraph. */
  message: string;
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isRule = (value: unknown): value is PublishedEditRule => isObject(value) && Array.isArray(value.antwork);

/** The live post's id and link on its bound platform, when the publish recorded them. */
function livePost(post: Json, platform: string): { postId?: string; url?: string } {
  const status = isObject(post.platformStatus) ? post.platformStatus[platform] : undefined;
  if (!isObject(status)) return {};
  return {
    ...(typeof status.postId === 'string' && status.postId ? { postId: status.postId } : {}),
    ...(typeof status.publishedUrl === 'string' && status.publishedUrl ? { url: status.publishedUrl } : {}),
  };
}

export function publishedEditGuidance(post: Json): PublishedEditGuidance {
  const platform = typeof post.platform === 'string' ? post.platform : '';
  const rule = RULES[platform];
  const name = isRule(rule) ? rule.name : platform || 'the platform';
  const live = livePost(post, platform);
  if (!isRule(rule)) {
    return {
      canChangeInAntwork: [],
      manualEdit: { where: name, how: 'Open the post there to change it.', ...(live.url ? { url: live.url } : {}) },
      message: `This post is already live on ${name}, so Antwork cannot change it. ${DUPLICATE_NOTE}`,
    };
  }
  const url = rule.url && live.postId ? rule.url.replace('{postId}', encodeURIComponent(live.postId)) : live.url;
  const manualEdit = { where: rule.where, how: rule.how, ...(url ? { url } : {}) };
  const antwork = rule.antwork.length
    ? `On ${name} Antwork can change only the live post's text, sent alone.`
    : `Antwork cannot change anything on a live ${name} post.`;
  const manual = `${rule.antwork.length ? 'Anything else is changed in' : 'To change it, use'} ${rule.where}${url ? ` (${url})` : ''}: ${rule.how}`;
  return { canChangeInAntwork: [...rule.antwork], manualEdit, message: `${antwork} ${manual} ${DUPLICATE_NOTE}` };
}

/**
 * A live post this call cannot change: what can change on its platform, the
 * manual path with its link, and that recreating it publishes a duplicate
 * (`publishedEditGuidance`). The agent's own `post_already_published` says the same,
 * and since #2696 so do publish_post and schedule_post (`agentSendRefusal`).
 */
const REPLACE_STEP =
  'Only if they want it replaced: create a new post with the revised version and send it, then ' +
  'delete_post with delete_from_platforms=true removes this one from the network (not TikTok).';

export function publishedPostRefusal(post: Json, postId: string, code: string): Json {
  const guidance = publishedEditGuidance(post);
  return {
    error: code,
    message: `This post is already published. ${guidance.message}`,
    canChangeInAntwork: guidance.canChangeInAntwork,
    manualEdit: guidance.manualEdit,
    nextStep:
      (guidance.canChangeInAntwork.length
        ? 'For a text change, update_post with post_id and text alone, after showing the user the new text: ' +
          'it changes what people already see. For anything else, tell the user where to change it (manualEdit). '
        : 'Tell the user what cannot change here and give them manualEdit (where, how, url). ') + REPLACE_STEP,
    postId,
  };
}
