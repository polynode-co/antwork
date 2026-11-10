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
  if (publishedIds.length === 0) return false;
  const ids = new Set(publishedIds);
  const published = await db
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'published')
    .limit(publishedIds.length + 1)
    .get();
  if (published.docs.some((d) => !ids.has(d.id))) return false;
  const routines = await db.collection(ROUTINES_COLLECTION).where('workspaceId', '==', workspaceId).limit(1).get();
  return routines.empty;
}
