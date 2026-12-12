import type { YouTubeSendOptions } from '@/lib/posts/youtube-send-gate';

/**
 * The YouTube consent an agent's send carries (`youtubeConsent` on the
 * internal publish, schedule and retry routes, from MCP `youtube_consent`),
 * as `commitPost` takes it.
 *
 * - A routine's send never carries a yes: no person is in that run, so its
 *   YouTube posts are held for the owner (`onMissing: 'hold'`), whatever the
 *   call says.
 * - `{userConsented: true}` from the user's AI conversation is their yes for
 *   this post, recorded with source `chat` and the client it came from.
 * - Anything else is no yes: the send is refused with the summary to show.
 */
export function agentYouTubeOptions(input: {
  youtubeConsent: unknown;
  routineId: unknown;
  actorId: unknown;
  client?: unknown;
}): YouTubeSendOptions {
  if (typeof input.routineId === 'string' && input.routineId) return { onMissing: 'hold' };
  const consent = input.youtubeConsent;
  const actor = typeof input.actorId === 'string' ? input.actorId : '';
  if (actor && consent && typeof consent === 'object' && (consent as { userConsented?: unknown }).userConsented === true) {
    const c = consent as { client?: unknown; batchSize?: unknown };
    const client = typeof c.client === 'string' && c.client ? c.client.slice(0, 40) : typeof input.client === 'string' ? input.client : null;
    const batchSize = typeof c.batchSize === 'number' && Number.isInteger(c.batchSize) && c.batchSize > 0 ? c.batchSize : 1;
    return { consent: { source: 'chat', userId: actor, client, batchSize } };
  }
  return { onMissing: 'refuse' };
}
