import type { Firestore } from 'firebase-admin/firestore';
import { ROUTINES_COLLECTION } from './routines';

/**
 * Whether `publishedIds` are the workspace's only published posts and it has
 * no routine yet: the moment Autopilot is first offered (decided 2026-11-10,
 * #2640). The agent's `is_first_publish` (agent-service/app/firestore/posts.py)
 * answers the same question for `publish_post`.
 *
 * Two reads at most: published posts limited to one more than were just
 * published, and a `.limit(1)` existence check on routines.
 */
export async function isFirstPublish(db: Firestore, workspaceId: string, publishedIds: string[]): Promise<boolean> {
  if (!(await onlyPublished(db, workspaceId, publishedIds))) return false;
  return !(await hasRoutine(db, workspaceId));
}

/**
 * The workspace's published posts when `publishedIds` are all of them, else
 * null: the "first publish" both first-publish offers start from (Autopilot
 * here, a second network in `second-network-offer.ts`). One read, limited to
 * one more than were just published.
 */
export async function onlyPublished(
  db: Firestore,
  workspaceId: string,
  publishedIds: string[]
): Promise<Array<{ id: string; platform: string | null }> | null> {
  if (publishedIds.length === 0) return null;
  const ids = new Set(publishedIds);
  const published = await db
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'published')
    .limit(publishedIds.length + 1)
    .get();
  if (published.docs.some((d) => !ids.has(d.id))) return null;
  return published.docs.map((d) => {
    const platform = (d.data?.() as { platform?: unknown } | undefined)?.platform;
    return { id: d.id, platform: typeof platform === 'string' && platform ? platform : null };
  });
}

/** Whether the workspace has a routine: Autopilot is already on. One `.limit(1)` read. */
export async function hasRoutine(db: Firestore, workspaceId: string): Promise<boolean> {
  const routines = await db.collection(ROUTINES_COLLECTION).where('workspaceId', '==', workspaceId).limit(1).get();
  return !routines.empty;
}
