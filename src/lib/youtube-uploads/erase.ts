import { getAdminDb } from '@/lib/firebase-admin';
import { deleteFrozen, deleteWorkspaceFrozen } from './freeze';
import { remindersCollection, stateCollection, uploadsCollection, type FileState } from './store';

/**
 * Deleting uploads with their private copies: a channel's, a workspace's, and
 * a person's name on the approvals they gave. Each step can run again, and an
 * upload's document goes after its files, so a failed run leaves the record
 * of what is still to delete.
 */

const BATCH = 200;

async function eachPage(query: FirebaseFirestore.Query, handle: (doc: FirebaseFirestore.QueryDocumentSnapshot) => Promise<void>): Promise<void> {
  for (;;) {
    const page = await query.limit(BATCH).get();
    for (const doc of page.docs) await handle(doc);
    if (page.size < BATCH) return;
  }
}

/**
 * One channel's uploads. The files stay in the library, so each keeps one
 * thing of ours: whether it already went up, so it is not offered again.
 */
export async function eraseChannelUploads(accountId: string): Promise<void> {
  await eachPage(uploadsCollection().where('accountId', '==', accountId), async (doc) => {
    const { workspaceId, fileId, status } = doc.data();
    await deleteFrozen(String(workspaceId), doc.id);
    const state = stateCollection().doc(String(fileId));
    await getAdminDb().runTransaction(async (tx) => {
      const current = (await tx.get(state)).data() as FileState | undefined;
      if (current?.upload?.id === doc.id) {
        tx.update(state, { upload: null, ...(status === 'published' ? { mark: 'already_on_youtube' } : {}), updatedAt: new Date() });
      }
      tx.delete(doc.ref);
    });
  });
}

/** Everything of a workspace that is being deleted. */
export async function eraseWorkspaceUploads(workspaceId: string): Promise<void> {
  await deleteWorkspaceFrozen(workspaceId);
  for (const collection of [uploadsCollection(), stateCollection(), remindersCollection()]) {
    await eachPage(collection.where('workspaceId', '==', workspaceId), async (doc) => {
      await doc.ref.delete();
    });
  }
}

/** Take a deleted person's id and name off the approvals they gave in other people's workspaces. */
export async function forgetApprover(userId: string): Promise<void> {
  await eachPage(uploadsCollection().where('approval.by', '==', userId), async (doc) => {
    await doc.ref.update({ 'approval.by': 'deleted', 'approval.byName': null });
  });
}
