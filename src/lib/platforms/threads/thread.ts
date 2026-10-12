/**
 * Threads API pieces that need no Firestore: the container readiness poll, and
 * one reply in a thread chain.
 *
 * Kept out of `publisher.ts`, which reads Firestore at import time, so the
 * chain is testable with nothing but a mocked `fetch`.
 */
import { isThreadsContainerNotReady } from '../common/error-parser';

const GRAPH = 'https://graph.threads.net/v1.0';

/**
 * Poll a Threads container until it can be published.
 *
 * `FINISHED` is ready. `ERROR` and `EXPIRED` will never be, so they return
 * immediately and the publish call reports the real error. Anything else
 * (`IN_PROGRESS`, a failed status read) waits and tries again until
 * `maxWaitMs`, then the publish is attempted anyway: a status endpoint
 * hiccup must not be what fails a post.
 */
export async function waitForThreadsContainer(
  creationId: string,
  accessToken: string,
  maxWaitMs: number,
): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  let delay = 1000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(
        `${GRAPH}/${creationId}?fields=status&access_token=${encodeURIComponent(accessToken)}`,
      );
      if (res.ok) {
        const { status } = (await res.json()) as { status?: string };
        if (status === 'FINISHED' || status === 'ERROR' || status === 'EXPIRED' || status === 'PUBLISHED') return;
      }
    } catch {
      // error-reporting: log-only — a failed status read just means we wait
      // and try again; the publish call reports any real problem.
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(delay, Math.max(0, deadline - Date.now()))));
    delay = Math.min(delay * 2, 5000);
  }
}

/**
 * Publish `text` as a reply to `replyToId` on the account's own profile, and
 * return the reply's media id.
 *
 * Same two steps as any Threads post (create a TEXT container, publish it),
 * with `reply_to_id` on the container. Throws on any refusal; the chain
 * records it. No token-expiry handling: the first part just published with
 * this same token, so a reply refused for auth is a permission problem, not a
 * dead connection, and must not deactivate the account.
 */
export async function publishThreadsReply(
  account: { accountId: string; accessToken: string },
  text: string,
  replyToId: string,
  opts: { maxWaitMs?: number } = {},
): Promise<string> {
  const containerResponse = await fetch(`${GRAPH}/${account.accountId}/threads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      access_token: account.accessToken,
      media_type: 'TEXT',
      text,
      reply_to_id: replyToId,
    }),
  });
  if (!containerResponse.ok) {
    const errorText = await containerResponse.text();
    throw new Error(`Threads API error (${containerResponse.status}): ${errorText}`);
  }
  const { id: creationId } = (await containerResponse.json()) as { id?: string };
  if (!creationId) throw new Error('Threads returned no container id for the reply.');

  await waitForThreadsContainer(creationId, account.accessToken, opts.maxWaitMs ?? 10000);

  const publishOnce = () =>
    fetch(`${GRAPH}/${account.accountId}/threads_publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creation_id: creationId, access_token: account.accessToken }),
    });
  let publishResponse = await publishOnce();
  if (!publishResponse.ok) {
    const firstError = await publishResponse.clone().text();
    if (isThreadsContainerNotReady(firstError)) {
      await new Promise(resolve => setTimeout(resolve, 5000));
      publishResponse = await publishOnce();
    }
  }
  if (!publishResponse.ok) {
    const errorText = await publishResponse.text();
    throw new Error(`Threads publish error (${publishResponse.status}): ${errorText}`);
  }
  const { id } = (await publishResponse.json()) as { id?: string };
  if (!id) throw new Error('Threads returned no id for the published reply.');
  return id;
}
