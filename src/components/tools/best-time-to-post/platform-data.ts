/**
 * Published best-time-to-post windows, transcribed from named studies.
 *
 * NOTHING HERE IS INVENTED. Every window below is copied from a source listed
 * in `SOURCES`, and the file used to hold made-up "illustrative industry
 * tables" instead — curves someone typed to look plausible. They were wrong in
 * ways that mattered: LinkedIn was published here as an 8-10am network when
 * Sprout measures it at 11am-5pm, and Pinterest as an 8-10pm network when it
 * actually peaks 10am-1pm. If you add a platform, add a source with it.
 *
 * ## Times are AUDIENCE-LOCAL, and are not converted
 *
 * All three sources normalise to the audience's own local time: Buffer states
 * "all the recommendations [are] local time" and applies them across EST, PST
 * and IST alike; Sprout and SocialPilot publish "Local Time" on every figure.
 *
 * So "Instagram peaks Wednesday 12-9pm" is already correct for a reader in
 * Madrid, Lagos or Tokyo. There is no reference timezone to rotate out of, and
 * an earlier version of this file did exactly that — it declared the numbers to
 * be America/New_York and shifted them into the reader's zone, which turned a
 * correct 12pm into a wrong 6pm for a European audience.
 *
 * The only real conversion is between the AUDIENCE's clock and the POSTER's:
 * if your followers are in New York and you are in Madrid, you publish at 6pm
 * your time to land at 12pm theirs. That is what `toPosterClock` is for.
 *
 * ## Shape of the data
 *
 * Each platform carries, per weekday, the hour ranges that source flags as a
 * recommended window. Everything the UI shows is derived from those ranges, so
 * a heat value can always be traced back to a published claim:
 *
 *   - hourly intensity = how many days of the week name that hour
 *   - daily intensity  = how many hours that day names
 *
 * A day the source does not list (Instagram on Saturday, say) is an empty
 * array, not a small number. "The study does not recommend this day" and "the
 * study recommends it weakly" are different statements and the UI renders them
 * differently.
 */

export type Platform =
  | 'instagram'
  | 'tiktok'
  | 'linkedin'
  | 'twitter'
  | 'facebook'
  | 'youtube'
  | 'pinterest'
  | 'threads';

/** `[startHour, endHour)` on a 24-hour clock. `[13, 19)` is 1pm through 6:59pm. */
export type HourRange = readonly [number, number];

/** Index 0 = Monday … 6 = Sunday. Empty array = source names no window. */
export type WeekWindows = readonly [
  HourRange[], HourRange[], HourRange[], HourRange[], HourRange[], HourRange[], HourRange[],
];

export interface SourceRef {
  /** Publisher, as it should be credited on the page. */
  publisher: string;
  title: string;
  url: string;
  /** Sample size and population, in the publisher's own terms. */
  dataset: string;
  /** Publication or last-updated date, ISO. */
  published: string;
}

/**
 * A second series the SOURCE publishes separately for the same platform.
 *
 * Only added where a study actually measures the format apart: SocialPilot
 * reports YouTube long-form and Shorts as "almost completely opposite" and
 * gives both. Sprout does NOT split Instagram Reels from feed posts, so
 * Instagram has no variants here and the page says so rather than inventing a
 * second curve to fill a toggle.
 */
export interface PlatformVariant {
  /** i18n key under `tools.bestTimeToPost.variants`. */
  id: string;
  windows: WeekWindows;
  headline: { days: string; hours: string };
  bestDay: number;
}

export interface PlatformEntry {
  accent: string;
  windows: WeekWindows;
  /** Present only when the source publishes more than one series. */
  variants?: PlatformVariant[];
  /** The source's own headline recommendation, verbatim enough to be checkable. */
  headline: { days: string; hours: string };
  /**
   * The single best day, 0 = Monday, as the SOURCE ranks it — not derived.
   *
   * Counting recommended hours is a decent proxy for a day's strength but it
   * breaks on ties, and it broke here: it put YouTube on Monday and Threads on
   * Saturday, when SocialPilot names Wednesday-to-Friday and Buffer names
   * Thursday. The publisher ranked these by measured engagement; take its word.
   */
  bestDay: number;
  /**
   * False where a day's window WIDTH says nothing about its strength. Buffer
   * gives Threads one peak plus two secondary slots on every day, so Saturday
   * holds four recommended hours while Buffer calls it the weakest day. Ranking
   * those days by hours would contradict the source, so the page lists them in
   * calendar order instead. YouTube is the same for the opposite reason: every
   * long-form day is a two-hour window, so the "ranking" would just be a tie
   * broken by weekday order.
   */
  widthRanksDays?: false;
  source: SourceRef;
}

const SPROUT: SourceRef = {
  publisher: 'Sprout Social',
  title: 'Best Times to Post on Social Media in 2026',
  url: 'https://sproutsocial.com/insights/best-times-to-post-on-social-media/',
  dataset: 'Nearly 2 billion engagements across ~307,000 social profiles, 27 Nov 2025 to 27 Feb 2026',
  published: '2026-03-31',
};

const SOCIALPILOT: SourceRef = {
  publisher: 'SocialPilot',
  title: 'Best Time to Post on YouTube in 2026',
  url: 'https://www.socialpilot.co/insights/best-time-to-post-on-youtube',
  dataset: '301,000+ videos across 27,000+ YouTube channels',
  published: '2026-05-01',
};

const BUFFER: SourceRef = {
  publisher: 'Buffer',
  title: 'The Best Time to Post on Threads in 2026',
  url: 'https://buffer.com/resources/the-best-time-to-post-on-threads/',
  dataset: '2.5 million Threads posts',
  published: '2026-02-04',
};

/** Every source credited on the page, in the order they should be listed. */
export const SOURCES: SourceRef[] = [SPROUT, SOCIALPILOT, BUFFER];

export const PLATFORM_DATA: Record<Platform, PlatformEntry> = {
  // Sprout: Mon 2-4pm; Tue 1-7pm; Wed 12-9pm and 11pm; Thu 12-2pm. Weekends worst.
  instagram: {
    accent: '#E1306C',
    windows: [
      [[14, 16]], [[13, 19]], [[12, 21], [23, 24]], [[12, 14]], [], [], [],
    ],
    headline: { days: 'Tuesday and Wednesday', hours: '12 PM – 9 PM' },
    bestDay: 2, // Sprout: Wednesdays 12-9pm is the widest of its two headline windows.
    source: SPROUT,
  },
  // Sprout: Mon 3-5pm; Tue 2-6pm; Wed 1-8pm; Thu 1-5pm; Fri 3-5pm. Weekends worst.
  tiktok: {
    accent: '#000000',
    windows: [
      [[15, 17]], [[14, 18]], [[13, 20]], [[13, 17]], [[15, 17]], [], [],
    ],
    headline: { days: 'Tuesday to Friday', hours: '2 PM – 6 PM' },
    bestDay: 2, // Sprout: Wednesday carries the widest window, 1-8pm.
    source: SPROUT,
  },
  // Sprout: Mon 1-2pm; Tue 11am-5pm; Wed 11am-4pm; Thu 11am and 1-5pm; Fri 11am and 1-2pm.
  linkedin: {
    accent: '#0A66C2',
    windows: [
      [[13, 14]], [[11, 17]], [[11, 16]], [[11, 12], [13, 17]], [[11, 12], [13, 14]], [], [],
    ],
    headline: { days: 'Tuesday to Thursday', hours: '11 AM – 5 PM' },
    bestDay: 1, // Sprout: Tuesday carries the full 11am-5pm window.
    source: SPROUT,
  },
  // Sprout: Mon 2-3pm and 5pm; Tue-Thu 12-6pm. Weekends and early mornings worst.
  twitter: {
    accent: '#1A1A1A',
    windows: [
      [[14, 15], [17, 18]], [[12, 18]], [[12, 18]], [[12, 18]], [], [], [],
    ],
    headline: { days: 'Tuesday to Thursday', hours: '12 PM – 6 PM' },
    bestDay: 1, // Sprout: Tuesday, first of the Tue-Thu 12-6pm band.
    source: SPROUT,
  },
  // Sprout: Mon 12-1pm; Tue 12-8pm; Wed 12-8pm; Thu 12-2pm and 8pm. Weekends worst.
  facebook: {
    accent: '#1877F2',
    windows: [
      [[12, 13]], [[12, 20]], [[12, 20]], [[12, 14], [20, 21]], [], [], [],
    ],
    headline: { days: 'Tuesday and Wednesday', hours: '12 PM – 8 PM' },
    bestDay: 1, // Sprout: Tuesday, first of the Tue/Wed 12-8pm pair.
    source: SPROUT,
  },
  // SocialPilot, long-form uploads: Mon 2-4pm; Tue 2-4pm; Wed 3-5pm; Thu 3-5pm;
  // Fri 1-3pm; Sat 8-10am; Sun 8-10am. Shorts run on a different clock entirely.
  youtube: {
    accent: '#FF0000',
    windows: [
      [[14, 16]], [[14, 16]], [[15, 17]], [[15, 17]], [[13, 15]], [[8, 10]], [[8, 10]],
    ],
    headline: { days: 'Wednesday to Friday', hours: '2 PM – 4 PM' },
    bestDay: 2, // SocialPilot names Wednesday, Thursday and Friday strongest.
    widthRanksDays: false,
    source: SOCIALPILOT,
    variants: [
      {
        id: 'longForm',
        windows: [
          [[14, 16]], [[14, 16]], [[15, 17]], [[15, 17]], [[13, 15]], [[8, 10]], [[8, 10]],
        ],
        headline: { days: 'Wednesday to Friday', hours: '2 PM – 4 PM' },
        bestDay: 2,
      },
      // SocialPilot, Shorts: Mon 7am/12pm; Tue 7-11am and 5-7pm; Wed 12pm and
      // 3-6pm; Thu 7-11pm; Fri 7-9am and 11am-1pm; Sat 9-10am and 3-6pm;
      // Sun 10-11am and 3-5pm.
      {
        id: 'shorts',
        windows: [
          [[7, 8], [12, 13]], [[7, 11], [17, 19]], [[12, 13], [15, 18]], [[19, 23]],
          [[7, 9], [11, 13]], [[9, 10], [15, 18]], [[10, 11], [15, 17]],
        ],
        headline: { days: 'Tuesday', hours: '7 AM – 11 AM' },
        bestDay: 1,
      },
    ],
  },
  // Sprout: Mon 10am-12pm and 2-3pm; Tue 7am and 10am-1pm; Wed 8am-1pm and 3pm;
  // Thu 10-11am and 2-4pm; Fri 10-11am. Weekends worst.
  pinterest: {
    accent: '#E60023',
    windows: [
      [[10, 12], [14, 15]], [[7, 8], [10, 13]], [[8, 13], [15, 16]], [[10, 11], [14, 16]], [[10, 11]], [], [],
    ],
    headline: { days: 'Tuesday to Thursday', hours: '10 AM – 1 PM' },
    bestDay: 2, // Sprout: Wednesday carries the widest window, 8am-1pm.
    source: SPROUT,
  },
  // Buffer, peak plus the two secondary windows it names per day: Mon 9am, 12-1pm;
  // Tue 9-11am; Wed 9-10am, 12pm; Thu 9-11am; Fri 9-11am; Sat 8-11am; Sun 6-7am, 11am.
  threads: {
    accent: '#1A1A1A',
    windows: [
      [[9, 10], [12, 14]], [[9, 12]], [[9, 11], [12, 13]], [[9, 12]], [[9, 12]], [[8, 12]], [[6, 8], [11, 12]],
    ],
    headline: { days: 'Tuesday to Thursday', hours: '9 AM – 12 PM' },
    bestDay: 3, // Buffer: Thursday 9am is its single best slot of the week.
    widthRanksDays: false,
    source: BUFFER,
  },
};

/** Display order: highest search demand first, so the page reads top-down. */
export const PLATFORM_ORDER: Platform[] = [
  'instagram', 'tiktok', 'facebook', 'linkedin', 'youtube', 'twitter', 'pinterest', 'threads',
];

export const PLATFORM_SLUG: Record<Platform, string> = {
  instagram: 'instagram',
  tiktok: 'tiktok',
  linkedin: 'linkedin',
  twitter: 'twitter',
  facebook: 'facebook',
  youtube: 'youtube',
  pinterest: 'pinterest',
  threads: 'threads',
};

// ---------------------------------------------------------------- derivations

const HOURS = Array.from({ length: 24 }, (_, h) => h);

function covers(ranges: HourRange[], hour: number): boolean {
  return ranges.some(([start, end]) => hour >= start && hour < end);
}

/**
 * How many days of the week name each hour, 0-7. This is the heatmap value:
 * an hour is "hot" because several days of a published study recommend it, not
 * because someone drew a curve.
 */
export function hourlyDayCounts(platform: Platform): number[] {
  const { windows } = PLATFORM_DATA[platform];
  return HOURS.map((h) => windows.reduce((n, day) => n + (covers(day, h) ? 1 : 0), 0));
}

/** Is `hour` on `day` (0 = Monday) inside a recommended window? */
export function isRecommended(windows: WeekWindows, day: number, hour: number): boolean {
  return covers(windows[day], hour);
}

/** Recommended hours per day for an explicit window set. */
export function dailyHoursOf(windows: WeekWindows): number[] {
  return windows.map((day) => day.reduce((n, [start, end]) => n + (end - start), 0));
}

/**
 * Weekday indices ordered by how many hours each names, widest first.
 *
 * Used for the "second window" and "third" rows. Deliberately NOT used for the
 * best day, which comes from the source's own engagement ranking — counting
 * hours is a proxy and it disagrees with the publisher on ties.
 */
export function rankedDays(windows: WeekWindows): number[] {
  const hours = dailyHoursOf(windows);
  return hours
    .map((n, day) => ({ n, day }))
    .sort((a, b) => b.n - a.n || a.day - b.day)
    .map((d) => d.day);
}

/**
 * Every weekday, best first: the SOURCE's best day, then the rest by how many
 * recommended hours each names. Mixing the two orderings is deliberate and the
 * page says so: the publisher ranked its top day by measured engagement, and
 * hour counts are the only ordering the data supports below that.
 */
export function dayRanking(windows: WeekWindows, bestDay: number): number[] {
  return [bestDay, ...rankedDays(windows).filter((d) => d !== bestDay)];
}

/** Weekdays the source names no window for at all. */
export function emptyDaysOf(windows: WeekWindows): number[] {
  return windows.map((day, d) => (day.length === 0 ? d : -1)).filter((d) => d >= 0);
}

/** The earliest hour any day's window opens. */
export function earliestHour(windows: WeekWindows): number {
  return Math.min(...windows.flatMap((day) => day.map(([start]) => start)));
}

/** One day's windows as readable text, e.g. "11 AM, 1 – 5 PM". Empty when none. */
export function formatDayWindows(windows: WeekWindows, day: number, locale: string): string {
  return windows[day]
    .map(([start, end]) =>
      end - start === 1
        ? formatHour(start, locale)
        : `${formatHour(start, locale)} – ${formatHour(end, locale)}`,
    )
    .join(', ');
}

/** How many recommended hours each day holds, index 0 = Monday. */
export function dailyHourCounts(platform: Platform): number[] {
  return PLATFORM_DATA[platform].windows.map((day) =>
    day.reduce((n, [start, end]) => n + (end - start), 0),
  );
}

/** The hour a platform peaks at: most days naming it, earliest hour wins ties. */
export function peakHour(platform: Platform): number {
  const counts = hourlyDayCounts(platform);
  const max = Math.max(...counts);
  return counts.indexOf(max);
}

/** The strongest weekday index (0 = Monday), by recommended hours. */
export function peakDayIndex(platform: Platform): number {
  const counts = dailyHourCounts(platform);
  return counts.indexOf(Math.max(...counts));
}

/** Platforms with any recommended window on Saturday or Sunday. */
export function weekendPlatforms(): Platform[] {
  return PLATFORM_ORDER.filter((p) => {
    const w = PLATFORM_DATA[p].windows;
    return w[5].length > 0 || w[6].length > 0;
  });
}

/** The hour of the day the most platforms recommend, with that count. */
export function busiestHour(): { hour: number; platforms: number } {
  let best = { hour: 0, platforms: -1 };
  for (const h of HOURS) {
    const n = PLATFORM_ORDER.filter((p) => hourlyDayCounts(p)[h] > 0).length;
    if (n > best.platforms) best = { hour: h, platforms: n };
  }
  return best;
}

/** Platforms whose windows reach into `hour` or later on any day. */
export function platformsActiveAt(hour: number): Platform[] {
  return PLATFORM_ORDER.filter((p) => hourlyDayCounts(p)[hour] > 0);
}

// ------------------------------------------------------------------ timezones

/** Offset (minutes) of a timezone relative to UTC at the given instant. */
export function tzOffsetMinutes(timeZone: string, at: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const parts = dtf.formatToParts(at).reduce<Record<string, string>>((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, {});
  const asUTC = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour === '24' ? '0' : parts.hour), Number(parts.minute), Number(parts.second),
  );
  return Math.round((asUTC - at.getTime()) / 60000);
}

/**
 * An audience-local hour, expressed on the poster's own clock.
 *
 * The published hour needs no conversion to be right for the audience. This is
 * for the poster who is somewhere else and needs to know when to press publish.
 */
export function toPosterClock(
  audienceHour: number,
  audienceTz: string,
  posterTz: string,
  at: Date = new Date(),
): number {
  const deltaH = (tzOffsetMinutes(posterTz, at) - tzOffsetMinutes(audienceTz, at)) / 60;
  return ((audienceHour + deltaH) % 24 + 24) % 24;
}

/** Format an hour (may be fractional, for half-hour zones) in the locale's convention. */
export function formatHour(hour: number, locale: string): string {
  const whole = Math.floor(((hour % 24) + 24) % 24);
  const minutes = Math.round((hour - Math.floor(hour)) * 60);
  if (locale === 'es') {
    return `${String(whole).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }
  const ampm = whole < 12 ? 'AM' : 'PM';
  const h12 = whole % 12 === 0 ? 12 : whole % 12;
  return minutes === 0 ? `${h12} ${ampm}` : `${h12}:${String(minutes).padStart(2, '0')} ${ampm}`;
}

/** Compact axis tick, e.g. "12a", "3p". */
export function formatHourTick(hour: number, locale: string): string {
  if (locale === 'es') return String(hour);
  const suffix = hour < 12 ? 'a' : 'p';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}${suffix}`;
}
