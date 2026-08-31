/**
 * A post's engagement history lives in two places, so deleting it has to clear
 * two places.
 *
 * `metrics_history` is the subcollection the rollup reads. `post_metric_snapshots`
 * is the flat top-level mirror, which exists only because PostHog's Firebase
 * warehouse source syncs collections and cannot reach a subcollection. The
 * mirror was added without a cascade, and orphaned rows there do not merely
 * linger — they SYNC, so a hard-deleted post would keep reporting engagement in
 * every SQL query over that table, with no post left to explain it.
 *
 * These tests pin both deletes, and the `preserveAnalytics` contract that
 * decides whether either runs.
 */
import { deletePostWithCascade } from '@/lib/posts/delete-post';

const batch = { delete: jest.fn(), commit: jest.fn().mockResolvedValue(undefined) };
const deletedCollections: string[] = [];

function docSnap(data: Record<string, unknown> | null) {
  return { exists: data !== null, data: () => data, ref: { id: 'doc' } };
}

/** One row, then empty — enough to prove the loop ran against a collection. */
function pagedCollection(name: string) {
  let served = false;
  return {
    limit: () => ({
      get: async () => {
        if (served) return { empty: true, size: 0, docs: [] };
        served = true;
        deletedCollections.push(name);
        return { empty: false, size: 1, docs: [docSnap({})] };
      },
    }),
    where: () => ({
      limit: () => ({
        get: async () => {
          if (served) return { empty: true, size: 0, docs: [] };
          served = true;
          deletedCollections.push(name);
          return { empty: false, size: 1, docs: [docSnap({})] };
        },
      }),
    }),
  };
}

const postRef = {
  get: jest.fn(),
  update: jest.fn().mockResolvedValue(undefined),
  delete: jest.fn().mockResolvedValue(undefined),
  collection: (name: string) => pagedCollection(name),
};

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) =>
      name === 'posts'
        ? { doc: () => postRef }
        : pagedCollection(name),
    batch: () => batch,
  }),
  admin: { firestore: { Timestamp: { now: () => 'ts' }, FieldValue: { delete: () => 'del' } } },
}));

jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: {
    cancelScheduledPost: jest.fn().mockResolvedValue(undefined),
    schedulePostDeletion: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn().mockResolvedValue(true) }));

describe('deletePostWithCascade engagement history', () => {
  beforeEach(() => {
    deletedCollections.length = 0;
    batch.delete.mockClear();
    batch.commit.mockClear();
  });

  it('clears BOTH homes when analytics are not preserved', async () => {
    postRef.get.mockResolvedValue(docSnap({ status: 'draft', workspaceId: 'ws1' }));

    await deletePostWithCascade('p1', { preserveAnalytics: false });

    expect(deletedCollections).toContain('metrics_history');
    // The regression this file exists for.
    expect(deletedCollections).toContain('post_metric_snapshots');
  });

  it('clears neither when analytics are preserved', async () => {
    postRef.get.mockResolvedValue(docSnap({ status: 'published', workspaceId: 'ws1' }));

    await deletePostWithCascade('p1', { preserveAnalytics: true });

    expect(deletedCollections).not.toContain('metrics_history');
    expect(deletedCollections).not.toContain('post_metric_snapshots');
  });
});
