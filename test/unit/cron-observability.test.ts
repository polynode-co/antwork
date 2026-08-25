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
 *
 * The countable half now goes to Cloud Logging rather than PostHog — ops data
 * about machines, not product data about users — and is read by the log-based
 * metrics in terraform/app/logging_metrics.tf. The `event` discriminator and
 * the field names are therefore a contract with that Terraform, not free text.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const REFRESH_METRICS = 'src/app/api/cron/refresh-metrics/route.ts';
const DAILY_ROLLUP = 'src/app/api/cron/daily-rollup/route.ts';

describe('cron observability', () => {
  it.each([
    ['refresh-metrics', REFRESH_METRICS],
    ['daily-rollup', DAILY_ROLLUP],
  ])('%s emits a countable outcome on every run', (_label, path) => {
    const src = read(path);
    expect(src).toContain("event: 'cron_run_completed'");
    expect(src).toMatch(/log\.info\(/);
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

  it('keeps cron telemetry out of PostHog', () => {
    // Ops data about machines belongs in Cloud Monitoring; PostHog answers
    // questions about users. The one deliberate crossing is the exception
    // tier below, which feeds the automated repair loop.
    for (const path of [REFRESH_METRICS, DAILY_ROLLUP]) {
      const src = read(path);
      expect(src).not.toContain('captureSystemEvent');
      expect(src).not.toContain('CRON_RUN_COMPLETED');
    }
  });

  it.each([
    ['refresh-metrics', REFRESH_METRICS],
    ['daily-rollup', DAILY_ROLLUP],
  ])('%s carries the fields the log-based metrics extract', (_label, path) => {
    const src = read(path);
    // terraform/app/logging_metrics.tf reads these as jsonPayload.<name>.
    for (const field of ['job:', 'attempted', 'updated', 'failed']) {
      expect(src).toContain(field);
    }
    // failure_rate_pct is computed in-app so the alert needs no PromQL division,
    // and omitted when nothing was due so idle ticks contribute no point.
    expect(src).toContain('failure_rate_pct');
  });
});

describe('outcome alerting', () => {
  const tf = read('terraform/app/monitoring.tf');
  const metrics = read('terraform/app/logging_metrics.tf');

  it('catches a job that stops running, which no threshold condition can', () => {
    // A job that is never invoked emits no failed attempts, so there is nothing
    // for a threshold to count. Absence is the only shape that sees silence.
    expect(tf).toContain('condition_absent');
  });

  it('keeps the absence duration under the API maximum', () => {
    // The API rejects anything above 23h30m: "Durations longer than 23h30m are
    // not supported". 86400s (24h) fails at apply time, not at plan time.
    const absence = tf.slice(tf.indexOf('condition_absent'));
    const duration = /duration\s*=\s*"(\d+)s"/.exec(absence)?.[1];
    expect(Number(duration)).toBeLessThanOrEqual(84600);
  });

  it('does not put an absence policy on the daily job', () => {
    // daily_rollup runs every 24h, so any absence window the API accepts is
    // shorter than its normal spacing and would fire every single day.
    expect(tf).not.toMatch(/metric\.labels\.job\s*=\s*\\"daily_rollup\\"/);
  });

  it('auto-closes, because a recovered job stops emitting rather than emitting zeros', () => {
    expect(tf).toContain('auto_close');
  });

  it('groups by job so one broken job does not mask another', () => {
    expect(tf).toContain('metric.label.job');
  });

  it('labels the metrics by job and nothing else', () => {
    // An id or message as a metric label files a new time series per
    // occurrence — the metric equivalent of a per-request fingerprint.
    const keys = [...metrics.matchAll(/key\s*=\s*"([^"]+)"/g)].map(m => m[1]);
    expect(keys.length).toBeGreaterThan(0);
    expect(new Set(keys)).toEqual(new Set(['job']));
  });

  it('records why the scheduler transport policy was removed', () => {
    // It 404s: the cloudscheduler attempt_count descriptor does not exist in
    // this project. Left in place it would block every future apply.
    expect(tf).toContain('cloudscheduler.googleapis.com/job/attempt_count');
    expect(tf).toContain('REMOVED');
  });
});
