/**
 * Facebook Page Stories, through Meta's Page Stories API.
 *
 * Until this, a Facebook post marked "Story" was refused at publish time: the
 * old story branch posted to /feed, so the option was removed rather than left
 * lying. Pinned here: a photo story uploads unpublished and then calls
 * photo_stories; a video story runs start → rupload → finish; a story with no
 * media, or more than one, is a preflight refusal (no retry, no $exception);
 * an over-60s video is refused before any upload; and story posts are told
 * apart from feed posts by the same per-account `publishType` the composer
 * writes for Instagram.
 */

import {
  facebookPublishType,
  isFacebookStoryPost,
  publishFacebookStory,
  storyMediaCountError,
  type StoryMedia,
} from '@/lib/platforms/facebook/story';
import { isPreflightRejection } from '@/lib/platforms/common/error-parser';
import { Readable } from 'node:stream';

/** A stored file over `buffer`, read by range like Firebase Storage (inclusive end). */
function stored(buffer: Buffer) {
  const slice = (o?: { start?: number; end?: number }) => buffer.subarray(o?.start ?? 0, (o?.end ?? buffer.length - 1) + 1);
  return {
    createReadStream: (o?: { start?: number; end?: number }) => Readable.from([slice(o)]),
    download: async (o?: { start?: number; end?: number }) => [slice(o)] as [Buffer],
  };
}
import type { SocialAccount } from '@/types/database';

type FetchCall = { url: string; init?: RequestInit };

function mockFetch(pages: Array<{ ok: boolean; status?: number; body: unknown }>) {
  const calls: FetchCall[] = [];
  let i = 0;
  global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const page = pages[Math.min(i++, pages.length - 1)];
    return {
      ok: page.ok,
      status: page.status ?? (page.ok ? 200 : 500),
      json: async () => page.body,
      text: async () => (typeof page.body === 'string' ? page.body : JSON.stringify(page.body)),
    } as Response;
  }) as unknown as typeof fetch;
  return calls;
}

const account = {
  id: 'acc-fb',
  accountId: 'PAGE1',
  accountName: 'Bakery',
  accessToken: 'page-token',
  platform: 'facebook',
} as unknown as SocialAccount;

/** Minimal MP4: ftyp + moov/mvhd declaring `seconds` at timescale 1000. */
function mp4OfSeconds(seconds: number): Buffer {
  const box = (type: string, payload: Buffer) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(8 + payload.length, 0);
    header.write(type, 4, 'ascii');
    return Buffer.concat([header, payload]);
  };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt8(0, 0); // version 0
  mvhd.writeUInt32BE(1000, 12); // timescale
  mvhd.writeUInt32BE(seconds * 1000, 16); // duration
  return Buffer.concat([
    box('ftyp', Buffer.from('isom\0\0\0\0isom', 'ascii')),
    box('moov', box('mvhd', mvhd)),
  ]);
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('which posts are stories', () => {
  it('reads publishType for the bound account only', () => {
    const metadata = { 'acc-fb': { publishType: 'story' }, other: { publishType: 'timeline' } };
    expect(facebookPublishType(metadata, 'acc-fb')).toBe('story');
    expect(facebookPublishType(metadata, 'other')).toBe('timeline');
    expect(facebookPublishType(undefined, 'acc-fb')).toBe('timeline');
  });

  it('a story is a Facebook post marked story, nothing else', () => {
    const platformMetadata = { 'acc-fb': { publishType: 'story' } };
    expect(isFacebookStoryPost({ platform: 'facebook', accountId: 'acc-fb', platformMetadata })).toBe(true);
    expect(isFacebookStoryPost({ platform: 'instagram', accountId: 'acc-fb', platformMetadata })).toBe(false);
    expect(isFacebookStoryPost({ platform: 'facebook', accountId: 'acc-fb', platformMetadata: {} })).toBe(false);
  });
});

describe('storyMediaCountError', () => {
  it('needs exactly one photo or video', () => {
    expect(storyMediaCountError(0)).toMatch(/needs one photo or one video/);
    expect(storyMediaCountError(2)).toMatch(/this post has 2/);
    expect(storyMediaCountError(1)).toBeNull();
  });
});

describe('publishFacebookStory', () => {
  it('photo: uploads unpublished, then publishes the photo id as a story', async () => {
    const calls = mockFetch([
      { ok: true, body: { id: 'PHOTO9' } },
      { ok: true, body: { success: true, post_id: 'STORY1' } },
    ]);
    const media: StoryMedia = { kind: 'image', buffer: Buffer.from('jpg'), contentType: 'image/jpeg', fileName: 'a.jpg' };

    const result = await publishFacebookStory(account, media);

    expect(calls[0].url).toBe('https://graph.facebook.com/v21.0/PAGE1/photos');
    const form = calls[0].init?.body as FormData;
    expect(form.get('published')).toBe('false');
    expect(calls[1].url).toBe('https://graph.facebook.com/v21.0/PAGE1/photo_stories');
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ photo_id: 'PHOTO9', access_token: 'page-token' });
    expect(result).toEqual({ postId: 'STORY1', publishedUrl: 'https://www.facebook.com/PAGE1' });
  });

  it('video: start, upload the bytes to rupload, finish', async () => {
    const calls = mockFetch([
      { ok: true, body: { video_id: 'VID7', upload_url: 'https://rupload.facebook.com/video-upload/v21.0/VID7' } },
      { ok: true, body: { success: true } },
      { ok: true, body: { success: true, post_id: 'STORY2' } },
    ]);
    const buffer = mp4OfSeconds(15);
    const media: StoryMedia = { kind: 'video', file: stored(buffer), size: buffer.length, contentType: 'video/mp4', fileName: 'v.mp4' };

    const result = await publishFacebookStory(account, media);

    expect(calls[0].url).toBe('https://graph.facebook.com/v21.0/PAGE1/video_stories');
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ upload_phase: 'start' });
    expect(calls[1].url).toBe('https://rupload.facebook.com/video-upload/v21.0/VID7');
    const headers = calls[1].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('OAuth page-token');
    expect(headers.offset).toBe('0');
    expect(headers.file_size).toBe(String(buffer.byteLength));
    // Streamed from storage, never held whole (#2929).
    expect(calls[1].init?.body).toBeInstanceOf(ReadableStream);
    expect(Buffer.from(await new Response(calls[1].init?.body as ReadableStream).arrayBuffer()).equals(buffer)).toBe(true);
    expect(JSON.parse(String(calls[2].init?.body))).toMatchObject({ video_id: 'VID7', upload_phase: 'finish' });
    expect(result.postId).toBe('STORY2');
  });

  it('refuses a video over 60 seconds before uploading anything', async () => {
    const calls = mockFetch([{ ok: true, body: {} }]);
    const long = mp4OfSeconds(90);
    const media: StoryMedia = { kind: 'video', file: stored(long), size: long.length, contentType: 'video/mp4', fileName: 'v.mp4' };

    const error = await publishFacebookStory(account, media).catch(e => e);

    expect(isPreflightRejection(error)).toBe(true);
    expect(String(error.message)).toMatch(/Facebook Story accepts up to/);
    expect(calls).toHaveLength(0);
  });

  it('surfaces a Graph refusal with its status', async () => {
    mockFetch([
      { ok: true, body: { id: 'PHOTO9' } },
      { ok: false, status: 400, body: { error: { message: 'bad photo' } } },
    ]);
    const media: StoryMedia = { kind: 'image', buffer: Buffer.from('jpg'), contentType: 'image/jpeg', fileName: 'a.jpg' };

    await expect(publishFacebookStory(account, media)).rejects.toThrow(/Facebook story publish failed \(400\)/);
  });
});
