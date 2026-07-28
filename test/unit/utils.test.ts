import { canEditOrDeletePost, canDeletePost } from '@/lib/utils';

describe('canEditOrDeletePost', () => {
  it('returns false for a published post', () => {
    expect(canEditOrDeletePost({ status: 'published' })).toBe(false);
  });

  it('returns true for a failed post (so it can be fixed and retried)', () => {
    expect(canEditOrDeletePost({ status: 'failed' })).toBe(true);
  });

  it('returns true for draft and scheduled posts with no platform status', () => {
    expect(canEditOrDeletePost({ status: 'draft' })).toBe(true);
    expect(canEditOrDeletePost({ status: 'scheduled' })).toBe(true);
  });

  it('returns false for an unknown status', () => {
    expect(canEditOrDeletePost({ status: 'archived' })).toBe(false);
  });

  it('allows editing a scheduled post while no platform has published', () => {
    expect(
      canEditOrDeletePost({
        status: 'scheduled',
        platformStatus: { x: 'pending', linkedin: 'pending' },
      })
    ).toBe(true);
  });

  it('blocks editing once a platform reports success (string form)', () => {
    expect(
      canEditOrDeletePost({
        status: 'scheduled',
        platformStatus: { x: 'success' },
      })
    ).toBe(false);
  });

  it('blocks editing once a platform reports success (object form)', () => {
    expect(
      canEditOrDeletePost({
        status: 'draft',
        platformStatus: { x: { status: 'success' } },
      })
    ).toBe(false);
  });

  it('allows editing when platform status objects are not successful', () => {
    expect(
      canEditOrDeletePost({
        status: 'draft',
        platformStatus: { x: { status: 'failed' }, linkedin: 'pending' },
      })
    ).toBe(true);
  });
});

describe('canDeletePost', () => {
  it('always returns true regardless of status', () => {
    for (const status of ['published', 'failed', 'draft', 'scheduled', 'anything']) {
      expect(canDeletePost({ status })).toBe(true);
    }
  });
});
