/**
 * Which platform a post-details modal is about.
 *
 * Reported from production: the analytics Top posts table showed a row reading
 * a LinkedIn row, and clicking it opened an X post,
 * a View on X button.
 * Post `Ex4mplePostDocId0007` carries:
 *
 *   platform:        'x'                       <- bound account since the migration
 *   platformMetrics: { x: ..., linkedin: ... }  <- both, from the multi-platform era
 *   platformStatus:  { x: ... }                <- only X survived
 *
 * So the table is right to list a LinkedIn row, and the modal was wrong to
 * ignore which row was clicked. These pin the resolution rule rather than the
 * rendering.
 */

/** The rule the modal applies, extracted so it can be asserted directly. */
function resolve(
  post: { platform?: string; platformMetrics?: Record<string, { metrics: { impressions: number } }> },
  boundPlatform: string | undefined,
  platformOverride?: string
) {
  const platform = platformOverride || boundPlatform || post.platform || '';
  const isBoundPlatform = !platformOverride || platformOverride === (boundPlatform || post.platform);
  const metricsEntry = platformOverride
    ? post.platformMetrics?.[platformOverride]
    : (platform ? post.platformMetrics?.[platform] : undefined) ||
      Object.values(post.platformMetrics || {})[0];
  return { platform, isBoundPlatform, impressions: metricsEntry?.metrics.impressions ?? null };
}

const legacyPost = {
  platform: 'x',
  platformMetrics: {
    x: { metrics: { impressions: 37 } },
    linkedin: { metrics: { impressions: 987 } },
  },
};

describe('post details platform resolution', () => {
  it('opens the platform that was clicked, not the bound one', () => {
    const r = resolve(legacyPost, 'x', 'linkedin');
    expect(r.platform).toBe('linkedin');
    // The number the row promised.
    expect(r.impressions).toBe(987);
  });

  it('marks a non-bound platform so the account and reuse action drop out', () => {
    expect(resolve(legacyPost, 'x', 'linkedin').isBoundPlatform).toBe(false);
    expect(resolve(legacyPost, 'x', 'x').isBoundPlatform).toBe(true);
  });

  it('never falls back to another platform when one was asked for', () => {
    // The old code did `?? Object.values(platformMetrics)[0]`, which is exactly
    // how LinkedIn's row rendered X's numbers.
    const r = resolve(legacyPost, 'x', 'threads');
    expect(r.platform).toBe('threads');
    expect(r.impressions).toBeNull();
  });

  it('still falls back for callers that ask for no platform', () => {
    // /posts, /calendar and the socials page open by post, not by row.
    const r = resolve({ platformMetrics: legacyPost.platformMetrics }, undefined);
    expect(r.impressions).toBe(37);
    expect(r.isBoundPlatform).toBe(true);
  });

  it('uses the bound platform when the override matches it', () => {
    const r = resolve(legacyPost, 'x', 'x');
    expect(r.impressions).toBe(37);
  });
});
