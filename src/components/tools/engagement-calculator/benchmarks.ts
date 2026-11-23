/**
 * Published engagement-rate benchmarks, transcribed from named studies.
 *
 * NOTHING HERE IS INVENTED. The previous table was: Instagram average 2%, good
 * 4%, excellent 6%, and the same shape for three other platforms, with no
 * source anywhere in the file. It was not close. Socialinsider measures
 * Instagram at 0.48% by followers across 70 million posts; a user on 1% was
 * being told they were "poor" while sitting at roughly twice the published
 * median.
 *
 * ## Two studies, and why both are here
 *
 * The denominator changes the answer more than the platform does. Instagram is
 * 0.48% measured against followers and 5.46% measured against reach — the same
 * platform, an eleven-fold difference, because reach is a fraction of a
 * follower count. So a benchmark is only meaningful next to the denominator it
 * was measured with, and this file keys on both.
 *
 * ## No tiers
 *
 * Neither study publishes "good" or "excellent" thresholds. They publish one
 * number: a median or average. So this file stores that one number, and the UI
 * says where a rate sits relative to it. The `RATIO_BANDS` below are an
 * explicitly-labelled reading convention, not a measurement, and the page says
 * so. Inventing four tiers around a single published figure is how the old
 * table came to exist.
 */

export type Platform =
  | 'instagram' | 'tiktok' | 'facebook' | 'linkedin'
  | 'youtube' | 'twitter' | 'pinterest' | 'threads';

export type Denominator = 'followers' | 'reach' | 'impressions';

export interface SourceRef {
  publisher: string;
  title: string;
  url: string;
  /** Key under `tools.engagementCalculator.sources.datasets`: sample size and population, translated. */
  datasetKey: 'buffer' | 'socialinsider' | 'socialinsiderLinkedin';
  published: string;
}

export interface Benchmark {
  /** The published median or average, as a percentage. */
  rate: number;
  /** Exactly what the publisher counted, in their terms. */
  definition: string;
  source: SourceRef;
}

const BUFFER: SourceRef = {
  publisher: 'Buffer',
  title: 'The State of Social Media Engagement in 2026',
  url: 'https://buffer.com/resources/state-of-social-media-engagement-2026/',
  datasetKey: 'buffer',
  published: '2026-03-05',
};

const SOCIALINSIDER: SourceRef = {
  publisher: 'Socialinsider',
  title: 'Social Media Benchmarks for 2026',
  url: 'https://www.socialinsider.io/social-media-benchmarks',
  datasetKey: 'socialinsider',
  published: '2026-01-16',
};

const SOCIALINSIDER_LINKEDIN: SourceRef = {
  publisher: 'Socialinsider',
  title: 'LinkedIn Organic Benchmarks 2026',
  url: 'https://www.socialinsider.io/social-media-benchmarks/linkedin',
  datasetKey: 'socialinsiderLinkedin',
  published: '2026-03-16',
};

export const SOURCES: SourceRef[] = [BUFFER, SOCIALINSIDER, SOCIALINSIDER_LINKEDIN];

/**
 * Benchmark by platform and denominator. A missing entry means no study we
 * trust publishes that pair — the UI says so rather than scoring against the
 * nearest available number, which would be the old bug in a new place.
 *
 * YouTube is absent from all three denominators on purpose: both studies report
 * YouTube in views (Buffer gives a median of ~268 views for Shorts), not as an
 * engagement rate, so there is nothing here to compare a percentage against.
 */
export const BENCHMARKS: Partial<Record<Platform, Partial<Record<Denominator, Benchmark>>>> = {
  instagram: {
    followers: {
      rate: 0.48,
      definition: 'likes and comments divided by followers',
      source: SOCIALINSIDER,
    },
    reach: {
      rate: 5.46,
      definition: 'likes, comments and shares divided by reach',
      source: BUFFER,
    },
  },
  tiktok: {
    followers: {
      rate: 2.6,
      definition: 'likes, comments, shares and saves divided by followers',
      source: SOCIALINSIDER,
    },
    reach: { rate: 4.6, definition: 'engagements divided by reach', source: BUFFER },
  },
  facebook: {
    followers: {
      rate: 0.15,
      definition: 'reactions, comments and shares divided by fans',
      source: SOCIALINSIDER,
    },
    reach: {
      rate: 5.6,
      definition: 'reactions, comments and shares divided by reach',
      source: BUFFER,
    },
  },
  twitter: {
    followers: {
      rate: 0.12,
      definition: 'likes and reposts divided by followers',
      source: SOCIALINSIDER,
    },
    reach: {
      rate: 2.5,
      definition: 'likes, reposts and comments divided by reach',
      source: BUFFER,
    },
  },
  linkedin: {
    reach: {
      rate: 6.2,
      definition: 'total engagements divided by reach, and LinkedIn counts clicks',
      source: BUFFER,
    },
    impressions: {
      rate: 5.2,
      definition: 'engagements divided by impressions',
      source: SOCIALINSIDER_LINKEDIN,
    },
  },
  threads: {
    reach: {
      rate: 3.6,
      definition: 'likes, reposts, replies and quotes divided by reach',
      source: BUFFER,
    },
  },
  pinterest: {
    reach: { rate: 3.9, definition: 'engagements divided by reach', source: BUFFER },
  },
  // youtube: intentionally empty — see the note above.
};

export const PLATFORM_ORDER: Platform[] = [
  'instagram', 'tiktok', 'facebook', 'linkedin', 'youtube', 'twitter', 'pinterest', 'threads',
];

export const DENOMINATORS: Denominator[] = ['followers', 'reach', 'impressions'];

export function benchmarkFor(platform: Platform, denominator: Denominator): Benchmark | undefined {
  return BENCHMARKS[platform]?.[denominator];
}

/** Platforms with a published benchmark for this denominator, in display order. */
export function platformsWithBenchmark(denominator: Denominator): Platform[] {
  return PLATFORM_ORDER.filter((p) => benchmarkFor(p, denominator));
}

export type Standing = 'below' | 'around' | 'above' | 'wellAbove';

/**
 * A reading convention, NOT a measurement.
 *
 * The studies publish one number each. These multiples are how this page
 * describes distance from it, chosen to be legible rather than derived, and the
 * page labels them as a convention. They deliberately avoid the words "good"
 * and "excellent", which would imply tiers somebody measured.
 */
export const RATIO_BANDS: { id: Standing; min: number }[] = [
  { id: 'below', min: 0 },
  { id: 'around', min: 0.75 },
  { id: 'above', min: 1.25 },
  { id: 'wellAbove', min: 2 },
];

export function standingFor(rate: number, benchmark: number): Standing {
  const ratio = rate / benchmark;
  let standing: Standing = 'below';
  for (const band of RATIO_BANDS) if (ratio >= band.min) standing = band.id;
  return standing;
}

/** Engagement rate as a percentage. Returns null when the input cannot divide. */
export function engagementRate(engagements: number, denominator: number): number | null {
  if (!Number.isFinite(engagements) || !Number.isFinite(denominator) || denominator <= 0) return null;
  if (engagements < 0) return null;
  return (engagements / denominator) * 100;
}
