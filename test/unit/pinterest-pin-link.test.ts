/**
 * A pin's destination link (`platformMetadata[accountId].pinLink`).
 *
 * The publisher created every pin with no `link`, so a pin led nowhere. Pinned
 * here: a set link reaches `POST /v5/pins`, an invalid one is a pre-flight
 * refusal (not silently dropped), and UTM tagging follows the same own-domain
 * rule as post text.
 */

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn() }) }) }),
  getAdminStorage: () => ({
    bucket: () => ({
      name: 'bucket',
      file: () => ({
        exists: async () => [true],
        getMetadata: async () => [{ contentType: 'image/jpeg' }],
        download: async () => [Buffer.from('img')],
      }),
    }),
  }),
}));

jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptAndUploadForPlatform: async () => ({ wasProcessed: true, url: 'https://cdn.example.com/pin.jpg' }),
}));

import { publishToPinterest } from '@/lib/platforms/pinterest/publisher';
import { pinLinkFor, pinLinkProblem, tagPinLink, PIN_LINK_MAX } from '@/lib/platforms/pinterest/pin-link';
import { isPreflightRejection } from '@/lib/platforms/common/error-parser';
import type { ScheduledPost, SocialAccount } from '@/types/database';

const MEDIA =
  'https://firebasestorage.googleapis.com/v0/b/bucket/o/media%2Fpin.jpg?alt=media&token=t';

const account = {
  id: 'acc1',
  accountName: 'Pins',
  accountId: 'pin-user',
  accessToken: 'tok',
  platform: 'pinterest',
} as unknown as SocialAccount;

function post(meta: Record<string, unknown>): ScheduledPost {
  return {
    id: 'p1',
    workspaceId: 'ws1',
    content: { text: 'A loaf of bread.', mediaUrls: [MEDIA] },
    platformMetadata: { acc1: { boardId: 'b1', ...meta } },
  } as unknown as ScheduledPost;
}

function mockFetch() {
  const bodies: Record<string, unknown>[] = [];
  global.fetch = jest.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    if (init?.body) bodies.push(JSON.parse(String(init.body)));
    return { ok: true, status: 201, json: async () => ({ id: 'pin-1' }), text: async () => '' } as Response;
  }) as unknown as typeof fetch;
  return bodies;
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('publishToPinterest — destination link', () => {
  it('sends the link when one is set', async () => {
    const bodies = mockFetch();
    await publishToPinterest(account, post({ pinLink: ' https://antwork.io/bread ' }));
    expect(bodies[0]).toMatchObject({ board_id: 'b1', link: 'https://antwork.io/bread' });
  });

  it('sends no link when none is set', async () => {
    const bodies = mockFetch();
    await publishToPinterest(account, post({}));
    expect(bodies[0]).not.toHaveProperty('link');
  });

  it.each(['antwork.io/bread', 'javascript:alert(1)', 'ftp://example.com/x'])(
    'refuses %s before calling Pinterest',
    async (pinLink) => {
      const bodies = mockFetch();
      const error = await publishToPinterest(account, post({ pinLink })).catch(e => e);
      expect(isPreflightRejection(error)).toBe(true);
      expect(error.message).toContain('destination link');
      expect(bodies).toHaveLength(0);
    }
  );
});

describe('pinLinkProblem', () => {
  it('accepts http and https links', () => {
    expect(pinLinkProblem('https://example.com/a?b=c')).toBeNull();
    expect(pinLinkProblem('http://shop.example.co.uk')).toBeNull();
  });

  it('refuses bare domains, other schemes and hosts without a dot', () => {
    expect(pinLinkProblem('example.com')).toBe('invalid');
    expect(pinLinkProblem('mailto:hi@example.com')).toBe('invalid');
    expect(pinLinkProblem('https://localhost')).toBe('invalid');
  });

  it('refuses links over Pinterest’s 2048 characters', () => {
    expect(pinLinkProblem(`https://example.com/${'a'.repeat(PIN_LINK_MAX)}`)).toBe('too_long');
  });
});

describe('pinLinkFor', () => {
  it('reads this account’s trimmed link only', () => {
    expect(pinLinkFor({ acc1: { pinLink: ' https://a.io ' } }, 'acc1')).toBe('https://a.io');
    expect(pinLinkFor({ other: { pinLink: 'https://a.io' } }, 'acc1')).toBeUndefined();
    expect(pinLinkFor({ acc1: { pinLink: '   ' } }, 'acc1')).toBeUndefined();
    expect(pinLinkFor(undefined, 'acc1')).toBeUndefined();
  });
});

describe('tagPinLink', () => {
  const site = { website: 'https://antwork.io' };

  it('tags an own-domain link with pinterest as the source', () => {
    expect(tagPinLink('https://antwork.io/bread', { ...site, campaignId: 'c1' })).toBe(
      'https://antwork.io/bread?utm_source=pinterest&utm_medium=social&utm_campaign=c1'
    );
  });

  it('leaves somebody else’s domain alone', () => {
    expect(tagPinLink('https://example.com/bread', site)).toBe('https://example.com/bread');
  });

  it('ships the link as written when tagging would breach the limit', () => {
    const long = `https://antwork.io/${'a'.repeat(PIN_LINK_MAX - 25)}`;
    expect(tagPinLink(long, site)).toBe(long);
  });
});
