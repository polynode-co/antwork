/**
 * A TikTok Direct Post stores TikTok's `publish_id` (`v_pub_file~v2-1.…`),
 * which is not a video id: no URL can be built from it and the video query
 * returns nothing for it. prd 2026-10-19: a followers-only post published fine
 * and the app showed no link at all, and the toast's "View post" opened the
 * posts list. TikTok returns a video id only for public posts after moderation
 * (Get Post Status, `publicaly_available_post_id`), so the fallback is the
 * creator's profile.
 */
import {
  isLossyTikTokVideoId,
  isTikTokPublishId,
  parseTikTokPublishStatus,
  parseTikTokStatusJson,
  tiktokProfileUrl,
  tiktokVideoUrl,
} from '@/lib/platforms/tiktok/post-url';
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor';
import { getPublishedLink, getPublishedUrl } from '@/components/posts/shared/table-utils';
import { shouldResolveTikTokVideo, tiktokVideoIdNeedsResolving } from '@/lib/services/metrics-refresh-service';
import { fetchTikTokPublishStatus } from '@/lib/platforms/tiktok/publish-status';
import type { ScheduledPost, SocialAccount } from '@/types/database';

jest.mock('@/lib/platforms/tiktok/token', () => ({ refreshTikTokToken: jest.fn(async () => 'fresh-token') }));

const PUBLISH_ID = 'v_pub_file~v2-1.7644444444444444286';
const account = { id: 'acc', platform: 'tiktok', accountHandle: '@user1234567890123', accountName: 'Someone', accessToken: 'tok', refreshToken: 'r' } as unknown as SocialAccount;

const post = (entry: Record<string, unknown>, privacyLevel?: string): ScheduledPost =>
  ({
    id: 'p1',
    accountId: 'acc',
    platform: 'tiktok',
    status: 'published',
    platformStatus: { tiktok: entry },
    platformMetadata: privacyLevel ? { acc: { privacyLevel } } : undefined,
  }) as unknown as ScheduledPost;

describe('TikTok ids and URLs', () => {
  it('tells a publish id from a video id', () => {
    expect(isTikTokPublishId(PUBLISH_ID)).toBe(true);
    expect(isTikTokPublishId('v_pub_url~v2-1.123')).toBe(true);
    expect(isTikTokPublishId('7644444444444444286')).toBe(false);
    expect(isTikTokPublishId(undefined)).toBe(false);
  });

  it('builds the video URL from the video id alone', () => {
    expect(tiktokVideoUrl('7600000000000000001')).toBe('https://www.tiktok.com/@/video/7600000000000000001');
    expect(tiktokVideoUrl(PUBLISH_ID)).toBeNull();
    expect(tiktokVideoUrl(undefined)).toBeNull();
    expect(tiktokVideoUrl('')).toBeNull();
    expect(constructPlatformUrl('tiktok', PUBLISH_ID, account)).toBeUndefined();
    expect(constructPlatformUrl('tiktok', '76', account)).toBe('https://www.tiktok.com/@/video/76');
  });

  it('links a video whose account handle is a display name, not a username', () => {
    // The connect has only `user.info.basic`, so the handle is `display_name`:
    // "Example Hours" for the account whose username is `example.hours`.
    const displayNamed = { ...account, accountHandle: '@Example Hours' };
    expect(constructPlatformUrl('tiktok', '7633333333333333960', displayNamed)).toBe(
      'https://www.tiktok.com/@/video/7633333333333333960'
    );
    // The profile still needs the real username, so it stays unlinked.
    expect(tiktokProfileUrl('@Example Hours')).toBeNull();
    expect(tiktokProfileUrl('@Kênh Mẫu Thử')).toBeNull();
  });

  it('builds the profile URL from the handle', () => {
    expect(tiktokProfileUrl('@user1234567890123')).toBe('https://www.tiktok.com/@user1234567890123');
    expect(tiktokProfileUrl('plain')).toBe('https://www.tiktok.com/@plain');
    expect(tiktokProfileUrl('  ')).toBeNull();
  });
});

describe('parseTikTokPublishStatus', () => {
  it('reads the video id of a completed public post', () => {
    expect(
      parseTikTokPublishStatus({
        data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: ["7600000000000000001"] },
        error: { code: 'ok' },
      })
    ).toEqual({ status: 'PUBLISH_COMPLETE', videoId: '7600000000000000001', failReason: null });
  });

  it('has no video id for a completed non-public post', () => {
    expect(
      parseTikTokPublishStatus({ data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [] }, error: { code: 'ok' } })
        .videoId
    ).toBeNull();
  });

  it('ignores ids while still processing, and reports a failure reason', () => {
    expect(
      parseTikTokPublishStatus({ data: { status: 'PROCESSING_UPLOAD', publicaly_available_post_id: ['1'] } }).videoId
    ).toBeNull();
    expect(parseTikTokPublishStatus({ data: { status: 'FAILED', fail_reason: 'spam_risk' } })).toMatchObject({
      status: 'FAILED',
      failReason: 'spam_risk',
    });
  });

  it('throws on an API error inside a 200', () => {
    expect(() => parseTikTokPublishStatus({ error: { code: 'invalid_publish_id' } })).toThrow('invalid_publish_id');
  });
});

describe('fetchTikTokPublishStatus', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('posts the publish id and retries once with a refreshed token on 401', async () => {
    const calls: Array<{ auth: string; body: string }> = [];
    global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string>).Authorization;
      calls.push({ auth, body: String(init?.body) });
      if (calls.length === 1) return new Response('expired', { status: 401 });
      return new Response(
        JSON.stringify({ data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: ['42'] }, error: { code: 'ok' } }),
        { status: 200 }
      );
    }) as typeof fetch;

    const result = await fetchTikTokPublishStatus(account, PUBLISH_ID);
    expect(result.videoId).toBe('42');
    expect(calls.map((c) => c.auth)).toEqual(['Bearer tok', 'Bearer fresh-token']);
    expect(JSON.parse(calls[0].body)).toEqual({ publish_id: PUBLISH_ID });
  });

  it('keeps every digit of a 19-digit video id sent as a bare JSON number', async () => {
    // TikTok sends `list<int64>` as numbers. `response.json()` rounded
    // 7611111111111111xxx to 7611111111111111000 (prd, 2026-10-22).
    global.fetch = jest.fn(async () =>
      new Response(
        '{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7611111111111111123]},"error":{"code":"ok"}}',
        { status: 200 }
      )
    ) as typeof fetch;

    const result = await fetchTikTokPublishStatus(account, PUBLISH_ID);
    expect(result.videoId).toBe('7611111111111111123');
  });
});

describe('parseTikTokStatusJson', () => {
  it('quotes long integers wherever they sit, and leaves the rest of the body alone', () => {
    const body = parseTikTokStatusJson(
      '{"data":{"status":"PUBLISH_COMPLETE","uploaded_bytes":1048576,"publicaly_available_post_id":[ 7622222222222222123 , 7622222222222222999]},"error":{"code":"ok","message":""}}'
    ) as { data: { uploaded_bytes: number; publicaly_available_post_id: string[] } };
    expect(body.data.publicaly_available_post_id).toEqual(['7622222222222222123', '7622222222222222999'])
    expect(body.data.uploaded_bytes).toBe(1048576)
  });

  it('does not touch digits inside strings', () => {
    const body = parseTikTokStatusJson('{"data":{"fail_reason":"code 7622222222222222123"}}') as { data: { fail_reason: string } };
    expect(body.data.fail_reason).toBe('code 7622222222222222123')
  });
});

describe('isLossyTikTokVideoId', () => {
  it('flags the ids a double printed back, as stored on 2026-10-22', () => {
    expect(isLossyTikTokVideoId('7611111111111111000')).toBe(true)
    expect(isLossyTikTokVideoId('7622222222222222000')).toBe(true)
  });

  it('passes a real 19-digit id, a short id and a publish id', () => {
    expect(isLossyTikTokVideoId('7611111111111111123')).toBe(false)
    expect(isLossyTikTokVideoId('42')).toBe(false)
    expect(isLossyTikTokVideoId(PUBLISH_ID)).toBe(false)
  });
});

describe('display: getPublishedLink', () => {
  it('falls back to the profile while TikTok has only the publish id', () => {
    const p = post({ status: 'success', postId: PUBLISH_ID, publishId: PUBLISH_ID });
    expect(getPublishedUrl(p, 'tiktok', account)).toBeNull();
    expect(getPublishedLink(p, 'tiktok', account)).toEqual({
      url: 'https://www.tiktok.com/@user1234567890123',
      kind: 'profile',
    });
  });

  it('links the video once the id is resolved', () => {
    const p = post({ status: 'success', postId: '7600000000000000001', publishId: PUBLISH_ID });
    expect(getPublishedLink(p, 'tiktok', account)).toEqual({
      url: 'https://www.tiktok.com/@/video/7600000000000000001',
      kind: 'post',
    });
  });

  it('links nothing for a failed TikTok post or another platform without a URL', () => {
    expect(getPublishedLink(post({ status: 'failed', errorMessage: 'x' }), 'tiktok', account)).toBeNull();
    const li = { ...post({}), platform: 'linkedin', platformStatus: { linkedin: { status: 'success' } } } as unknown as ScheduledPost;
    expect(getPublishedLink(li, 'linkedin', null)).toBeNull();
  });
});

describe('metrics refresh: shouldResolveTikTokVideo', () => {
  it('asks TikTok for public posts and posts with unknown privacy', () => {
    expect(shouldResolveTikTokVideo(post({}, 'PUBLIC_TO_EVERYONE'))).toBe(true);
    expect(shouldResolveTikTokVideo(post({}))).toBe(true);
  });

  it('never asks for a non-public post, whose id TikTok never returns', () => {
    for (const level of ['FOLLOWER_OF_CREATOR', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY']) {
      expect(shouldResolveTikTokVideo(post({}, level))).toBe(false);
    }
  });
});

describe('metrics refresh: tiktokVideoIdNeedsResolving', () => {
  it('resolves a publish id, and a rounded id that still has its publish id', () => {
    expect(tiktokVideoIdNeedsResolving(PUBLISH_ID, {})).toBe(true)
    expect(tiktokVideoIdNeedsResolving('7611111111111111000', { publishId: PUBLISH_ID })).toBe(true)
  });

  it('leaves an exact id alone, and a rounded one it cannot ask about again', () => {
    expect(tiktokVideoIdNeedsResolving('7611111111111111123', { publishId: PUBLISH_ID })).toBe(false)
    expect(tiktokVideoIdNeedsResolving('7611111111111111000', { publishId: PUBLISH_ID, videoIdExact: true })).toBe(false)
    expect(tiktokVideoIdNeedsResolving('7611111111111111000', {})).toBe(false)
  });
});

describe('display: the stored permalink wins over a built URL', () => {
  const ig = { id: 'a', platform: 'instagram', accountHandle: '@example_hours' } as unknown as SocialAccount;
  const published = (status: Record<string, unknown>) =>
    ({ id: 'p', status: 'published', platform: 'instagram', accountId: 'a', scheduledFor: new Date(), platformStatus: { instagram: { status: 'success', ...status } } }) as unknown as ScheduledPost;

  it('links an Instagram post to the permalink Instagram returned, not its media id', () => {
    const p = published({ postId: '17900000000000046', publishedUrl: 'https://www.instagram.com/reel/DAbCdEf12gh/' });
    expect(getPublishedUrl(p, 'instagram', ig)).toBe('https://www.instagram.com/reel/DAbCdEf12gh/');
  });

  it('builds no Instagram link from a numeric media id', () => {
    expect(getPublishedUrl(published({ postId: '17900000000000046' }), 'instagram', ig)).toBeNull();
  });
});
