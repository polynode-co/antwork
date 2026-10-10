import { fetchLinkedInMemberDailyImpressions } from '@/lib/platforms/linkedin/member-daily';
import type { SocialAccount } from '@/types/database';

jest.mock('@/lib/platforms/linkedin/token', () => ({ refreshLinkedInToken: jest.fn() }));

const account = { id: 'a1', accessToken: 't', expiresAt: new Date(Date.now() + 864e5) } as unknown as SocialAccount;

describe('fetchLinkedInMemberDailyImpressions', () => {
  afterEach(() => jest.restoreAllMocks());

  it('asks for the me finder, daily, with an exclusive end the day after the window', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          elements: [
            { count: 556, dateRange: { start: { year: 2026, month: 10, day: 4 } } },
            { count: 0, dateRange: { start: { year: 2026, month: 10, day: 5 } } },
          ],
        }),
        { status: 200 }
      )
    );
    const out = await fetchLinkedInMemberDailyImpressions(account, { fromKey: '2026-10-04', toKey: '2026-10-31' });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('q=me&queryType=IMPRESSION&aggregation=DAILY');
    expect(url).toContain('dateRange=(start:(day:4,month:10,year:2026),end:(day:1,month:11,year:2026))');
    expect([...out.series]).toEqual([
      ['2026-10-04', 556],
      ['2026-10-05', 0],
    ]);
  });

  it('sums reactions, comments and reshares into engagement', async () => {
    const counts: Record<string, number> = { IMPRESSION: 556, REACTION: 3, COMMENT: 1, RESHARE: 0 };
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const type = /queryType=(\w+)/.exec(String(input))![1];
      return new Response(
        JSON.stringify({ elements: [{ count: counts[type], dateRange: { start: { year: 2026, month: 10, day: 4 } } }] }),
        { status: 200 }
      );
    });
    const out = await fetchLinkedInMemberDailyImpressions(account, { fromKey: '2026-10-04', toKey: '2026-10-04' });
    expect(out.series.get('2026-10-04')).toBe(556);
    expect(out.engagement?.get('2026-10-04')).toBe(4);
  });

  it('keeps impressions when an engagement series is refused, and leaves engagement out', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(global, 'fetch').mockImplementation(async (input) =>
      String(input).includes('queryType=COMMENT')
        ? new Response('{}', { status: 403 })
        : new Response(
            JSON.stringify({ elements: [{ count: 5, dateRange: { start: { year: 2026, month: 10, day: 4 } } }] }),
            { status: 200 }
          )
    );
    const out = await fetchLinkedInMemberDailyImpressions(account, { fromKey: '2026-10-04', toKey: '2026-10-04' });
    expect(out.series.get('2026-10-04')).toBe(5);
    expect(out.engagement).toBeUndefined();
  });

  it('throws on a refused read so the caller falls back to the estimate', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(global, 'fetch').mockImplementation(async () => new Response('{}', { status: 403 }));
    await expect(
      fetchLinkedInMemberDailyImpressions(account, { fromKey: '2026-10-04', toKey: '2026-10-05' })
    ).rejects.toThrow('403');
  });
});
