/**
 * A Pinterest token that no longer works fails the boards lookup before the pin.
 * Its error must read as "reconnect" to the parser, not as an unknown failure
 * that is retried and filed as `publish:pinterest:unclassified` (prd, 2026-11-16).
 */
import { PinterestBoardsLookupError } from '@/lib/platforms/pinterest/boards';
import { parsePlatformError, wasRecognised } from '@/lib/platforms/common/error-parser';
import { failureKind } from '@/lib/posts/failure-kind';

describe('Pinterest auth failure on the boards lookup', () => {
  it.each([
    [401, ''],
    [403, ''],
    [400, JSON.stringify({ code: 2, message: 'Authentication failed.' })],
  ])('status %i reads as a reconnect', (status, body) => {
    const error = new PinterestBoardsLookupError(status, body);
    expect(error.isAuthFailure).toBe(true);
    const parsed = parsePlatformError(error, 'pinterest');
    expect([401, 403]).toContain(parsed.statusCode);
    expect(parsed.actionableAdvice.toLowerCase()).toContain('reconnect');
    expect(failureKind('pinterest', parsed)).toBe('reconnect');
    expect(wasRecognised(parsed)).toBe(true);
  });

  it('a non-auth failure keeps its own status and is not a reconnect', () => {
    const parsed = parsePlatformError(new PinterestBoardsLookupError(500, 'oops'), 'pinterest');
    expect(parsed.statusCode).toBe(500);
    expect(failureKind('pinterest', parsed)).not.toBe('reconnect');
  });
});
