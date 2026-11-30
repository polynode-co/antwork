/**
 * The two platform-standing guards in front of every schedule and publish.
 *
 * They exist because one account published X and Threads posts through Antwork in bursts
 * minutes apart, and X's automation rules forbid
 * both the bursts and repeated text. What is pinned here is the edge of each
 * rule: what counts as a repeat, what counts as too close, and which posts the
 * guards must leave alone (other platforms, the post itself, deleted posts).
 */

interface StoredPost {
  id: string;
  scheduledFor: Date;
  text: string;
  deletedAt?: Date;
}

let stored: StoredPost[] = [];
let filters: Array<[string, string, unknown]> = [];

let ownerDoc: Record<string, unknown> | undefined = {};

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => {
      if (name === 'users') return { doc: () => ({ get: async () => ({ data: () => ownerDoc }) }) };
      // Each query keeps its own range; `filters` records every read.
      const own: Array<[string, string, unknown]> = [];
      const query = {
        where(field: string, op: string, value: unknown) {
          filters.push([field, op, value]);
          own.push([field, op, value]);
          return query;
        },
        orderBy: () => query,
        limit: () => query,
        async get() {
          const range = own.filter(([f]) => f === 'scheduledFor');
          const rows = stored.filter((p) =>
            range.every(([, op, v]) =>
              op === '>=' ? p.scheduledFor >= (v as Date) : p.scheduledFor <= (v as Date)
            )
          );
          return {
            docs: rows.map((p) => ({
              id: p.id,
              data: () => ({ scheduledFor: p.scheduledFor, content: { text: p.text }, deletedAt: p.deletedAt }),
            })),
          };
        },
      };
      return query;
    },
  })),
}));

import { hasLink } from '@/lib/platforms/x/has-link';
import {
  assertNotDuplicate,
  assertPostingAllowed,
  isPostingGuardRefusal,
  isSubstantiallySimilar,
  nextFreeSlot,
  postingGuardRefusalPayload,
  movingPostIdsFrom,
  MIN_GAP_MS,
} from '@/lib/posts/posting-guards';

const NOON = new Date('2026-10-13T12:00:00Z');
const minutes = (n: number) => new Date(NOON.getTime() + n * 60_000);
const LONG = 'Shipped a calendar view today that finally shows every account side by side for the week';

async function refusal(input: Partial<Parameters<typeof assertPostingAllowed>[0]>) {
  try {
    await assertPostingAllowed({
      postId: 'new',
      workspaceId: 'ws1',
      accountId: 'acc1',
      platform: 'x',
      text: 'Something entirely new to say',
      deliverAt: NOON,
      ...input,
    });
    return null;
  } catch (error) {
    if (isPostingGuardRefusal(error)) return error;
    throw error;
  }
}

beforeEach(() => {
  stored = [];
  filters = [];
  ownerDoc = {};
});

describe('isSubstantiallySimilar', () => {
  it('treats the same words with different links, tags and punctuation as a repeat', () => {
    expect(isSubstantiallySimilar('Big news: we launched! https://a.co/1 #ship', 'big news we launched https://b.co/2')).toBe(true);
  });

  it('catches a long post with one word swapped', () => {
    expect(isSubstantiallySimilar(LONG, LONG.replace('today', 'tonight'))).toBe(true);
  });

  it('lets short posts that merely share words through', () => {
    expect(isSubstantiallySimilar('Good morning everyone', 'Good morning team')).toBe(false);
  });

  it('lets a genuinely different long post through', () => {
    expect(isSubstantiallySimilar(LONG, 'Our pricing page now explains usage billing in one table instead of four paragraphs')).toBe(false);
  });
});

describe('nextFreeSlot', () => {
  it('walks past a chain of posts until a 10-minute gap opens', () => {
    const slot = nextFreeSlot(NOON, [minutes(-3), minutes(5), minutes(14)]);
    expect(slot.getTime()).toBe(minutes(14).getTime() + MIN_GAP_MS);
  });

  it('keeps the wanted time when it is already clear', () => {
    expect(nextFreeSlot(NOON, [minutes(-10), minutes(10)]).getTime()).toBe(NOON.getTime());
  });
});

describe('assertPostingAllowed', () => {
  it('refuses a repeat of a post from last week on the same account', async () => {
    stored = [{ id: 'old', scheduledFor: minutes(-7 * 24 * 60), text: LONG }];
    const r = await refusal({ text: LONG });
    expect(r?.code).toBe('duplicate_post');
    expect(postingGuardRefusalPayload(r!)).toMatchObject({ error: 'duplicate_post', duplicateOf: 'old', platform: 'x' });
  });

  it('refuses a post 4 minutes after another, and names the next free slot', async () => {
    stored = [{ id: 'a', scheduledFor: minutes(-4), text: 'Earlier post' }];
    const r = await refusal({});
    expect(r?.code).toBe('posting_too_close');
    expect(r?.nextAvailableAt?.toISOString()).toBe(minutes(6).toISOString());
  });

  it('names a slot past posts booked beyond the first read', async () => {
    // A queued account: posts every 10 minutes from 12:04. The first read
    // stops at 12:10, which alone suggests 12:14, and 12:14 is taken; the retry
    // cron can hit exactly this.
    stored = [4, 14, 24, 34].map((m) => ({ id: `q${m}`, scheduledFor: minutes(m), text: `Queued ${m}` }));
    const r = await refusal({});
    expect(r?.code).toBe('posting_too_close');
    expect(r?.nextAvailableAt?.toISOString()).toBe(minutes(44).toISOString());
  });

  it('reads ahead only when it refuses', async () => {
    stored = [{ id: 'a', scheduledFor: minutes(-60), text: 'Long ago' }];
    expect(await refusal({})).toBeNull();
    expect(filters.filter(([f, op]) => f === 'scheduledFor' && op === '>=')).toHaveLength(1);
  });

  it('also refuses when the neighbour comes after, within the window', async () => {
    stored = [{ id: 'b', scheduledFor: minutes(9), text: 'Later post' }];
    expect((await refusal({}))?.code).toBe('posting_too_close');
  });

  it('allows a post exactly 10 minutes from its neighbours', async () => {
    stored = [
      { id: 'a', scheduledFor: minutes(-10), text: 'Before' },
      { id: 'b', scheduledFor: minutes(10), text: 'After' },
    ];
    expect(await refusal({})).toBeNull();
  });

  it('ignores the post being committed and deleted posts', async () => {
    stored = [
      { id: 'new', scheduledFor: NOON, text: 'Something entirely new to say' },
      { id: 'gone', scheduledFor: minutes(5), text: 'Deleted', deletedAt: NOON },
    ];
    expect(await refusal({})).toBeNull();
  });

  it('leaves platforms without these rules alone, without reading anything', async () => {
    stored = [{ id: 'a', scheduledFor: minutes(-1), text: 'Something entirely new to say' }];
    expect(await refusal({ platform: 'linkedin' })).toBeNull();
    expect(filters).toHaveLength(0);
  });

  it('checks Threads too', async () => {
    stored = [{ id: 'a', scheduledFor: minutes(-5), text: 'Earlier' }];
    expect((await refusal({ platform: 'threads' }))?.code).toBe('posting_too_close');
  });

  it('reports a duplicate before spacing when both apply', async () => {
    stored = [{ id: 'a', scheduledFor: minutes(-5), text: LONG }];
    expect((await refusal({ text: LONG }))?.code).toBe('duplicate_post');
  });
});

describe('a batch held to its final layout (movingPostIds)', () => {
  // A packed X queue: posts every 10 minutes from noon. Making room at 12:10
  // moves b and c 10 minutes later; one user's assistant needed a long run of calls for this
  // when every move was checked against the times its own batch leaves.
  const packed = () => [
    { id: 'a', scheduledFor: minutes(0), text: 'Post a about one thing' },
    { id: 'b', scheduledFor: minutes(10), text: 'Post b about another' },
    { id: 'c', scheduledFor: minutes(20), text: 'Post c about a third' },
  ];

  it('one post at a time, b moving onto c\'s time is refused', async () => {
    stored = packed();
    expect((await refusal({ postId: 'b', deliverAt: minutes(20), text: 'Post b about another' }))?.code).toBe('posting_too_close');
  });

  it('with c still to move, b moves onto its time', async () => {
    stored = packed();
    expect(await refusal({ postId: 'b', deliverAt: minutes(20), text: 'Post b about another', movingPostIds: ['c'] })).toBeNull();
  });

  it('a post that stays still counts', async () => {
    stored = packed();
    const r = await refusal({ postId: 'c', deliverAt: minutes(3), text: 'Post c about a third', movingPostIds: ['b'] });
    expect(r?.code).toBe('posting_too_close');
    // The slot it names skips only the posts that stay (a at noon, b leaving 12:10).
    expect(r?.nextAvailableAt?.toISOString()).toBe(minutes(10).toISOString());
  });

  it('a moving post is still compared for repeats', async () => {
    stored = [{ id: 'old', scheduledFor: minutes(-60), text: LONG }];
    expect((await refusal({ text: LONG, movingPostIds: ['old'] }))?.code).toBe('duplicate_post');
  });
});

describe('no post can be named to skip the guards', () => {
  // #3120 let the composer list "replaced" post ids the guards left out, and
  // the browser chose the list: a post named there but never deleted escaped
  // the duplicate and burst checks. The composer now edits and publishes a
  // scheduled post in place, so nothing is left out but the post itself.
  it('a stray replacingPostIds is ignored: the scheduled repeat still refuses', async () => {
    stored = [{ id: 'old', scheduledFor: minutes(-60), text: LONG }];
    const r = await refusal({ text: LONG, replacingPostIds: ['old'] } as never);
    expect(r?.code).toBe('duplicate_post');
    expect(r?.duplicateOf).toBe('old');
  });

  it('and so does the burst check', async () => {
    stored = [{ id: 'old', scheduledFor: minutes(2), text: 'Older wording of the same post' }];
    expect((await refusal({ replacingPostIds: ['old'] } as never))?.code).toBe('posting_too_close');
  });

  it('a post edited in place is never a repeat of itself', async () => {
    stored = [{ id: 'p1', scheduledFor: minutes(60), text: LONG }];
    expect(await refusal({ postId: 'p1', text: LONG, deliverAt: minutes(90) })).toBeNull();
  });
});

describe('assertNotDuplicate (an in-place edit of a scheduled post)', () => {
  async function duplicateRefusal(input: Partial<Parameters<typeof assertNotDuplicate>[0]>) {
    try {
      await assertNotDuplicate({
        postId: 'p1',
        workspaceId: 'ws1',
        accountId: 'acc1',
        platform: 'x',
        text: LONG,
        deliverAt: NOON,
        ...input,
      });
      return null;
    } catch (error) {
      if (isPostingGuardRefusal(error)) return error;
      throw error;
    }
  }

  it('refuses text that repeats another committed post on the account', async () => {
    stored = [{ id: 'other', scheduledFor: minutes(-24 * 60), text: LONG }];
    const r = await duplicateRefusal({});
    expect(r?.code).toBe('duplicate_post');
    expect(r?.duplicateOf).toBe('other');
  });

  it('leaves the post itself out', async () => {
    stored = [{ id: 'p1', scheduledFor: NOON, text: LONG }];
    expect(await duplicateRefusal({})).toBeNull();
  });

  it('does not check the gap: a neighbour minutes away is not its business', async () => {
    stored = [{ id: 'near', scheduledFor: minutes(2), text: 'Something entirely different' }];
    expect(await duplicateRefusal({})).toBeNull();
  });

  it('only on the guarded platforms', async () => {
    stored = [{ id: 'other', scheduledFor: minutes(-60), text: LONG }];
    expect(await duplicateRefusal({ platform: 'linkedin' })).toBeNull();
    expect((await duplicateRefusal({ platform: 'threads' }))?.code).toBe('duplicate_post');
  });
});

describe('movingPostIdsFrom', () => {
  it('takes a list of document ids and nothing else', () => {
    expect(movingPostIdsFrom(['a', 'b'])).toEqual(['a', 'b']);
    expect(movingPostIdsFrom([])).toBeUndefined();
    expect(movingPostIdsFrom('a')).toBeUndefined();
    expect(movingPostIdsFrom(['a', 3])).toBeUndefined();
    expect(movingPostIdsFrom(['a/b'])).toBeUndefined();
    expect(movingPostIdsFrom(Array.from({ length: 51 }, (_, i) => `p${i}`))).toBeUndefined();
  });
});

describe('links in X posts are a paid feature', () => {
  // An X post with a link costs $0.20 against $0.015 without one.
  const PAID = { accountSubscriptionId: 'sub_1' };

  it.each([
    'Read it here https://example.com/post',
    'Shop now at shopexample.com',
    'See www.example.org',
    'Try stockexample.cc today',
  ])('sees a link in %j', (text) => {
    expect(hasLink(text)).toBe(true);
  });

  it.each(['Shipped v2 today, details in my bio', 'Node.js and React tips', 'Up 3.5% this week'])('sees none in %j', (text) => {
    expect(hasLink(text)).toBe(false);
  });

  it('refuses a free X post with a link, with a message that says why', async () => {
    const r = await refusal({ text: 'New post https://example.com', ownerId: 'uid-1' });
    expect(r?.code).toBe('x_link_requires_paid');
    expect(postingGuardRefusalPayload(r!).message).toMatch(/paid plan|upgrade/i);
    // Worded and linked like every plan limit, both ways forward named.
    const body = postingGuardRefusalPayload(r!) as Record<string, unknown>;
    expect(String(body.upgradeUrl)).toContain('/billing?plan=pro&reason=x_links&ref=mcp_x_links');
    expect(String(body.userMessage)).toMatch(/without the link/);
    expect(body.retryable).toBe(false);
  });

  it('lets a paid owner post the link', async () => {
    ownerDoc = PAID;
    expect(await refusal({ text: 'New post https://example.com', ownerId: 'uid-1' })).toBeNull();
  });

  it('leaves Threads links and link-free X posts alone', async () => {
    expect(await refusal({ platform: 'threads', text: 'New post https://example.com', ownerId: 'uid-1' })).toBeNull();
    expect(await refusal({ text: 'Something entirely new to say', ownerId: 'uid-1' })).toBeNull();
  });

  it('does not refuse a post our own retry re-sends, which was accepted before the rule', async () => {
    expect(
      await refusal({ text: 'New post https://example.com', ownerId: 'uid-1', enforceXLinkRule: false }),
    ).toBeNull();
  });
});

