import { buildInstagramUserTags, normalizeInstagramUsername } from '@/lib/platforms/instagram/user-tags';
import type { UserTag } from '@/types/database';

const tag = (over: Partial<UserTag>): UserTag => ({ username: 'ana', platform: 'instagram', type: 'photo_tag', ...over });

describe('Instagram people tags', () => {
  it('normalizes usernames and refuses impossible ones', () => {
    expect(normalizeInstagramUsername(' @Ana.Smith_1 ')).toBe('ana.smith_1');
    expect(normalizeInstagramUsername('ana smith')).toBeNull();
    expect(normalizeInstagramUsername('x'.repeat(31))).toBeNull();
  });

  it('puts positions on photos (centre when missing)', () => {
    expect(buildInstagramUserTags([tag({ x: 0.2, y: 0.9 }), tag({ username: 'bo' })], 'image')).toEqual([
      { username: 'ana', x: 0.2, y: 0.9 },
      { username: 'bo', x: 0.5, y: 0.5 },
    ]);
  });

  it('sends names only on a reel, optional positions on a story', () => {
    expect(buildInstagramUserTags([tag({ x: 0.2, y: 0.9 })], 'reel')).toEqual([{ username: 'ana' }]);
    expect(buildInstagramUserTags([tag({ x: 0.2, y: 0.9 }), tag({ username: 'bo' })], 'story')).toEqual([
      { username: 'ana', x: 0.2, y: 0.9 },
      { username: 'bo' },
    ]);
  });

  it('keeps each carousel photo to its own tags; untargeted tags go on the first', () => {
    const tags = [tag({}), tag({ username: 'bo', mediaIndex: 2, x: 0.1, y: 0.1 })];
    expect(buildInstagramUserTags(tags, 'image', 0)).toEqual([{ username: 'ana', x: 0.5, y: 0.5 }]);
    expect(buildInstagramUserTags(tags, 'image', 1)).toBeNull();
    expect(buildInstagramUserTags(tags, 'image', 2)).toEqual([{ username: 'bo', x: 0.1, y: 0.1 }]);
  });

  it('ignores caption mentions, other platforms and duplicates', () => {
    const tags: UserTag[] = [
      tag({}),
      tag({ username: 'ANA' }),
      { username: 'acme', platform: 'linkedin', type: 'mention', platformId: 'urn:li:organization:1' },
      { username: 'carl', platform: 'instagram', type: 'mention' },
    ];
    expect(buildInstagramUserTags(tags, 'reel')).toEqual([{ username: 'ana' }]);
  });

  it('publishes a stored tag that has a username and no type (image, reel, story)', () => {
    const untyped: UserTag[] = [
      { username: 'ana', platform: 'instagram' },
      { username: 'bo' },
      { username: 'urn', platformId: 'urn:li:person:1' },
      { username: 'acme', company: 'acme' } as UserTag,
      { username: 'dan', platform: 'linkedin' },
    ];
    expect(buildInstagramUserTags(untyped, 'image')).toEqual([
      { username: 'ana', x: 0.5, y: 0.5 },
      { username: 'bo', x: 0.5, y: 0.5 },
    ]);
    expect(buildInstagramUserTags(untyped, 'reel')).toEqual([{ username: 'ana' }, { username: 'bo' }]);
    expect(buildInstagramUserTags(untyped, 'story')).toEqual([{ username: 'ana' }, { username: 'bo' }]);
  });
});
