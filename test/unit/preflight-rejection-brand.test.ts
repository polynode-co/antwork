/**
 * A pre-flight refusal has to be recognised even when it was constructed from a
 * different copy of this module.
 *
 * On 2026-08-30 a real prd post — a 4:23 video sent to YouTube Shorts, whose cap
 * is 3:00 — was retried three times by Cloud Tasks, answered 500 each time, and
 * filed as `publish:youtube:unclassified`. The source said that could not
 * happen: `youtube/publisher.ts` throws `PreflightRejectionError`, and both the
 * publish route and `parsePlatformError` branch on it.
 *
 * Both branches were `instanceof`, and both returned false. The stack shows why
 * — the throw is in `[root-of-the-server]__1heo28d._.js`, the handler in
 * `_0wxj1nt._.js`. Two server chunks, each with its own copy of
 * `error-parser.ts`, so the class the publisher constructs is not the class the
 * catcher compares against. Nothing in the source can reveal this; only the
 * bundle can.
 *
 * `ForeignPreflightRejectionError` below is that second copy, written out by
 * hand. It is structurally identical and deliberately NOT the imported class.
 * Every assertion here fails if the guard goes back to `instanceof`.
 */

import {
  PreflightRejectionError,
  isPreflightRejection,
  parsePlatformError,
  wasRecognised,
  UNRECOGNISED_ADVICE,
} from '@/lib/platforms/common/error-parser';

/** What a second bundled copy of the module produces. */
class ForeignPreflightRejectionError extends Error {
  readonly isPreflightRejection = true as const;

  constructor(message: string) {
    super(message);
    this.name = 'PreflightRejectionError';
  }
}

const SHORTS_REFUSAL =
  'This video is 4:23 long and YouTube Shorts accepts up to 3:00. Trim it before publishing. ' +
  'Longer videos still upload to YouTube, but they are not published as Shorts.';

describe('the guard survives module duplication', () => {
  it('recognises the class it was compiled against', () => {
    expect(isPreflightRejection(new PreflightRejectionError(SHORTS_REFUSAL))).toBe(true);
  });

  it('recognises a copy from another chunk', () => {
    // THE BUG. `instanceof` is false here; that is the whole defect.
    const fromAnotherChunk = new ForeignPreflightRejectionError(SHORTS_REFUSAL);
    expect(fromAnotherChunk instanceof PreflightRejectionError).toBe(false);
    expect(isPreflightRejection(fromAnotherChunk)).toBe(true);
  });

  it('does not claim an ordinary platform error', () => {
    // The brand must be narrow, or every unknown failure stops being reported.
    expect(isPreflightRejection(new Error('YouTube API error (503): upstream'))).toBe(false);
    expect(isPreflightRejection(null)).toBe(false);
    expect(isPreflightRejection({ isPreflightRejection: true })).toBe(false);
  });
});

describe('a duplicated refusal is still not an unknown platform error', () => {
  it.each([
    ['same chunk', new PreflightRejectionError(SHORTS_REFUSAL)],
    ['another chunk', new ForeignPreflightRejectionError(SHORTS_REFUSAL)],
  ])('%s: parsed as recognised, so no $exception is filed', (_label, error) => {
    const parsed = parsePlatformError(error, 'youtube');

    // `wasRecognised` false is what made the publish route file
    // `publish:youtube:unclassified` into Error Tracking, which feeds an
    // automated repair loop — a pull request for a video the user must trim.
    expect(wasRecognised(parsed)).toBe(true);
    expect(parsed.actionableAdvice).not.toBe(UNRECOGNISED_ADVICE);

    // The refusal text is already the advice; it must reach the user intact
    // rather than being replaced by "contact support".
    expect(parsed.actionableAdvice).toContain('Trim it before publishing');
    expect(parsed.status).toBe('failed');

    // No status code to extract — the message is ours, not the platform's.
    // This is what `status_code: null` in the prd event was.
    expect(parsed.statusCode).toBeUndefined();
  });
});

describe('every publisher that refuses on duration is covered', () => {
  const fs = jest.requireActual('fs') as typeof import('fs');
  const path = jest.requireActual('path') as typeof import('path');

  it.each(['youtube', 'tiktok', 'x'])(
    '%s throws the branded error, not a bare Error',
    (platform) => {
      // A bare `throw new Error(durationError)` is indistinguishable from a
      // platform failure and gets retried three times before the user is told.
      const source = fs.readFileSync(
        path.join(process.cwd(), `src/lib/platforms/${platform}/publisher.ts`),
        'utf8',
      );
      const stripped = source.replace(/\/\/.*$/gm, '');
      expect([platform, stripped.includes('new PreflightRejectionError(')]).toEqual([
        platform,
        true,
      ]);
    },
  );
});
