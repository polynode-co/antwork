/**
 * A post's engagement history has ONE home, and deleting the post has to clear it.
 *
 * `post_metric_snapshots` replaced the `posts/{id}/metrics_history`
 * subcollection, which PostHog's Firebase warehouse source could not sync — it
 * reads collections, and a subcollection is only reachable by collection-group
 * query. Orphaned rows there do not merely linger, they SYNC, so a hard-deleted
 * post would keep reporting engagement in every SQL query over that table with
 * no post left to explain it.
 *
 * These tests pin the delete and the `preserveAnalytics` contract that decides
 * whether it runs. They also pin the absence of the old subcollection delete:
 * a second storage location is exactly the thing that produced a missing
 * cascade last time.
 */
import { deletePostWithCascade } from '@/lib/posts/delete-post';
import { CloudTasksService } from '@/services/cloud-tasks-service';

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

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => 'ts' }, FieldValue: { delete: () => 'del' } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) =>
      name === 'posts'
        ? { doc: () => postRef }
        : pagedCollection(name),
    batch: () => batch,
  }),
}));

jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: {
    cancelScheduledPost: jest.fn().mockResolvedValue(undefined),
    schedulePostDeletion: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (workspaceId: string, actorId: string) => (workspaceId === 'ws1' ? 'owner-1' : actorId)),
  isWorkspaceMember: jest.fn().mockResolvedValue(true),
}));

// Owners asked for youtube.force-ssl (the allow-listed accounts); nobody by default.
const mockForceSslOwners = new Set<string>();
jest.mock('@/lib/socials/youtube-scopes', () => ({
  youtubeForceSslRequestedFor: (id: string | null | undefined) => !!id && mockForceSslOwners.has(id),
}));

describe('deletePostWithCascade engagement history', () => {
  beforeEach(() => {
    deletedCollections.length = 0;
    batch.delete.mockClear();
    batch.commit.mockClear();
  });

  it('clears the snapshots when analytics are not preserved', async () => {
    postRef.get.mockResolvedValue(docSnap({ status: 'draft', workspaceId: 'ws1' }));

    await deletePostWithCascade('p1', { preserveAnalytics: false });

    expect(deletedCollections).toContain('post_metric_snapshots');
  });

  it('no longer touches the retired subcollection', async () => {
    // If this fails, something reintroduced a second home for the same data.
    postRef.get.mockResolvedValue(docSnap({ status: 'draft', workspaceId: 'ws1' }));

    await deletePostWithCascade('p1', { preserveAnalytics: false });

    expect(deletedCollections).not.toContain('metrics_history');
  });

  it('clears neither when analytics are preserved', async () => {
    postRef.get.mockResolvedValue(docSnap({ status: 'published', workspaceId: 'ws1' }));

    await deletePostWithCascade('p1', { preserveAnalytics: true });

    expect(deletedCollections).not.toContain('post_metric_snapshots');
  });

  it('hands the platform delete everything it needs before the post is removed', async () => {
    // The task runs after the hard delete below; it cannot read this document.
    postRef.get.mockResolvedValue(
      docSnap({
        status: 'published',
        workspaceId: 'ws1',
        accountId: 'acc-1',
        platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:9' } },
      })
    );

    await deletePostWithCascade('p1', { preserveAnalytics: false, deleteFromPlatforms: true });

    expect(CloudTasksService.schedulePostDeletion).toHaveBeenCalledWith('p1', 'linkedin', {
      platformPostId: 'urn:li:share:9',
      accountId: 'acc-1',
    });
    expect(postRef.delete).toHaveBeenCalled();
  });

  it.each(['instagram', 'tiktok'])('reports %s as unsupported instead of queueing a task bound to fail', async (platform) => {
    (CloudTasksService.schedulePostDeletion as jest.Mock).mockClear();
    postRef.get.mockResolvedValue(
      docSnap({
        status: 'published',
        workspaceId: 'ws1',
        accountId: 'acc-1',
        platformStatus: { [platform]: { status: 'success', postId: 'media-1' } },
      })
    );

    const result = await deletePostWithCascade('p1', { deleteFromPlatforms: true });

    expect(CloudTasksService.schedulePostDeletion).not.toHaveBeenCalled();
    expect(result.platformDeletionQueuedFor).toEqual([]);
    expect(result.platformDeletionUnsupported).toEqual([platform]);
  });
});

describe('deletePostWithCascade on YouTube (#3669)', () => {
  const youtubePost = () =>
    docSnap({
      status: 'published',
      workspaceId: 'ws1',
      accountId: 'acc-1',
      platformStatus: { youtube: { status: 'success', postId: 'vid-1' } },
    });

  beforeEach(() => {
    (CloudTasksService.schedulePostDeletion as jest.Mock).mockClear();
    mockForceSslOwners.clear();
    postRef.get.mockResolvedValue(youtubePost());
  });

  it('reports YouTube as unsupported where the owner holds no youtube.force-ssl: videos.delete would answer 403', async () => {
    const result = await deletePostWithCascade('p1', { deleteFromPlatforms: ['youtube'] });

    expect(CloudTasksService.schedulePostDeletion).not.toHaveBeenCalled();
    expect(result.platformDeletionQueuedFor).toEqual([]);
    expect(result.platformDeletionUnsupported).toEqual(['youtube']);
  });

  it('still queues the YouTube delete where the owner holds the scope', async () => {
    mockForceSslOwners.add('owner-1');

    const result = await deletePostWithCascade('p1', { deleteFromPlatforms: true });

    expect(CloudTasksService.schedulePostDeletion).toHaveBeenCalledWith('p1', 'youtube', { platformPostId: 'vid-1', accountId: 'acc-1' });
    expect(result.platformDeletionQueuedFor).toEqual(['youtube']);
    expect(result.platformDeletionUnsupported).toEqual([]);
  });
});
