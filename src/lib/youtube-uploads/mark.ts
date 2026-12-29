import { getAdminDb } from '@/lib/firebase-admin';
import { releaseUpload, type ApproveRefusal } from './approve';
import { loadChannel, mayApprove, type ReviewWorkspace } from './approver';
import { loadSources } from './sources';
import { getUpload, stateCollection, type FileState } from './store';

/**
 * The person's own answer about a file: "Not for YouTube", or "It's on
 * YouTube" for one whose upload broke off at the very end. The library file is
 * not touched: the answer lives in `youtube_queue_state`, which only the web
 * app reads.
 */
export type Mark = NonNullable<FileState['mark']>;

export async function markFile(
  uid: string,
  workspace: ReviewWorkspace,
  fileId: string,
  mark: Mark | null,
): Promise<{ ok: true } | ({ ok: false } & ApproveRefusal)> {
  const ref = stateCollection().doc(fileId);
  const before = (await ref.get()).data() as FileState | undefined;
  if (before ? before.workspaceId !== workspace.id : !(await loadSources(workspace.id)).some((s) => s.fileId === fileId)) {
    return { ok: false, code: 'gone' };
  }

  const held = before?.upload ? await getUpload(workspace.id, before.upload.id) : null;
  if (held && mark === 'already_on_youtube' && held.status === 'failed' && held.problem === 'check') {
    // It ends an approved upload, so it is an approver's to say.
    if (!mayApprove(uid, workspace, (await loadChannel(workspace.id, held.accountId)) ?? undefined)) return { ok: false, code: 'not_allowed' };
    return (await releaseUpload(held.id, ['failed'], mark)) ? { ok: true } : { ok: false, code: 'too_late' };
  }

  const written = await getAdminDb().runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data() as FileState | undefined;
    if (current?.upload) return false;
    tx.set(ref, { ...(current ?? {}), workspaceId: workspace.id, mark, updatedAt: new Date() });
    return true;
  });
  if (written) return { ok: true };
  return held ? { ok: false, code: 'already_approved', upload: held } : { ok: false, code: 'too_late' };
}
