/**
 * A Pinterest token that no longer works fails the boards lookup before the pin.
 * Its error must read as "reconnect" to the parser, not as an unknown failure
 * that is retried and filed as `publish:pinterest:unclassified` (prd, 2026-11-16).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { PinterestBoardsLookupError, pinterestBoardsLookupFailure } from '@/lib/platforms/pinterest/boards';
import { isPinterestAppAccessRefused, parsePlatformError, wasRecognised } from '@/lib/platforms/common/error-parser';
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

  // #3229: each fresh token after a reconnect answers the same 403 code 6410.
  // Reconnecting cannot change an app-access refusal.
  it.each([
    [403, { code: 6410, message: 'Your application does not have access to read pinner data. Your application must be approved for pinner data access.' }],
    [401, { code: 3, message: 'Your application does not have access to this restricted feature: pin_edit' }],
  ])('a %i app-access refusal is not a reconnect', (status, body) => {
    const error = new PinterestBoardsLookupError(status, JSON.stringify(body));
    expect(error.isAuthFailure).toBe(false);
    expect(error.isAppAccessRefused).toBe(true);
    expect(error.message).toContain(body.message);

    const parsed = parsePlatformError(error, 'pinterest');
    expect(wasRecognised(parsed)).toBe(true);
    expect(parsed.actionableAdvice).toContain('reconnecting will not help');
    expect(failureKind('pinterest', parsed)).toBe('access');

    // get_post_context, drafting and the boards route say it in the same words.
    const failure = pinterestBoardsLookupFailure(error);
    expect(failure.reconnect).toBe(false);
    expect(failure.message).toContain(body.message);
    expect(failure.message).toContain('reconnecting will not help');
  });

  it('the publisher\'s own app-access refusal on the pin reads the same way', () => {
    const message = "Pinterest refused Antwork's app access to this account (403): " +
      JSON.stringify({ code: 6410, message: 'Your application does not have access to read pinner data.' });
    expect(isPinterestAppAccessRefused(message)).toBe(true);
    expect(failureKind('pinterest', parsePlatformError(new Error(message), 'pinterest'))).toBe('access');
  });

  it('the publish route keeps it out of the auth error and the health flag, and gives up at once', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8');
    expect(route).toMatch(/const isAuthError =[\s\S]{0,300}!isPinterestAppAccess;/);
    expect(route).toMatch(/\(parsed\.statusCode === 401 && !isPinterestAppAccess\)/);
    expect(route).toMatch(/const isPermanent =[\s\S]{0,300}isPinterestAppAccess/);
  });

  it('a dead token still asks for a reconnect on every surface', () => {
    const failure = pinterestBoardsLookupFailure(new PinterestBoardsLookupError(401, ''));
    expect(failure.reconnect).toBe(true);
    expect(failure.message).toContain('reconnect Pinterest');
  });

  it('a non-auth failure keeps its own status and is not a reconnect', () => {
    const parsed = parsePlatformError(new PinterestBoardsLookupError(500, 'oops'), 'pinterest');
    expect(parsed.statusCode).toBe(500);
    expect(failureKind('pinterest', parsed)).not.toBe('reconnect');
  });
});
