/**
 * Covers the counting rule and the choke point together, since the whole point of
 * commitPost is that the two cannot be separated: a caller that reaches the write
 * has already passed the quota.
 */

interface FakePost {
  id: string;
  ownerId: string;
  status: string;
  scheduledFor: Date;
  deletedAt?: Date | null;
}

let userDoc: Record<string, unknown> | undefined;
let posts: FakePost[];
let writes: Array<{ id: string; data: Record<string, unknown> }>;
let capturedEvents: Array<{ event: string; properties: Record<string, unknown> }>;

// A query builder that records its filters and resolves them against `posts`.
function makeQuery() {
  const filters: Array<[string, string, unknown]> = [];
  let limitValue: number | undefined;

  const query = {
    where(field: string, op: string, value: unknown) {
      filters.push([field, op, value]);
      return query;
    },
    limit(n: number) {
      limitValue = n;
      return query;
    },
    async get() {
      return query._run();
    },
    _run() {
      let rows = posts;
      for (const [field, op, value] of filters) {
        rows = rows.filter((row) => {
          const actual = (row as unknown as Record<string, unknown>)[field];
          if (op === '==') return actual === value;
          if (op === 'in') return (value as unknown[]).includes(actual);
          if (op === '>=') return (actual as Date).getTime() >= (value as Date).getTime();
          if (op === '<') return (actual as Date).getTime() < (value as Date).getTime();
          return true;
        });
      }
      if (limitValue !== undefined) rows = rows.slice(0, limitValue);
      return {
        docs: rows.map((row) => ({
          id: row.id,
          get: (field: string) => (row as unknown as Record<string, unknown>)[field],
        })),
      };
    },
  };
  return query;
}

const docRef = (id: string) => ({
  id,
  _isDocRef: true as const,
  get: async () => ({ data: () => posts.find((p) => p.id === id) }),
  set: async (data: Record<string, unknown>) => {
    writes.push({ id, data });
  },
});

let runTransactionSpy: jest.Mock;

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: jest.fn() } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          doc: () => ({
            _isDocRef: true as const,
            _kind: 'user' as const,
            get: async () => ({ data: () => userDoc }),
          }),
        };
      }
      return {
        // Each `where` starts a fresh query, the way the real builder does.
        where: (field: string, op: string, value: unknown) =>
          makeQuery().where(field, op, value),
        doc: (id?: string) => docRef(id ?? `generated-${writes.length + 1}`),
      };
    },
    runTransaction: (...args: unknown[]) => runTransactionSpy(...args),
  })),
}));

jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: jest.fn(async () => {}),
}));

/**
 * A post quota, supplied by the test rather than read from a plan.
 *
 * No plan meters posts any more — `free` carried a 20-per-cycle cap until
 * 2026-08-31 and it was the last one. The machinery below is deliberately
 * retained (it is the enforcement half of a decision that could be taken
 * again), so its tests must keep proving it works: double-charging, cycle
 * boundaries, the missing-index escape hatch.
 *
 * Injecting the limit is what separates "does the counter work" from "does any
 * plan currently use it". Before this, these tests passed only as a side effect
 * of the free plan's number, so a pricing change silently deleted the coverage.
 */
/** The limit these tests inject. Referenced by the fixtures below. */
const TEST_POST_LIMIT = 3;

jest.mock('@/lib/plan-limits', () => {
  const actual = jest.requireActual('@/lib/plan-limits');
  return {
    ...actual,
    getPlanLimits: (plan: string) =>
      plan === 'free'
        ? { ...actual.PLAN_LIMITS.free, postsPerCycle: TEST_POST_LIMIT }
        : actual.getPlanLimits(plan),
  };
});

jest.mock('@/lib/server-analytics', () => ({
  captureServer: jest.fn(async (_id: string, event: string, properties: Record<string, unknown>) => {
    capturedEvents.push({ event, properties });
  }),
}));

import { commitPost, PostQuotaExceededError, quotaRefusalPayload } from '@/lib/posts/commit-post';
import { postQuotaRefusalText } from '@/lib/posts/post-quota-wording';
import { countCommittedPosts } from '@/lib/quota-helpers';
import { resolveBillingCycle } from '@/lib/billing-cycle';

const OWNER = 'user-1';
const WORKSPACE = 'ws-1';

function seedFreeUser(createdAt = new Date('2026-07-21T10:00:00Z')) {
  userDoc = { plan: 'free', subscriptionStatus: 'active', createdAt };
}

function committedPost(id: string, scheduledFor: string, overrides: Partial<FakePost> = {}): FakePost {
  return {
    id,
    ownerId: OWNER,
    status: 'scheduled',
    scheduledFor: new Date(scheduledFor),
    ...overrides,
  };
}

/**
 * Pinned, because every fixture in this file is a fixed August date.
 *
 * `commitPost` resolves the billing cycle from the real clock, so on
 * 2026-09-01 the cycle became September, the August posts seeded to fill the
 * quota fell outside it, and five "at the limit" tests started asserting
 * against `used: 0`. They passed on the 31st and failed on the 1st, having
 * been green for weeks.
 *
 * That is worse than an ordinary broken test: `npm test` is the deploy's
 * verify step, so it blocked every deploy to either environment on a date
 * change alone, with nothing in the diff to explain it.
 */
beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.setSystemTime(new Date('2026-08-25T10:00:00Z'));
});

afterAll(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  posts = [];
  writes = [];
  capturedEvents = [];
  userDoc = undefined;

  // A transaction that just runs the body, with reads served from the fake store.
  runTransactionSpy = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      get: async (target: {
        _run?: () => unknown;
        _isDocRef?: boolean;
        _kind?: string;
        id?: string;
      }) => {
        if (target._kind === 'user') return { data: () => userDoc };
        if (target._isDocRef) return { data: () => posts.find((p) => p.id === target.id) };
        return target._run!();
      },
      set: async (ref: { id: string }, data: Record<string, unknown>) => {
        writes.push({ id: ref.id, data });
      },
    })
  );
});

describe('countCommittedPosts', () => {
  const cycle = resolveBillingCycle({ now: new Date('2026-08-25T10:00:00Z') });

  it('counts scheduled and published, and nothing else', () => {
    posts = [
      committedPost('a', '2026-08-24T10:00:00Z', { status: 'scheduled' }),
      committedPost('b', '2026-08-26T10:00:00Z', { status: 'published' }),
      committedPost('c', '2026-08-26T10:00:00Z', { status: 'draft' }),
      committedPost('d', '2026-08-26T10:00:00Z', { status: 'failed' }),
    ];

    return expect(countCommittedPosts(OWNER, cycle)).resolves.toBe(2);
  });

  it('releases the slot of a soft-deleted post', async () => {
    posts = [
      committedPost('a', '2026-08-24T10:00:00Z'),
      committedPost('b', '2026-08-24T10:00:00Z', {
        status: 'published',
        deletedAt: new Date('2026-08-25T00:00:00Z'),
      }),
    ];

    await expect(countCommittedPosts(OWNER, cycle)).resolves.toBe(1);
  });

  it('ignores posts delivering outside the cycle', async () => {
    posts = [
      committedPost('inside', '2026-08-24T10:00:00Z'),
      committedPost('before', '2026-07-30T10:00:00Z'),
      committedPost('after', '2026-10-01T10:00:00Z'),
    ];

    await expect(countCommittedPosts(OWNER, cycle)).resolves.toBe(1);
  });
});

describe('commitPost', () => {
  it('writes the post and its delivery time when under quota', async () => {
    seedFreeUser();

    const result = await commitPost({
      ownerId: OWNER,
      workspaceId: WORKSPACE,
      toStatus: 'scheduled',
      deliverAt: new Date('2026-08-24T07:30:00Z'),
      surface: 'web_create',
      fields: { content: { text: 'hi' } },
    });

    expect(result.quota?.used).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].data).toMatchObject({
      status: 'scheduled',
      ownerId: OWNER,
      scheduledFor: new Date('2026-08-24T07:30:00Z'),
    });
  });

  // The cost guarantee: an unlimited plan must not pay for the quota existing.
  it('never opens a transaction for an unlimited plan', async () => {
    userDoc = { plan: 'pro', subscriptionStatus: 'active', createdAt: new Date('2026-01-01T00:00:00Z') };

    await commitPost({
      ownerId: OWNER,
      workspaceId: WORKSPACE,
      toStatus: 'scheduled',
      deliverAt: new Date('2026-08-24T07:30:00Z'),
      surface: 'internal_schedule',
    });

    expect(runTransactionSpy).not.toHaveBeenCalled();
    expect(writes).toHaveLength(1);
  });

  describe('at the limit', () => {
    beforeEach(() => {
      seedFreeUser();
      // 20 slots taken inside the cycle starting 2026-08-21.
      posts = Array.from({ length: TEST_POST_LIMIT }, (_, i) =>
        committedPost(`p${i}`, '2026-08-24T07:30:00Z')
      );
    });

    it('reports the refusal with the surface that caused it', async () => {
      await expect(
        commitPost({
          ownerId: OWNER,
          workspaceId: WORKSPACE,
          toStatus: 'scheduled',
          deliverAt: new Date('2026-08-25T07:30:00Z'),
          surface: 'internal_schedule',
        })
      ).rejects.toBeInstanceOf(PostQuotaExceededError);

      expect(capturedEvents).toHaveLength(1);
      expect(capturedEvents[0].properties).toMatchObject({
        quota: 'posts_per_cycle',
        plan: 'free',
        used: TEST_POST_LIMIT,
        limit: TEST_POST_LIMIT,
        // `quota_surface`, not `surface`. This assertion passed while
        // production emitted `app` for every one of these, because the mock
        // stands in for `captureServer` and so never applied the stamp that
        // overwrote it. The test described the intent; nothing checked the
        // intent survived the call.
        quota_surface: 'internal_schedule',
      });
    });

    it('refuses and writes nothing', async () => {
      await expect(
        commitPost({
          ownerId: OWNER,
          workspaceId: WORKSPACE,
          toStatus: 'scheduled',
          deliverAt: new Date('2026-08-25T07:30:00Z'),
          surface: 'internal_schedule',
        })
      ).rejects.toBeInstanceOf(PostQuotaExceededError);

      expect(writes).toHaveLength(0);
    });

    // #3605: a YouTube upload the plan accepted during a trial, held by
    // Antwork's shared allowance until after the trial ended, was refused by
    // the Free limit when the cron re-sent it.
    it("lets Antwork's own retry of a held post through, without a refusal", async () => {
      const result = await commitPost({
        postId: 'held',
        ownerId: OWNER,
        workspaceId: WORKSPACE,
        toStatus: 'scheduled',
        deliverAt: new Date('2026-08-25T08:21:00Z'),
        surface: 'internal_retry',
        exemptFromPlanQuota: true,
      });

      expect(result.status).toBe('scheduled');
      expect(writes).toEqual([expect.objectContaining({ id: 'held', data: expect.objectContaining({ status: 'scheduled' }) })]);
      expect(capturedEvents).toHaveLength(0);
    });

    it('still refuses the same retry when it is not exempt', async () => {
      await expect(
        commitPost({
          postId: 'held',
          ownerId: OWNER,
          workspaceId: WORKSPACE,
          toStatus: 'scheduled',
          deliverAt: new Date('2026-08-25T08:21:00Z'),
          surface: 'web_retry',
        })
      ).rejects.toBeInstanceOf(PostQuotaExceededError);
      expect(writes).toHaveLength(0);
    });

    // Editing a post that already holds a slot must not be charged again,
    // or a full queue would become uneditable.
    it('does not double-charge a post already counted in this cycle', async () => {
      const result = await commitPost({
        // An id from the seeded set above, so this is an EDIT of a post that
        // already holds a slot rather than a new one over the limit.
        postId: 'p1',
        ownerId: OWNER,
        workspaceId: WORKSPACE,
        toStatus: 'scheduled',
        deliverAt: new Date('2026-08-26T07:30:00Z'),
        surface: 'web_update',
      });

      expect(result.quota?.used).toBe(TEST_POST_LIMIT);
      expect(writes).toHaveLength(1);
    });
  });

  it('charges a post moving into the cycle from outside it', async () => {
    seedFreeUser();
    posts = [
      ...Array.from({ length: TEST_POST_LIMIT }, (_, i) =>
        committedPost(`p${i}`, '2026-08-24T07:30:00Z'),
      ),
      committedPost('next-cycle', '2026-10-05T07:30:00Z'),
    ];

    // Rescheduling `next-cycle` into the full cycle has to be refused: its slot
    // was held against a different window.
    await expect(
      commitPost({
        postId: 'next-cycle',
        ownerId: OWNER,
        workspaceId: WORKSPACE,
        toStatus: 'scheduled',
        deliverAt: new Date('2026-08-27T07:30:00Z'),
        surface: 'web_update',
      })
    ).rejects.toBeInstanceOf(PostQuotaExceededError);
  });

  // #3603: the count is the month the post is dated in, not the month that
  // contains today. On prd a Free account with November full could neither
  // schedule nor move posts dated in December.
  describe('a post dated in a later month', () => {
    const SEPTEMBER = '2026-09-10T07:30:00Z';

    it('schedules into next month when this month is full and next month has room', async () => {
      seedFreeUser();
      posts = Array.from({ length: TEST_POST_LIMIT }, (_, i) => committedPost(`p${i}`, '2026-08-24T07:30:00Z'));

      const result = await commitPost({
        ownerId: OWNER,
        workspaceId: WORKSPACE,
        toStatus: 'scheduled',
        deliverAt: new Date(SEPTEMBER),
        surface: 'internal_schedule',
      });

      expect(result.quota?.used).toBe(0);
      expect(result.quota?.cycle.start).toEqual(new Date('2026-09-01T00:00:00Z'));
      expect(writes).toHaveLength(1);
    });

    it('moves a post within a later month that is at the limit', async () => {
      seedFreeUser();
      posts = [
        ...Array.from({ length: TEST_POST_LIMIT }, (_, i) => committedPost(`p${i}`, '2026-08-24T07:30:00Z')),
        ...Array.from({ length: TEST_POST_LIMIT }, (_, i) => committedPost(`s${i}`, '2026-09-04T07:30:00Z')),
      ];

      const result = await commitPost({
        postId: 's1',
        ownerId: OWNER,
        workspaceId: WORKSPACE,
        toStatus: 'scheduled',
        deliverAt: new Date(SEPTEMBER),
        surface: 'mcp_update',
      });

      expect(result.quota?.used).toBe(TEST_POST_LIMIT);
      expect(writes).toHaveLength(1);
    });

    it('refuses a full later month even though this month has room, and names that month', async () => {
      seedFreeUser();
      posts = Array.from({ length: TEST_POST_LIMIT }, (_, i) => committedPost(`s${i}`, '2026-09-04T07:30:00Z'));

      const error = await commitPost({
        ownerId: OWNER,
        workspaceId: WORKSPACE,
        toStatus: 'scheduled',
        deliverAt: new Date(SEPTEMBER),
        surface: 'internal_schedule',
      }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(PostQuotaExceededError);
      const quota = (error as PostQuotaExceededError).quota;
      expect(quota.cycle).toEqual({ start: new Date('2026-09-01T00:00:00Z'), end: new Date('2026-10-01T00:00:00Z') });
      expect(writes).toHaveLength(0);

      // The event the post-limit email reads: September's cycle, and no reset
      // day, because waiting for August's reset makes no room in September.
      expect(capturedEvents[0].properties).toMatchObject({ cycle_end: '2026-10-01T00:00:00.000Z', cycle_is_later: true });
      expect(capturedEvents[0].properties).not.toHaveProperty('posts_reset_on_en');

      const payload = quotaRefusalPayload(error as PostQuotaExceededError, WORKSPACE);
      expect(payload.cycleStart).toBe('2026-09-01T00:00:00.000Z');
      expect(payload.userMessage).toContain('already scheduled for the month starting September 1');
      expect(payload.userMessage).toContain('date this one in another month');
      expect(payload.userMessage).not.toContain('new posts fit again');
      expect(payload.message).toContain('date this post in another month');
      expect(postQuotaRefusalText(quota)).toContain('month starting September 1');
    });

    it('still words a refusal in this month with its reset', async () => {
      seedFreeUser();
      posts = Array.from({ length: TEST_POST_LIMIT }, (_, i) => committedPost(`p${i}`, '2026-08-24T07:30:00Z'));

      const error = (await commitPost({
        ownerId: OWNER,
        workspaceId: WORKSPACE,
        toStatus: 'scheduled',
        deliverAt: new Date('2026-08-28T07:30:00Z'),
        surface: 'internal_schedule',
      }).catch((e: unknown) => e)) as PostQuotaExceededError;

      expect(capturedEvents[0].properties).toMatchObject({ posts_reset_on_en: 'September 1' });
      expect(capturedEvents[0].properties).not.toHaveProperty('cycle_is_later');
      expect(quotaRefusalPayload(error).userMessage).toContain('new posts fit again from September 1');
      expect(postQuotaRefusalText(error.quota)).toContain('for this cycle');
    });
  });

  // The app and its index deploy on independent Cloud Build chains, so there is a
  // window where this query cannot run. Refusing everyone would be worse than
  // briefly not enforcing.
  it('lets the post through when the count index is missing', async () => {
    seedFreeUser();
    posts = Array.from({ length: 20 }, (_, i) => committedPost(`p${i}`, '2026-08-24T07:30:00Z'));

    const failedPrecondition = Object.assign(new Error('The query requires an index'), {
      code: 9,
    });
    const original = runTransactionSpy;
    runTransactionSpy = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (target: { _kind?: string; _isDocRef?: boolean; id?: string }) => {
          if (target._kind === 'user') return { data: () => userDoc };
          if (target._isDocRef) return { data: () => posts.find((p) => p.id === target.id) };
          throw failedPrecondition;
        },
        set: async (ref: { id: string }, data: Record<string, unknown>) => {
          writes.push({ id: ref.id, data });
        },
      })
    );

    const result = await commitPost({
      ownerId: OWNER,
      workspaceId: WORKSPACE,
      toStatus: 'scheduled',
      deliverAt: new Date('2026-08-25T07:30:00Z'),
      surface: 'web_create',
    });

    expect(result.quota?.indexUnavailable).toBe(true);
    expect(writes).toHaveLength(1);
    runTransactionSpy = original;
  });

  it('treats a cancelled paid plan as free', async () => {
    userDoc = { plan: 'pro', subscriptionStatus: 'canceled', createdAt: new Date('2026-07-21T10:00:00Z') };
    posts = Array.from({ length: 20 }, (_, i) => committedPost(`p${i}`, '2026-08-24T07:30:00Z'));

    await expect(
      commitPost({
        ownerId: OWNER,
        workspaceId: WORKSPACE,
        toStatus: 'scheduled',
        deliverAt: new Date('2026-08-25T07:30:00Z'),
        surface: 'web_create',
      })
    ).rejects.toBeInstanceOf(PostQuotaExceededError);
  });
});
