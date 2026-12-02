/**
 * Pinterest refusing Antwork's app access to an account (403 `code 6410`,
 * "must be approved for pinner data access") is not a posting limit (#3707).
 * The post's banner read it as `ours`, whose copy said "we hit our posting
 * limit with Pinterest ... It resets daily, so reschedule it or retry later":
 * it blamed a quota and promised that time would fix it. It has its own kind,
 * `access`, and every surface says retrying will not help.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import type { ScheduledPost } from '@/types/database';
import { PinterestBoardsLookupError } from '@/lib/platforms/pinterest/boards';
import { PINTEREST_APP_ACCESS_ADVICE, parsePlatformError, wasRecognised } from '@/lib/platforms/common/error-parser';
import { failureKind, usefulAdvice } from '@/lib/posts/failure-kind';
import { isRecoverableOnOurSide, ourSideFailureKind } from '@/lib/posts/our-side-failure';
import { readPublishOutcome } from '@/lib/posts/publish-outcome';
import { postQuickActions } from '@/components/posts/shared/quick-actions';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

// Pinterest's body as the boards lookup logged it before the pin (prd).
const BODY = JSON.stringify({
  code: 6410,
  message:
    'Your application does not have access to read pinner data. Your application must be approved for pinner data access. ' +
    'To request access, see https://developer.pinterest.com/docs/key-concepts/using-beta-and-restricted-features/',
});

const refused = () => parsePlatformError(new PinterestBoardsLookupError(403, BODY), 'pinterest');

describe('a Pinterest app-access refusal (403, code 6410)', () => {
  it('is its own kind: not a limit, not a reconnect, not a transient failure', () => {
    const parsed = refused();
    expect(parsed.statusCode).toBe(403);
    expect(wasRecognised(parsed)).toBe(true);
    expect(failureKind('pinterest', parsed)).toBe('access');
  });

  it('advises posting on Pinterest directly, and never a retry, a wait or a reconnect', () => {
    const advice = refused().actionableAdvice;
    expect(advice).toBe(PINTEREST_APP_ACCESS_ADVICE);
    expect(advice).toContain("on Antwork's side");
    expect(advice).toContain('reconnecting will not help, and neither will publishing it again');
    expect(advice).toContain('Post this Pin directly on Pinterest');
    expect(advice).not.toMatch(/later|resets|daily|limit (reached|has been)|hit (our|your)/i);
  });

  it('is not retried for the owner: no our-side retry and no reset to wait for', () => {
    const parsed = refused();
    expect(isRecoverableOnOurSide('pinterest', parsed)).toBe(false);
    expect(ourSideFailureKind('pinterest', parsed)).toBeNull();
    // And the publish task gives up on the first attempt (also in pinterest-auth-reconnect.test.ts).
    expect(read('src/app/api/posts/publish/[platform]/route.ts')).toMatch(/const isPermanent =[\s\S]{0,300}isPinterestAppAccess/);
  });

  it('reaches MCP `recentFailures` as that advice, which is what the post stores', () => {
    // `get_recent_failed_posts` returns `platformStatus[platform].actionableAdvice` as `advice`.
    expect(read('agent-service/app/firestore/posts.py')).toMatch(/advice = status\.get\("actionableAdvice"\)/);
    expect(usefulAdvice(refused())).toBe(PINTEREST_APP_ACCESS_ADVICE);
  });

  const failedPost = () => {
    const parsed = refused();
    return {
      id: 'p1',
      status: 'failed',
      platform: 'pinterest',
      platformStatus: { pinterest: { ...parsed, status: 'failed' } },
    } as unknown as ScheduledPost;
  };

  it('offers no Retry on the Posts row, and the publish toast reads the same kind', () => {
    expect(postQuickActions(failedPost())).toEqual(['edit', 'duplicate', 'delete']);
    const outcome = readPublishOutcome(failedPost() as unknown as Record<string, unknown>);
    expect(outcome).toMatchObject({ state: 'failed', kind: 'access', advice: PINTEREST_APP_ACCESS_ADVICE });
  });

  it('has its own banner, without Retry, in both locales', () => {
    const card = read('src/components/posts/details/failure-card.tsx');
    expect(card).toContain("kind === 'access' ? [reschedule, edit]");
    expect(card).toContain("kind === 'access' || !advice ? t(`failure.${kind}.body`");
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`));
      const access = messages.posts.details.failure.access;
      expect(access.title).toContain('{platform}');
      expect(access.body).toContain('{platform}');
      expect(messages.posts.details.failure.ours.body).not.toMatch(/resets daily|cada día|posting limit|límite de publicación/i);
    }
    expect(JSON.parse(read('src/messages/en.json')).posts.details.failure.access.body).toMatch(/retrying won't help/);
    expect(JSON.parse(read('src/messages/es.json')).posts.details.failure.access.body).toMatch(/reintentarlo no lo soluciona/);
  });
});
