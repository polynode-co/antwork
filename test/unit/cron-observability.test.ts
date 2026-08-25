/**
 * The scheduler tier used to be invisible.
 *
 * Every cron handler returns a response on all paths by design, because the
 * cron contract keys off the status code. So a metrics refresh where every post
 * failed still answered `200 {success: true}`: Cloud Scheduler recorded a
 * success, nothing was thrown, `serverErrorResponse` never fired, and no
 * product event existed either. No cron scope filed an `$exception`, and nothing
 * cron-shaped was in the event taxonomy, so a run that wrote bad values to
 * metrics_history looked like a success.
 *
 * These tests pin the two decisions that close it, and specifically pin them
 * against drifting into the generous direction: PostHog Error Tracking issues
 * feed an automated repair loop, so a per-post exception would file a fresh
 * issue every run and cost review time on platform flakiness we cannot fix.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { EVENTS } from '@/lib/events';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const REFRESH_METRICS = 'src/app/api/cron/refresh-metrics/route.ts';
const DAILY_ROLLUP = 'src/app/api/cron/daily-rollup/route.ts';

describe('cron observability', () => {
  it.each([
    ['refresh-metrics', REFRESH_METRICS],
    ['daily-rollup', DAILY_ROLLUP],
  ])('%s emits a countable outcome on every run', (_label, path) => {
    const src = read(path);
    expect(src).toContain('captureSystemEvent');
    expect(src).toContain('EVENTS.CRON_RUN_COMPLETED');
  });

  it.each([
    ['refresh-metrics', REFRESH_METRICS, 'cron.metrics_refresh.no_progress'],
    ['daily-rollup', DAILY_ROLLUP, 'cron.daily_rollup.no_progress'],
  ])('%s escalates to the exception tier only when a run achieves nothing', (_label, path, scope) => {
    const src = read(path);
    expect(src).toContain(`'${scope}'`);
  });

  it.each([
    ['refresh-metrics', REFRESH_METRICS],
    ['daily-rollup', DAILY_ROLLUP],
  ])('%s keeps the exception scope free of ids and messages', (_label, path) => {
    const src = read(path);
    // A scope built by interpolation files a new issue per occurrence, so
    // nothing ever accumulates. Same rule as the publish fingerprints.
    const scopes = [...src.matchAll(/reportServerError\([\s\S]*?,\s*(['"`])([^'"`]*)\1/g)];
    expect(scopes.length).toBeGreaterThan(0);
    for (const [, , scope] of scopes) {
      expect(scope).toMatch(/^[a-z0-9_.]+$/);
      expect(scope).not.toMatch(/\$\{/);
    }
  });

  it('does not report an exception per failed post', () => {
    const src = read(REFRESH_METRICS);
    // Exactly one escalation, guarded by the no-progress condition. A platform
    // returning 429 is something to count, not something to file.
    expect((src.match(/reportServerError\(/g) ?? []).length).toBe(1);
    expect(src).toMatch(/if \(attempted > 0 && result\.updated === 0\)/);
  });

  it('registers the cron event name centrally rather than interpolating it', () => {
    expect(EVENTS.CRON_RUN_COMPLETED).toBe('cron_run_completed');
    for (const path of [REFRESH_METRICS, DAILY_ROLLUP]) {
      expect(read(path)).not.toMatch(/capture\w*\([^)]*`cron_/);
    }
  });
});

describe('scheduler transport alerting', () => {
  const tf = read('terraform/app/monitoring.tf');

  it('alerts on scheduler attempts that never reached a 2xx', () => {
    expect(tf).toContain('cloudscheduler.googleapis.com/job/attempt_count');
    expect(tf).toContain('response_code_class != \\"2xx\\"');
  });

  it('auto-closes, because a recovered job stops emitting rather than emitting zeros', () => {
    expect(tf).toContain('auto_close');
  });

  it('groups by job so one broken job does not mask another', () => {
    expect(tf).toContain('resource.label.job_id');
  });
});
