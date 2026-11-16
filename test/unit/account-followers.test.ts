/**
 * Account follower counts: each platform's fetcher maps its response (and its
 * refusals) to a reading, the daily snapshot is taken once per account per day,
 * and growth over a window is computed from the stored snapshots.
 */
import { fetchInstagramFollowers } from '@/lib/platforms/instagram/followers';
import { fetchFacebookFollowers } from '@/lib/platforms/facebook/followers';
import { fetchThreadsFollowers } from '@/lib/platforms/threads/followers';
import { fetchXFollowers } from '@/lib/platforms/x/followers';
import { fetchYouTubeFollowers } from '@/lib/platforms/youtube/followers';
import { fetchPinterestFollowers } from '@/lib/platforms/pinterest/followers';
import { fetchLinkedInOrgFollowers } from '@/lib/platforms/linkedin/followers';
import { readFollowers, staticFollowerReading } from '@/lib/platforms/followers';
import { asCount } from '@/lib/platforms/common/followers';
import { accountsDueForSnapshot, followerSnapshotId, snapshotDoc, xFollowerWeekday } from '@/lib/metrics/follower-snapshots';
import { summariseFollowers, type FollowerSnapshotRow } from '@/lib/metrics/follower-series';
import type { SocialAccount } from '@/types/database';

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }));
jest.mock('@/lib/platforms/instagram/token', () => ({
  isInstagramTokenExpired: () => false,
  refreshInstagramToken: jest.fn(),
}));
jest.mock('@/lib/platforms/threads/token', () => ({
  isThreadsTokenExpired: () => false,
  refreshThreadsToken: jest.fn(),
}));
const refreshX = jest.fn();
jest.mock('@/lib/platforms/x/token', () => ({
  isXTokenExpired: () => false,
  refreshXToken: (...args: unknown[]) => refreshX(...args),
}));
jest.mock('@/lib/platforms/youtube/token', () => ({
  isYouTubeTokenExpired: () => false,
  refreshYouTubeToken: jest.fn(),
}));
jest.mock('@/lib/platforms/pinterest/token', () => ({
  getPinterestApiBaseUrl: () => 'https://api.pinterest.com',
  refreshPinterestToken: jest.fn(),
}));
jest.mock('@/lib/platforms/linkedin/token', () => ({ refreshLinkedInToken: jest.fn() }));

const account = (over: Partial<SocialAccount> = {}) =>
  ({
    id: 'a1',
    workspaceId: 'w1',
    platform: 'instagram',
    accountId: '123',
    accountName: 'Acme',
    accountHandle: '@acme',
    accessToken: 't',
    isActive: true,
    expiresAt: new Date(Date.now() + 864e5),
    ...over,
  }) as unknown as SocialAccount;

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const status = (code: number) => new Response('{}', { status: code });

afterEach(() => {
  jest.restoreAllMocks();
  refreshX.mockReset();
});

describe('follower fetchers', () => {
  it('Instagram reads followers_count from the IG user, on the login type host', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(ok({ followers_count: 1520, id: '123' }));
    const out = await fetchInstagramFollowers(account({ loginType: 'instagram_business_login' }));
    expect(out).toEqual({ state: 'measured', followers: 1520 });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('https://graph.instagram.com/');
    expect(url).toContain('/123?fields=followers_count');
  });

  it('Facebook reads the Page followers_count', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(ok({ followers_count: 88 }));
    expect(await fetchFacebookFollowers(account({ platform: 'facebook' }))).toEqual({ state: 'measured', followers: 88 });
    expect(String(fetchMock.mock.calls[0][0])).toContain('graph.facebook.com/v21.0/123?fields=followers_count');
  });

  it('Threads reads the total_value of followers_count', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({ data: [{ name: 'followers_count', period: 'day', total_value: { value: 412 } }] }),
    );
    expect(await fetchThreadsFollowers(account({ platform: 'threads' }))).toEqual({ state: 'measured', followers: 412 });
    expect(String(fetchMock.mock.calls[0][0])).toContain('/me/threads_insights?metric=followers_count');
  });

  it.each([
    [400, 'platform_error'],
    [403, 'forbidden'],
  ])('Threads %i is an unreadable read when the permission is held', async (code, reason) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(status(code));
    expect(await fetchThreadsFollowers(account({ platform: 'threads' }))).toEqual({ state: 'unreadable', reason });
  });

  it('X reads public_metrics.followers_count from /2/users/me', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({ data: { id: '9', public_metrics: { followers_count: 301, following_count: 5 } } }),
    );
    expect(await fetchXFollowers(account({ platform: 'x' }))).toEqual({ state: 'measured', followers: 301 });
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.x.com/2/users/me?user.fields=public_metrics,subscription_type');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('X stores the account\'s subscription from the same read, only when it changed (#2948)', async () => {
    const update = jest.fn(async () => undefined);
    const doc = jest.fn(() => ({ update }));
    (jest.requireMock('@/lib/firebase-admin').getAdminDb as jest.Mock).mockReturnValue({ collection: () => ({ doc }) });
    jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({ data: { id: '9', public_metrics: { followers_count: 301 }, subscription_type: 'Premium' } }),
    );
    const x = account({ platform: 'x' });
    expect(await fetchXFollowers(x)).toEqual({ state: 'measured', followers: 301 });
    expect(doc).toHaveBeenCalledWith(x.id);
    expect(update).toHaveBeenCalledWith({ xSubscriptionType: 'Premium' });

    update.mockClear();
    jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({ data: { id: '9', public_metrics: { followers_count: 301 }, subscription_type: 'Premium' } }),
    );
    await fetchXFollowers({ ...x, xSubscriptionType: 'Premium' });
    expect(update).not.toHaveBeenCalled();
  });

  it('X refreshes once on a 401 and retries with the new token', async () => {
    refreshX.mockResolvedValue('fresh');
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(status(401))
      .mockResolvedValueOnce(ok({ data: { public_metrics: { followers_count: 7 } } }));
    const out = await fetchXFollowers(account({ platform: 'x', refreshToken: 'r' }));
    expect(out).toEqual({ state: 'measured', followers: 7 });
    expect((fetchMock.mock.calls[1][1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer fresh' });
  });

  it('X with a dead token reports token_expired, never a 0', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(status(401));
    expect(await fetchXFollowers(account({ platform: 'x' }))).toEqual({ state: 'unreadable', reason: 'token_expired' });
  });

  it('YouTube reads subscriberCount (a string) as approximate, by channel id', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({ items: [{ statistics: { subscriberCount: '12300', hiddenSubscriberCount: false } }] }),
    );
    const out = await fetchYouTubeFollowers(account({ platform: 'youtube', accountId: 'UCabc' }));
    expect(out).toEqual({ state: 'measured', followers: 12300, approximate: true });
    expect(String(fetchMock.mock.calls[0][0])).toContain('channels?part=statistics&id=UCabc');
  });

  it('YouTube with a hidden count is unsupported, hidden_by_owner', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(ok({ items: [{ statistics: { hiddenSubscriberCount: true } }] }));
    expect(await fetchYouTubeFollowers(account({ platform: 'youtube' }))).toEqual({
      state: 'unsupported',
      reason: 'hidden_by_owner',
    });
  });

  it('Pinterest reads follower_count from /v5/user_account', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(ok({ username: 'acme', follower_count: 64 }));
    expect(await fetchPinterestFollowers(account({ platform: 'pinterest' }))).toEqual({ state: 'measured', followers: 64 });
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.pinterest.com/v5/user_account');
  });

  it('LinkedIn pages read firstDegreeSize from networkSizes', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(ok({ firstDegreeSize: 219145 }));
    const out = await fetchLinkedInOrgFollowers(account({ platform: 'linkedin', accountType: 'organization' }));
    expect(out).toEqual({ state: 'measured', followers: 219145 });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://api.linkedin.com/rest/networkSizes/urn%3Ali%3Aorganization%3A123?edgeType=COMPANY_FOLLOWED_BY_MEMBER',
    );
  });

  it.each([
    [404, 'not_found'],
    [429, 'rate_limited'],
    [500, 'platform_error'],
  ])('a %i is unreadable (%s)', async (code, reason) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(status(code));
    expect(await fetchFacebookFollowers(account({ platform: 'facebook' }))).toEqual({ state: 'unreadable', reason });
  });

  it('a body without the field is unreadable, not 0', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(ok({ id: '123' }));
    expect(await fetchInstagramFollowers(account())).toEqual({ state: 'unreadable', reason: 'platform_error' });
  });
});

describe('registry', () => {
  it('does not ask LinkedIn profiles: scope we do not request', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    expect(staticFollowerReading({ platform: 'tiktok' })).toBeNull();
    expect(await readFollowers(account({ platform: 'linkedin', accountType: 'personal' }))).toEqual({
      state: 'unsupported',
      reason: 'requires_scope',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(staticFollowerReading({ platform: 'linkedin', accountType: 'organization' })).toBeNull();
  });

  it('turns a network error into unreadable instead of throwing', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNRESET'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await readFollowers(account())).toEqual({ state: 'unreadable', reason: 'platform_error' });
  });

  it('asCount accepts numeric strings and refuses junk', () => {
    expect(asCount('12300')).toBe(12300);
    expect(asCount(5)).toBe(5);
    expect(asCount(undefined)).toBeNull();
    expect(asCount('')).toBeNull();
    expect(asCount(-1)).toBeNull();
  });
});

describe('daily snapshot', () => {
  const day = '2026-10-20';

  it('reads each active, healthy account once per day', () => {
    const accounts = [
      account({ id: 'fresh' }),
      account({ id: 'done' }),
      account({ id: 'dead', tokenHealthStatus: 'needs_reconnection' }),
      account({ id: 'off', isActive: false }),
    ];
    const { due, skipped } = accountsDueForSnapshot(accounts, new Set([followerSnapshotId('done', day)]), day);
    expect(due.map((a) => a.id)).toEqual(['fresh']);
    expect(skipped).toEqual({ already_taken: 1, token_dead: 1, inactive: 1 });
  });

  it('reads an X account once a week, on its own weekday', () => {
    // X bills $0.010 per user read: daily was $0.30 per X account per month (2026-11-05).
    const x = account({ id: 'x-account-1', platform: 'x' });
    const week = ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'];
    const dueOn = week.filter((d) => accountsDueForSnapshot([x], new Set(), d).due.length === 1);
    expect(dueOn).toHaveLength(1);
    expect(new Date(`${dueOn[0]}T00:00:00Z`).getUTCDay()).toBe(xFollowerWeekday('x-account-1'));
    const other = week.find((d) => d !== dueOn[0])!;
    expect(accountsDueForSnapshot([x], new Set(), other).skipped).toEqual({ x_weekly: 1 });
  });

  it('other platforms are still read every day', () => {
    const li = account({ id: 'li', platform: 'linkedin' });
    for (const d of ['2026-10-19', '2026-10-20', '2026-10-21']) {
      expect(accountsDueForSnapshot([li], new Set(), d).due).toHaveLength(1);
    }
  });

  it('a snapshot from yesterday does not count for today', () => {
    const { due } = accountsDueForSnapshot([account({ id: 'a' })], new Set([followerSnapshotId('a', '2026-10-19')]), day);
    expect(due).toHaveLength(1);
  });

  it('stores a refusal as null followers with its state and reason', () => {
    const at = new Date('2026-10-20T00:31:00Z');
    const doc = snapshotDoc(account({ platform: 'threads' }), day, { state: 'awaiting_permission', reason: 'awaiting_review' }, at);
    expect(doc).toMatchObject({
      workspaceId: 'w1',
      accountId: 'a1',
      platform: 'threads',
      date: day,
      followers: null,
      state: 'awaiting_permission',
      reason: 'awaiting_review',
    });
    const measured = snapshotDoc(account(), day, { state: 'measured', followers: 10, approximate: true }, at);
    expect(measured).toMatchObject({ followers: 10, state: 'measured', reason: null, approximate: true });
  });
});

describe('summariseFollowers', () => {
  const acct = { id: 'a1', platform: 'instagram' as const, accountName: 'Acme', accountHandle: '@acme', accountType: undefined };
  const row = (date: string, followers: number | null, extra: Partial<FollowerSnapshotRow> = {}): FollowerSnapshotRow => ({
    accountId: 'a1',
    date,
    followers,
    state: followers === null ? 'unreadable' : 'measured',
    ...extra,
  });
  const window = { fromKey: '2026-10-01', toKey: '2026-10-31' };

  it('net growth is the last count minus the first in the window', () => {
    const out = summariseFollowers(
      acct,
      [row('2026-10-10', 120), row('2026-10-01', 100), row('2026-10-05', null), row('2026-10-20', 95)],
      window,
    );
    expect(out).toMatchObject({
      state: 'measured',
      current: 95,
      currentDate: '2026-10-20',
      start: 100,
      startDate: '2026-10-01',
      change: -5,
      collectingSince: null,
    });
    expect(out.points.map((p) => p.date)).toEqual(['2026-10-01', '2026-10-10', '2026-10-20']);
  });

  it('says when history is shorter than the window', () => {
    const out = summariseFollowers(acct, [row('2026-10-18', 10), row('2026-10-19', 12)], window);
    expect(out.collectingSince).toBe('2026-10-18');
    expect(out.change).toBe(2);
  });

  it('one count has no change, not a 0', () => {
    const out = summariseFollowers(acct, [row('2026-10-19', 12)], window);
    expect(out.change).toBeNull();
    expect(out.current).toBe(12);
  });

  it('ignores snapshots outside the window', () => {
    const out = summariseFollowers(acct, [row('2026-09-30', 1), row('2026-10-02', 5), row('2026-11-01', 9)], window);
    expect(out.points).toEqual([{ date: '2026-10-02', followers: 5 }]);
  });

  it('with no counts, carries the latest refusal', () => {
    const out = summariseFollowers(
      { ...acct, platform: 'threads' },
      [row('2026-10-19', null, { state: 'awaiting_permission', reason: 'awaiting_review' })],
      window,
    );
    expect(out).toMatchObject({ state: 'awaiting_permission', reason: 'awaiting_review', current: null, change: null });
  });

  it('with no snapshots at all, falls back to the static reason or not_collected', () => {
    expect(summariseFollowers({ ...acct, platform: 'linkedin', accountType: 'personal' }, [], window)).toMatchObject({
      state: 'unsupported',
      reason: 'requires_scope',
    });
    expect(summariseFollowers({ ...acct, platform: 'tiktok' }, [], window).state).toBe('not_collected');
    expect(summariseFollowers(acct, [], window).state).toBe('not_collected');
  });

  it('flags a rounded platform count', () => {
    const out = summariseFollowers({ ...acct, platform: 'youtube' }, [row('2026-10-02', 12300, { approximate: true })], window);
    expect(out.approximate).toBe(true);
  });
});
