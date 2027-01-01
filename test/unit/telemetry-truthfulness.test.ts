/**
 * Three events that were lying, each in a different direction.
 *
 * Found by reading production events rather than by a failing test,
 * which is the point: every one of these was green, shipped, and wrong.
 *
 *   ai_connect_stalled       fired when nothing had stalled, even seconds
 *                            AFTER the user connected
 *   post_publish_failed      fired twice per failure, because a Cloud Tasks
 *                            retry re-reported a post its own earlier attempt
 *                            had marked failed
 *   token expiry             fired never, while live connections sat dead
 *
 * Source-text assertions, because the defects are in wiring and ordering rather
 * than in a function's return value — the same reason `social-connect-coverage`
 * and `post-scheduled-coverage` are written this way.
 */

import fs from 'fs';
import path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

const PANEL = read('src/components/onboarding/install-panel.tsx');
const PUBLISH = read('src/app/api/posts/publish/[platform]/route.ts');
const CRON = read('src/app/api/cron/refresh-tokens/route.ts');
const REFRESH_SERVICE = read('src/lib/services/token-refresh-service.ts');
const TOKEN_EXPIRED = read('src/lib/socials/token-expired-event.ts');
const EVENTS_FILE = read('src/lib/events.ts');

describe('ai_connect_stalled only fires when nothing arrived', () => {
  it('accepts any client registered after the attempt began', () => {
    // The check that was missing. Name matching could not stand in for it: the
    // panel lists "Claude" and "Claude Code" separately, while the OAuth client
    // registers whatever string it sends, so tapping one and installing the
    // other read as a stall on a connection that had plainly succeeded.
    const guard = PANEL.slice(
      PANEL.indexOf('const live = await fetchClientsOnce()'),
      PANEL.indexOf('activation.aiConnectStalled('),
    );
    expect(guard).toContain('createdAt');
    expect(guard).toMatch(/>=\s*since/);
  });

  it('still reports a stall when the only client predates the attempt', () => {
    // The case the newer-than-attempt check must not swallow: someone with
    // Claude already connected who tries ChatGPT and gives up HAS stalled.
    // Both the timestamp comparison and the client-id match have to survive.
    const guard = PANEL.slice(
      PANEL.indexOf('const live = await fetchClientsOnce()'),
      PANEL.indexOf('activation.aiConnectStalled('),
    );
    expect(guard).toContain('matchMcpClient');
  });

  it('carries createdAt through to the client type', () => {
    // The API had always sent it; the interface dropped it, which is why the
    // check could not be written before.
    const iface = PANEL.slice(
      PANEL.indexOf('export interface ConnectedClient'),
      PANEL.indexOf('}', PANEL.indexOf('export interface ConnectedClient')),
    );
    expect(iface).toContain('createdAt');
  });

  it('waits longer than the handoffs that actually completed', () => {
    // A real handoff can take over a minute and a half from tapping install to
    // the client registering, so a 90s deadline can catch one mid-consent.
    const match = PANEL.match(/const STALL_AFTER_MS = ([\d_]+)/);
    expect(match).not.toBeNull();
    expect(Number(match![1].replace(/_/g, ''))).toBeGreaterThanOrEqual(120_000);
  });
});

describe('post_publish_failed counts each failure once', () => {
  it('reports already_failed only on the first delivery attempt', () => {
    // Cloud Tasks retries seconds later, by which point our own earlier attempt
    // has marked the post failed and already reported why, so each failure
    // arrived as a pair seconds apart.
    const branch = PUBLISH.slice(PUBLISH.indexOf("if (post.status === 'failed'"));
    expect(branch.slice(0, branch.indexOf('}'))).toContain('taskRetryCount(request) === 0');
  });

  it('keeps reporting a post that was already failed before any dispatch', () => {
    // The case the branch exists for — a post that reaches its slot already
    // marked failed used to die in total silence. Retry count 0 is exactly it.
    expect(PUBLISH).toContain("capturePublishFailure(post, platform, postId, 'already_failed'");
  });
});

describe('a connection dying is counted', () => {
  it('emits one event per connection that died, not one per nightly retry', () => {
    // Recorded where the account changes state. In the cron's loop it counted
    // the same dead account again every night (`instagram-token-revoked.test.ts`
    // runs two nights).
    expect(REFRESH_SERVICE).toContain('await recordTokenExpired(account, errorMessage)');
    expect(TOKEN_EXPIRED).toContain('EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRED');
    expect(TOKEN_EXPIRED).toContain('account.ownerId');
    expect(TOKEN_EXPIRED).toContain('platform: account.platform');
    expect(CRON).not.toContain('EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRED');
  });

  it('attributes to a person, which the aggregate could not', () => {
    // An aggregate `tokens_failed` count has no owner, which is why it changed
    // nothing. The service now carries ownerId out of the refresh loop.
    expect(REFRESH_SERVICE).toContain('ownerId: account.ownerId');
    expect(REFRESH_SERVICE).toMatch(/results:\s*Array<\{[^}]*ownerId: string/);
  });

  it('is a product event, not an exception', () => {
    // AGENTS.md's tier table lists "token expired" under product events. There
    // is no line of our code to change when a user revokes access in LinkedIn's
    // settings, so filing an $exception would feed the repair loop with noise.
    expect(CRON).not.toContain('reportServerError(new Error');
    expect(EVENTS_FILE).toContain("SOCIAL_ACCOUNT_TOKEN_EXPIRED: 'social_account_token_expired'");
  });

  it('leaves the cron counters unnamed for the alerting metrics', () => {
    // Deliberate and load-bearing: `attempted`/`updated`/`failed` are what
    // the cron dead-run and failure-rate metrics filter on, and a user revoking the
    // app is not this job failing. The product event is the right home, and
    // adding these names alongside it would trip the alert every night.
    const completed = CRON.slice(CRON.indexOf("event: 'cron_run_completed'"));
    const body = completed.slice(0, completed.indexOf('});'));
    for (const forbidden of ['attempted', 'updated', 'failed', 'failure_rate_pct']) {
      // Word-boundary, or `tokens_failed` reads as the forbidden `failed`. The
      // prefixed names are the whole point: they carry the numbers without
      // claiming to be job health.
      const bare = new RegExp(`(^|[^A-Za-z0-9_])${forbidden}\\s*:`, 'm');
      expect([forbidden, bare.test(body)]).toEqual([forbidden, false]);
    }
  });
});
