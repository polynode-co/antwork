/**
 * Disconnecting an account moves its scheduled posts back to draft.
 *
 * Before this, they stayed scheduled on the released account and each one
 * failed at its slot as `account_disconnected` (2026-11-03: one workspace,
 * a Threads failure every 30 minutes for a day).
 */
import fs from 'fs';
import path from 'path';

type Doc = Record<string, unknown>;
const posts: Record<string, Doc> = {};
const writes: { id: string; data: Doc }[] = [];

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const q = (wheres: [string, unknown][]) => ({
        where: (f: string, _op: string, v: unknown) => q([...wheres, [f, v]]),
        get: async () => ({
          docs: Object.entries(posts)
            .filter(([, d]) => wheres.every(([f, v]) => d[f] === v))
            .map(([id, d]) => ({ id, data: () => d })),
        }),
      });
      return {
        ...q([]),
        doc: (id: string) => ({
          update: async (data: Doc) => {
            writes.push({ id, data });
          },
        }),
      };
    },
  }),
}));

const cancel = jest.fn(async (_name: string) => true);
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { cancelScheduledPost: (name: string) => cancel(name) },
}));
const report = jest.fn(async () => {});
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: (...a: unknown[]) => report(...(a as [])) }));

import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts';

beforeEach(() => {
  for (const k of Object.keys(posts)) delete posts[k];
  writes.length = 0;
  cancel.mockReset().mockResolvedValue(true);
  report.mockClear();
});

describe('draftScheduledPostsForAccount', () => {
  it('drafts only the account’s scheduled posts and cancels their tasks', async () => {
    posts.a = { accountId: 'acc1', status: 'scheduled', cloudTaskName: 'task-a', scheduledFor: 'later' };
    posts.b = { accountId: 'acc1', status: 'scheduled' };
    posts.c = { accountId: 'acc1', status: 'published' };
    posts.d = { accountId: 'acc2', status: 'scheduled', cloudTaskName: 'task-d' };

    await expect(draftScheduledPostsForAccount('acc1', 'u1')).resolves.toBe(2);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith('task-a');
    expect(writes.map((w) => w.id).sort()).toEqual(['a', 'b']);
    for (const w of writes) {
      expect(w.data.status).toBe('draft');
      // The time stays, so rescheduling after a reconnect is one step.
      expect(w.data).not.toHaveProperty('scheduledFor');
    }
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps going when one post cannot be moved, and reports once', async () => {
    posts.a = { accountId: 'acc1', status: 'scheduled', cloudTaskName: 'bad' };
    posts.b = { accountId: 'acc1', status: 'scheduled', cloudTaskName: 'bad' };
    posts.c = { accountId: 'acc1', status: 'scheduled', cloudTaskName: 'ok' };
    cancel.mockImplementation(async (name: string) => {
      if (name === 'bad') throw new Error('tasks down');
      return true;
    });

    await expect(draftScheduledPostsForAccount('acc1', 'u1')).resolves.toBe(1);
    expect(writes.map((w) => w.id)).toEqual(['c']);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(
      expect.any(Error),
      'socials.disconnect.draft_scheduled',
      expect.objectContaining({ failed: 2, moved: 1 }),
    );
  });

  it('does nothing when the account has no scheduled posts', async () => {
    await expect(draftScheduledPostsForAccount('acc1', 'u1')).resolves.toBe(0);
    expect(writes).toHaveLength(0);
  });
});

describe('the disconnect route', () => {
  const route = fs.readFileSync(
    path.join(process.cwd(), 'src/app/api/socials/[accountId]/disconnect/route.ts'),
    'utf8',
  );

  it('drafts the scheduled posts after releasing the account, and answers the count', () => {
    const release = route.indexOf('await accountRef.update(');
    const draft = route.indexOf('draftScheduledPostsForAccount(accountId');
    expect(release).toBeGreaterThan(-1);
    expect(draft).toBeGreaterThan(release);
    expect(route).toMatch(/movedToDraft,\s*\}\);\s*\}\s*catch/);
  });
});
