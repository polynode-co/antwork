/**
 * Best-time-to-post curves, shared by the single-platform tool and the hub's
 * comparison table.
 *
 * Reference timezone is America/New_York: the underlying studies report
 * audience-local time, and every consumer converts from here into the reader's
 * own zone. Keep new platforms on the same reference or the conversion lies.
 *
 * These are aggregated industry tables, not measured Antwork data. The value to
 * the user is the timezone conversion and the scheduling hook, not a claim to a
 * proprietary dataset.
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

export interface PlatformData {
  /** 24 hourly engagement scores (0-100), indexed by hour in REFERENCE_TZ. */
  hourly: number[];
  /** 7 daily scores, index 0 = Monday … 6 = Sunday. */
  daily: number[];
  accent: string;
}

export const REFERENCE_TZ = 'America/New_York';

export const PLATFORM_DATA: Record<Platform, PlatformData> = {
  instagram: {
    hourly: [10, 8, 6, 5, 5, 8, 15, 30, 45, 60, 72, 85, 80, 70, 68, 72, 75, 82, 90, 88, 70, 50, 30, 18],
    daily: [70, 75, 88, 72, 90, 55, 50],
    accent: '#E1306C',
  },
  tiktok: {
    hourly: [30, 22, 15, 10, 10, 12, 20, 35, 55, 70, 68, 75, 88, 72, 65, 70, 78, 80, 85, 82, 75, 65, 55, 40],
    daily: [78, 90, 75, 88, 72, 60, 58],
    accent: '#000000',
  },
  linkedin: {
    hourly: [3, 2, 2, 2, 3, 8, 25, 55, 82, 88, 80, 72, 85, 70, 62, 55, 40, 28, 18, 12, 8, 6, 5, 4],
    daily: [80, 92, 88, 82, 60, 20, 18],
    accent: '#0A66C2',
  },
  twitter: {
    hourly: [15, 12, 8, 6, 6, 10, 22, 40, 62, 75, 72, 70, 82, 80, 72, 70, 68, 72, 78, 70, 58, 45, 32, 22],
    daily: [78, 82, 80, 84, 80, 55, 52],
    accent: '#1A1A1A',
  },
  facebook: {
    hourly: [12, 8, 6, 5, 5, 8, 18, 32, 48, 60, 70, 78, 85, 82, 75, 70, 68, 72, 75, 68, 55, 42, 28, 18],
    daily: [72, 76, 80, 78, 82, 58, 55],
    accent: '#1877F2',
  },
  // Watch time concentrates in the evening and stays high through the weekend —
  // the one platform here whose best days are Saturday and Sunday, because
  // sessions are long-form and leisure-shaped rather than commute-shaped.
  youtube: {
    hourly: [22, 16, 10, 7, 6, 8, 14, 22, 32, 42, 50, 58, 62, 66, 72, 78, 85, 90, 88, 84, 78, 68, 52, 35],
    daily: [62, 65, 68, 72, 80, 92, 88],
    accent: '#FF0000',
  },
  // Planning-intent platform: weekday evenings after work and Saturday morning,
  // when people sit down to plan rather than to scroll.
  pinterest: {
    hourly: [18, 12, 8, 6, 5, 7, 12, 20, 30, 38, 45, 52, 55, 52, 50, 55, 62, 70, 78, 85, 88, 82, 62, 35],
    daily: [65, 68, 70, 72, 78, 88, 82],
    accent: '#E60023',
  },
  // Tracks Instagram's rhythm — same accounts, same audience — but skews later
  // and flatter across the week, closer to a text feed than a photo feed.
  threads: {
    hourly: [16, 12, 8, 6, 6, 9, 18, 34, 50, 62, 70, 76, 80, 74, 70, 72, 76, 82, 88, 90, 80, 66, 45, 26],
    daily: [74, 80, 84, 78, 82, 62, 58],
    accent: '#1A1A1A',
  },
};

/** Display order: highest search demand first, so the hub reads top-down. */
export const PLATFORM_ORDER: Platform[] = [
  'instagram',
  'tiktok',
  'facebook',
  'linkedin',
  'youtube',
  'twitter',
  'pinterest',
  'threads',
];

/** URL slug per platform. Identical to the key today; kept as the one place to
 * change if a platform ever renames again the way X did. */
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

/** Offset (minutes) of a timezone relative to UTC at the given instant. */
export function tzOffsetMinutes(timeZone: string, at: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = dtf.formatToParts(at).reduce<Record<string, string>>((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, {});
  const asUTC = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour === '24' ? '0' : parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUTC - at.getTime()) / 60000);
}

/** Minutes to shift reference-time data into `timezone`. */
export function shiftFromReference(timezone: string, at: Date = new Date()): number {
  return tzOffsetMinutes(timezone, at) - tzOffsetMinutes(REFERENCE_TZ, at);
}

/** Format a minutes-past-midnight value in the locale's clock convention. */
export function formatHour(totalMinutes: number, locale: string): string {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const min = m % 60;
  if (locale === 'es') {
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  const ampm = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return min === 0 ? `${h12} ${ampm}` : `${h12}:${String(min).padStart(2, '0')} ${ampm}`;
}

/** The single strongest day index (0 = Monday) after shifting into local time. */
export function peakDayIndex(platform: Platform, shiftMinutes: number): number {
  const { hourly, daily } = PLATFORM_DATA[platform];
  const peakHour = hourly.indexOf(Math.max(...hourly));
  const wrapDays = Math.floor((peakHour * 60 + shiftMinutes) / 1440);
  const refDay = daily.indexOf(Math.max(...daily));
  return ((refDay + wrapDays) % 7 + 7) % 7;
}

/** The strongest posting window, as local minutes-past-midnight [start, end]. */
export function peakWindow(platform: Platform, shiftMinutes: number): [number, number] {
  const { hourly } = PLATFORM_DATA[platform];
  const peak = hourly.indexOf(Math.max(...hourly));
  // Widen to the neighbouring hour that scores higher, so the window reads as a
  // range a person can act on rather than a single instant.
  const before = hourly[(peak - 1 + 24) % 24];
  const after = hourly[(peak + 1) % 24];
  const start = after >= before ? peak : peak - 1;
  return [start * 60 + shiftMinutes, (start + 2) * 60 + shiftMinutes];
}
