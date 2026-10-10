/**
 * Each platform's own daily account figure, as the "Impressions by day" chart
 * reads it. Request shapes and limits were checked against prd on 2026-10-10.
 */
import { fetchFacebookPageDailyViews } from '@/lib/platforms/facebook/daily';
import { fetchInstagramDailyReach } from '@/lib/platforms/instagram/daily';
import { fetchPinterestDailyImpressions } from '@/lib/platforms/pinterest/daily';
import { fetchLinkedInOrgDailyImpressions } from '@/lib/platforms/linkedin/member-daily';
import { dayChunks, metaDayKey, clampFrom } from '@/lib/platforms/common/daily';
import type { SocialAccount } from '@/types/database';

jest.mock('@/lib/platforms/linkedin/token', () => ({ refreshLinkedInToken: jest.fn() }));
jest.mock('@/lib/platforms/instagram/token', () => ({
  isInstagramTokenExpired: () => false,
  refreshInstagramToken: jest.fn(),
}));
jest.mock('@/lib/platforms/pinterest/token', () => ({
  getPinterestApiBaseUrl: () => 'https://api.pinterest.com',
  refreshPinterestToken: jest.fn(),
}));

const account = (over: Partial<SocialAccount> = {}) =>
  ({ id: 'a1', accountId: '123', accessToken: 't', expiresAt: new Date(Date.now() + 864e5), ...over }) as unknown as SocialAccount;

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

afterEach(() => jest.restoreAllMocks());

describe('Meta day keys', () => {
  it('books a value on the day that ENDS at its end_time', () => {
    expect(metaDayKey('2026-10-05T07:00:00+0000')).toBe('2026-10-04');
  });
});

describe('dayChunks', () => {
  it('splits a window into inclusive runs', () => {
    expect(dayChunks('2026-01-01', '2026-01-05', 2)).toEqual([
      ['2026-01-01', '2026-01-02'],
      ['2026-01-03', '2026-01-04'],
      ['2026-01-05', '2026-01-05'],
    ]);
  });
});

describe('clampFrom', () => {
  it('never reaches further back than the platform allows', () => {
    const today = new Date().toISOString().split('T')[0];
    expect(clampFrom('2000-01-01', 0)).toBe(today);
    expect(clampFrom(today, 90)).toBe(today);
  });
});

describe('fetchFacebookPageDailyViews', () => {
  it('reads page_media_view, padded for Pacific days, and keeps only the window', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({
        data: [
          {
            name: 'page_media_view',
            values: [
              { value: 9, end_time: '2026-10-04T07:00:00+0000' },
              { value: 3, end_time: '2026-10-05T07:00:00+0000' },
              { value: 5, end_time: '2026-10-06T07:00:00+0000' },
            ],
          },
        ],
      })
    );
    const out = await fetchFacebookPageDailyViews(account(), { fromKey: '2026-10-04', toKey: '2026-10-05' });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/123/insights?metric=page_media_view,page_post_engagements&period=day&since=2026-10-03&until=2026-10-07');
    expect([...out.series]).toEqual([
      ['2026-10-04', 3],
      ['2026-10-05', 5],
    ]);
  });

  it('chunks a window longer than Meta allows in one request', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async () => ok({ data: [] }));
    await fetchFacebookPageDailyViews(account(), { fromKey: '2026-01-01', toKey: '2026-06-30' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('daily engagement from the same reads', () => {
  it('Facebook: page_post_engagements, by Meta day', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async () =>
      ok({
        data: [
          { name: 'page_media_view', values: [{ value: 40, end_time: '2026-10-05T07:00:00+0000' }] },
          { name: 'page_post_engagements', values: [{ value: 6, end_time: '2026-10-05T07:00:00+0000' }] },
        ],
      })
    );
    const out = await fetchFacebookPageDailyViews(account(), { fromKey: '2026-10-04', toKey: '2026-10-04' });
    expect(out.series.get('2026-10-04')).toBe(40);
    expect(out.engagement?.get('2026-10-04')).toBe(6);
  });

  it('Pinterest: saves, and only saves', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async () =>
      ok({ all: { daily_metrics: [{ date: '2026-10-04', metrics: { IMPRESSION: 17, SAVE: 2, ENGAGEMENT: 30 } }] } })
    );
    const out = await fetchPinterestDailyImpressions(account(), { fromKey: '2000-01-01', toKey: '2099-01-01' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('metric_types=IMPRESSION,SAVE');
    expect(out.engagement?.get('2026-10-04')).toBe(2);
  });

  it('LinkedIn pages: likes + comments + shares, not LinkedIn’s engagement rate', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async () =>
      ok({
        elements: [
          {
            timeRange: { start: Date.parse('2026-10-04T00:00:00Z') },
            totalShareStatistics: { impressionCount: 31, likeCount: 4, commentCount: 1, shareCount: 2, clickCount: 9, engagement: 0.5 },
          },
        ],
      })
    );
    const out = await fetchLinkedInOrgDailyImpressions(account({ accountType: 'organization' } as Partial<SocialAccount>), {
      fromKey: '2026-10-04',
      toKey: '2026-10-04',
    });
    expect(out.engagement?.get('2026-10-04')).toBe(7);
  });
});

describe('fetchInstagramDailyReach', () => {
  it('reads daily reach from the Instagram host for business-login accounts', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({ data: [{ values: [{ value: 42, end_time: '2026-10-05T07:00:00+0000' }] }] })
    );
    const out = await fetchInstagramDailyReach(account({ loginType: 'instagram_business_login' } as Partial<SocialAccount>), {
      fromKey: '2026-10-04',
      toKey: '2026-10-04',
    });
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/graph\.instagram\.com\/v23\.0\/123\/insights\?metric=reach&period=day/);
    expect(out.series.get('2026-10-04')).toBe(42);
  });
});

describe('fetchPinterestDailyImpressions', () => {
  it('asks only for the last 90 days and reports where it started', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({ all: { daily_metrics: [{ date: '2026-10-04', data_status: 'READY', metrics: { IMPRESSION: 17 } }] } })
    );
    const out = await fetchPinterestDailyImpressions(account(), { fromKey: '2000-01-01', toKey: '2099-01-01' });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/v5/user_account/analytics?start_date=');
    expect(out.fromKey > '2000-01-01').toBe(true);
    expect(out.series.get('2026-10-04')).toBe(17);
  });
});

describe('fetchLinkedInOrgDailyImpressions', () => {
  it('reads page share statistics by DAY and keys them by UTC date', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      ok({
        elements: [
          { timeRange: { start: Date.parse('2026-10-04T00:00:00Z') }, totalShareStatistics: { impressionCount: 31 } },
        ],
      })
    );
    const out = await fetchLinkedInOrgDailyImpressions(account({ accountType: 'organization' } as Partial<SocialAccount>), {
      fromKey: '2026-10-04',
      toKey: '2026-10-04',
    });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('organizationalEntity=urn%3Ali%3Aorganization%3A123');
    expect(url).toContain('timeGranularityType:DAY');
    expect(out.series.get('2026-10-04')).toBe(31);
  });
});
