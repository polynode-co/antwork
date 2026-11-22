/**
 * Facebook Reels through Meta's Reels Publishing API (#3217).
 *
 * People's AIs asked to publish or schedule a Facebook Reel and found no
 * way to. Pinned here: `publishType: 'reel'` is read as a reel for the bound
 * account; a reel runs start → rupload → finish(PUBLISHED, description) on
 * `/{page}/video_reels`; a cover is set on the video before the finish and a
 * refused cover does not stop the reel; a video outside 3-90 seconds is
 * refused before any upload; and readiness refuses a reel without exactly one
 * video at draft and at schedule time, as the publisher would.
 */

import { Readable } from 'node:stream';
import { facebookPublishType, isFacebookStoryPost } from '@/lib/platforms/facebook/story';
import { publishFacebookReel, setFacebookReelCover } from '@/lib/platforms/facebook/reel';
import { reelDurationProblem, reelMediaProblem } from '@/lib/platforms/facebook/reel-rules';
import { facebookReelProblem } from '@/lib/posts/post-readiness';
import { isPreflightRejection } from '@/lib/platforms/common/error-parser';
import { platformSettingFields } from '@/lib/posts/draft-input';
import type { SocialAccount } from '@/types/database';
import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';

jest.mock('@/lib/ssrf-safe-fetch', () => ({ ssrfSafeFetch: jest.fn() }));

afterEach(() => {
  jest.restoreAllMocks();
});

function stored(buffer: Buffer) {
  const slice = (o?: { start?: number; end?: number }) => buffer.subarray(o?.start ?? 0, (o?.end ?? buffer.length - 1) + 1);
  return {
    createReadStream: (o?: { start?: number; end?: number }) => Readable.from([slice(o)]),
    download: async (o?: { start?: number; end?: number }) => [slice(o)] as [Buffer],
  };
}

/** Minimal MP4: ftyp + moov/mvhd declaring `seconds` at timescale 1000. */
function mp4OfSeconds(seconds: number): Buffer {
  const box = (type: string, payload: Buffer) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(8 + payload.length, 0);
    header.write(type, 4, 'ascii');
    return Buffer.concat([header, payload]);
  };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(seconds * 1000, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom\0\0\0\0isom', 'ascii')), box('moov', box('mvhd', mvhd))]);
}

type Call = { url: string; init?: RequestInit };

function fakeFetch(answers: Array<{ ok: boolean; status?: number; body: unknown }>) {
  const calls: Call[] = [];
  let i = 0;
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const a = answers[Math.min(i++, answers.length - 1)];
    return {
      ok: a.ok,
      status: a.status ?? (a.ok ? 200 : 400),
      json: async () => a.body,
      text: async () => (typeof a.body === 'string' ? a.body : JSON.stringify(a.body)),
    } as Response;
  }) as unknown as typeof fetch;
  return { calls, impl };
}

const account = {
  id: 'acc-fb',
  accountId: 'PAGE1',
  accountName: 'Bakery',
  accessToken: 'page-token',
  platform: 'facebook',
} as unknown as SocialAccount;

function video(seconds: number) {
  const buffer = mp4OfSeconds(seconds);
  return { buffer, media: { file: stored(buffer), size: buffer.length, contentType: 'video/mp4', fileName: 'v.mp4' } };
}

describe('which posts are reels', () => {
  it('reads publishType reel for the bound account, and a reel is not a story', () => {
    const platformMetadata = { 'acc-fb': { publishType: 'reel' } };
    expect(facebookPublishType(platformMetadata, 'acc-fb')).toBe('reel');
    expect(facebookPublishType(platformMetadata, 'other')).toBe('timeline');
    expect(isFacebookStoryPost({ platform: 'facebook', accountId: 'acc-fb', platformMetadata })).toBe(false);
  });

  it('offers Reel and a cover on Facebook, for MCP, the API and the composer', () => {
    const fields = platformSettingFields('facebook');
    expect(fields.find((f) => f.key === 'publishType')?.options?.map((o) => o.value)).toEqual(['timeline', 'story', 'reel']);
    expect(fields.find((f) => f.key === 'coverUrl')).toMatchObject({ type: 'url' });
    // Instagram's reel stays a feed post with a video.
    expect(platformSettingFields('instagram').find((f) => f.key === 'publishType')?.options?.map((o) => o.value)).toEqual(['timeline', 'story']);
  });
});

describe('reel rules', () => {
  it('one video, nothing else', () => {
    expect(reelMediaProblem([])).toMatch(/needs one vertical video/);
    expect(reelMediaProblem(['video', 'video'])).toMatch(/this post has 2 files/);
    expect(reelMediaProblem(['image'])).toMatch(/has a photo/);
    expect(reelMediaProblem(['video'])).toBeNull();
    expect(reelMediaProblem([null])).toBeNull();
  });

  it('3 to 90 seconds; an unknown length passes', () => {
    expect(reelDurationProblem(120)).toMatch(/at most 90/);
    expect(reelDurationProblem(2)).toMatch(/at least 3/);
    expect(reelDurationProblem(45)).toBeNull();
    expect(reelDurationProblem(90.5)).toBeNull();
    expect(reelDurationProblem(null)).toBeNull();
  });
});

describe('publishFacebookReel', () => {
  it('start, upload the bytes to rupload, finish as PUBLISHED with the caption', async () => {
    const { calls, impl } = fakeFetch([
      { ok: true, body: { video_id: 'VID7', upload_url: 'https://rupload.facebook.com/video-upload/v21.0/VID7' } },
      { ok: true, body: { success: true } },
      { ok: true, body: { success: true } },
    ]);
    const { buffer, media } = video(20);

    const result = await publishFacebookReel(account, media, { description: 'New bread ', fetchImpl: impl });

    expect(calls.map((c) => c.url)).toEqual([
      'https://graph.facebook.com/v21.0/PAGE1/video_reels',
      'https://rupload.facebook.com/video-upload/v21.0/VID7',
      'https://graph.facebook.com/v21.0/PAGE1/video_reels',
    ]);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ upload_phase: 'start', access_token: 'page-token' });
    const headers = calls[1].init?.headers as Record<string, string>;
    expect(headers).toMatchObject({ Authorization: 'OAuth page-token', offset: '0', file_size: String(buffer.length) });
    expect(Buffer.from(await new Response(calls[1].init?.body as ReadableStream).arrayBuffer()).equals(buffer)).toBe(true);
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({
      video_id: 'VID7',
      upload_phase: 'finish',
      video_state: 'PUBLISHED',
      description: 'New bread',
      access_token: 'page-token',
    });
    expect(result).toEqual({ postId: 'VID7', publishedUrl: 'https://www.facebook.com/reel/VID7' });
  });

  it('sets the cover before the finish, and a refused cover does not stop the reel', async () => {
    const { calls, impl } = fakeFetch([
      { ok: true, body: { video_id: 'VID8', upload_url: 'https://rupload.facebook.com/video-upload/v21.0/VID8' } },
      { ok: true, body: { success: true } },
      { ok: false, status: 403, body: { error: { message: '(#200) Permissions error' } } },
      { ok: true, body: { success: true } },
    ]);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { media } = video(20);
    // The cover image itself comes through ssrfSafeFetch, mocked above.
    (ssrfSafeFetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'image/jpeg' }),
      body: Buffer.from([0xff, 0xd8, 0xff]),
    });

    const result = await publishFacebookReel(account, media, {
      description: '',
      coverUrl: 'https://example.com/cover.jpg',
      fetchImpl: impl,
    });

    expect(calls[2].url).toBe('https://graph.facebook.com/v21.0/VID8/thumbnails');
    expect((calls[2].init?.body as FormData).get('is_preferred')).toBe('true');
    expect(calls[3].url).toBe('https://graph.facebook.com/v21.0/PAGE1/video_reels');
    // No caption: no description key.
    expect(JSON.parse(String(calls[3].init?.body))).not.toHaveProperty('description');
    expect(result.postId).toBe('VID8');
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('reel cover not set'), expect.anything());
  });

  it('refuses a video over 90 seconds before uploading anything', async () => {
    const { calls, impl } = fakeFetch([{ ok: true, body: {} }]);
    const { media } = video(120);

    const error = await publishFacebookReel(account, media, { description: 'x', fetchImpl: impl }).catch((e) => e);

    expect(isPreflightRejection(error)).toBe(true);
    expect(String(error.message)).toMatch(/at most 90/);
    expect(calls).toHaveLength(0);
  });

  it('a failed finish is an error, not a published post', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { impl } = fakeFetch([
      { ok: true, body: { video_id: 'VID9', upload_url: 'https://rupload.facebook.com/video-upload/v21.0/VID9' } },
      { ok: true, body: { success: true } },
      { ok: false, status: 400, body: { error: { code: 1363040, message: 'aspect ratio' } } },
    ]);
    await expect(publishFacebookReel(account, video(20).media, { description: 'x', fetchImpl: impl })).rejects.toThrow(
      /Facebook reel publish failed \(400\)/
    );
  });
});

describe('setFacebookReelCover', () => {
  it('refuses a cover that is not JPEG or PNG without calling Facebook', async () => {
    const { calls, impl } = fakeFetch([{ ok: true, body: {} }]);
    const outcome = await setFacebookReelCover({
      videoId: 'V',
      accessToken: 't',
      imageUrl: 'https://example.com/c.webp',
      fetchImpl: impl,
      fetchImage: (async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'image/webp' }), body: Buffer.from('x') })) as never,
    });
    expect(outcome).toEqual({ ok: false, reason: 'the cover must be a JPEG or PNG image' });
    expect(calls).toHaveLength(0);
  });
});

describe('facebookReelProblem (draft, attach and schedule time)', () => {
  const reel = { platform: 'facebook', accountId: 'acc-fb', platformMetadata: { 'acc-fb': { publishType: 'reel' } } };

  it('a reel with no media, a photo or two videos is refused', () => {
    expect(facebookReelProblem(reel, [])).toMatchObject({ error: 'media_required', requiredMedia: 'video' });
    expect(facebookReelProblem(reel, ['https://x/a.jpg'])).toMatchObject({ error: 'unsupported_media' });
    expect(facebookReelProblem(reel, ['https://x/a.mp4', 'https://x/b.mp4'])).toMatchObject({ error: 'unsupported_media' });
  });

  it('a recorded length outside 3-90 seconds is refused', () => {
    const urls = ['https://x/a.mp4'];
    expect(facebookReelProblem(reel, urls, null, new Map([[urls[0], 200]]))).toMatchObject({
      error: 'video_too_long',
      maxDurationSeconds: 90,
    });
    expect(facebookReelProblem(reel, urls, null, new Map([[urls[0], 1]]))).toMatchObject({ error: 'video_too_short' });
    expect(facebookReelProblem(reel, urls, null, new Map([[urls[0], 30]]))).toBeNull();
  });

  it('says nothing about a feed post or another platform', () => {
    expect(facebookReelProblem({ ...reel, platformMetadata: {} }, [])).toBeNull();
    expect(facebookReelProblem({ ...reel, platform: 'instagram' }, [])).toBeNull();
  });
});
