import fs from 'fs';
import path from 'path';

/**
 * A post's opening day has to appear in the daily engagement chart.
 *
 * The delta loop started at `i = 1`, so a post's first reading was only ever a
 * baseline and produced no bar. For most posts the opening day is the biggest
 * one, so the chart hid the peak and then booked the following delta — which
 * spans that same opening evening — entirely onto the next day.
 *
 * The case that surfaced it, workspace `AcmeWorkspace0000001`:
 *
 *   post Ex4mplePost1, published 2026-09-01
 *     2026-09-01  likes 0  comments 3   <- first reading, discarded as baseline
 *     2026-09-02  likes 3  comments 8   <- delta +8, booked to 09-02
 *   post Ex4mplePost2, published 2026-09-01
 *     2026-09-01  likes 2  comments 1   <- discarded
 *     2026-09-02  likes 3  comments 1   <- delta +1, booked to 09-02
 *
 * The chart drew 0 on 09-01 and 9 on 09-02, while 6 engagement earned on 09-01
 * appeared nowhere. The KPI row sums lifetime totals, so it disagreed with the
 * chart by exactly those 6 — which is what "the data does not add up between
 * one place and the other" was.
 *
 * Asserted on the source: `buildEngagementSeries` opens a Firestore Admin
 * connection at module scope, and what is worth pinning is the rule, not a
 * mocked round trip.
 */

const SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/lib/metrics/engagement-series.ts'),
  'utf8'
);

const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');

const CODE = stripComments(SOURCE);

describe('the opening day is measured, not swallowed', () => {
  it('starts the loop at the first reading when it is the publish day', () => {
    // The whole fix. `i = 1` unconditionally is what dropped day zero.
    expect(CODE).toMatch(/for \(let i = startsAtPublish \? 0 : 1;/);
    expect(CODE).not.toMatch(/for \(let i = 1; i < readings\.length/);
  });

  it('recognises the publish day by ageDays === 0, nothing looser', () => {
    // A series that opens mid-life — a backfill, or a post first read a week in
    // — has real engagement before its first reading. Diffing THAT from zero
    // would book a fortnight of activity onto a single day, which is a worse
    // error than the one being fixed.
    expect(CODE).toMatch(/ageDays === 0/);
  });

  it('diffs the opening reading against an explicit zero', () => {
    // A post has earned nothing at the moment it goes out, so the counters
    // start at 0. That is the one previous reading known without taking it.
    expect(CODE).toMatch(/const ZERO: SnapshotDoc =/);
    expect(CODE).toMatch(/i === 0 \? \{ \.\.\.ZERO/);
  });
});

describe('the post count means posts that earned something', () => {
  it('only counts a post when its delta is above zero', () => {
    // "9 engagement across 8 posts" on a day when two posts produced all nine
    // and six were flat. The sentence invited reading 8 as posts published.
    expect(CODE).toMatch(/if \(parts\.length > 0 && parts\.reduce/);
    expect(CODE).toMatch(/acc\.posts\.add\(today\.postId!\)/);
  });

  it('does not add every observed post unconditionally', () => {
    const addLine = CODE.split('\n').find((l) => l.includes('acc.posts.add'));
    expect(addLine).toBeDefined();
    // The add must sit inside the non-zero guard, not at statement level next
    // to `acc.spanDays = ...`.
    expect(addLine!.startsWith('      acc.posts.add')).toBe(false);
  });
});
