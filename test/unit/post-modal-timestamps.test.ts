import fs from 'fs';
import path from 'path';

/**
 * The post details modal must never invent a timestamp.
 *
 * Its `toDate` helper returned `new Date()` on BOTH the missing branch and the
 * unrecognised branch. The Performance card's "Synced" line and the "Metrics
 * synced" timeline row therefore rendered the moment the modal was opened —
 * every post looked freshly synced, the value changed each time you reopened
 * it, and on prd it read 05:16 PM while the metrics cron had last run at 14:00.
 *
 * The unrecognised shape was specific: a Firestore Admin timestamp that has been
 * through JSON serialisation arrives as `{_seconds, _nanoseconds}`. The
 * underscore is the entire bug — `'seconds' in value` is false, so it fell
 * through to the default. `database-service.ts` and two API routes already
 * handled `_seconds`; this helper was the copy that did not.
 *
 * Asserted on the source because the helper is module-private inside a client
 * component whose import graph pulls Firebase, next-intl and the dialog stack;
 * what is worth pinning is that no `new Date()` fallback comes back.
 */

const SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/components/posts/dialogs/post-preview-modal.tsx'),
  'utf8'
);

/** The body of `const toDate = (...) => { ... }`, comments stripped. */
const toDateBody = (): string => {
  const start = SOURCE.indexOf('const toDate =');
  expect(start).toBeGreaterThan(-1);
  const body = SOURCE.slice(start, SOURCE.indexOf('\n}', start));
  return body
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n');
};

describe('post modal timestamp coercion', () => {
  it('never falls back to the current time', () => {
    // The whole defect in one assertion. "We have no reading" and "we read it
    // this second" are opposite facts; defaulting to now asserts the flattering
    // one on a card whose entire job is to say how stale the numbers are.
    expect(toDateBody()).not.toMatch(/new Date\(\)/);
  });

  it('handles the JSON-serialised Admin SDK shape', () => {
    expect(toDateBody()).toMatch(/_seconds/);
  });

  it('still handles the shapes it already did', () => {
    const body = toDateBody();
    expect(body).toMatch(/instanceof Date/);
    expect(body).toMatch(/toDate/);
    expect(body).toMatch(/'seconds' in timestamp/);
  });

  it('returns null for an unreadable value', () => {
    expect(toDateBody()).toMatch(/return null/);
  });

  it('renders the synced line from the parsed value, not the raw field', () => {
    // Guarding on `post.metricsUpdatedAt` alone was not enough: the field was
    // present and it was the PARSE that failed, so the guard passed and the
    // fabricated date rendered anyway.
    expect(SOURCE).toMatch(/const syncedStamp = stamp\(post\.metricsUpdatedAt\)/);
    expect(SOURCE).toMatch(/\{syncedStamp && \(/);
    expect(SOURCE).not.toMatch(/\{post\.metricsUpdatedAt && \(/);
  });
});
