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
 * metrics in the infrastructure repo. The `event` discriminator and
 * the field names are therefore a contract with that Terraform, not free text.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { describeInfra, itInfra, readInfra } from '../utils/infra';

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
    // the infrastructure repo reads these as jsonPayload.<name>.
    for (const field of ['job:', 'attempted', 'updated', 'failed']) {
      expect(src).toContain(field);
    }
    // failure_rate_pct is computed in-app so the alert needs no PromQL division,
    // and omitted when nothing was due so idle ticks contribute no point.
    expect(src).toContain('failure_rate_pct');
  });
});

describe('known refusals stay out of the alert inputs', () => {
  itInfra('rates metrics refresh over every attempt, insights refusals included', () => {
    // Threads 403s / Instagram 400s count as faults here, not as permission
    // refusals to leave out.
    const src = read(REFRESH_METRICS);
    expect(src).not.toContain('PERMISSION_PENDING_BUCKETS');
    expect(src).toMatch(/failure_rate_pct: Math\.round\(\(result\.failed \/ attempted\)/);
  });

  itInfra('keeps the publish worker and cron routes out of the latency alert', () => {
    const metrics = readInfra('app/logging_metrics.tf');
    const runtime = readInfra('app/monitoring_runtime.tf');
    const metric = metrics.slice(metrics.indexOf('resource "google_logging_metric" "user_facing_latency"'));
    expect(metric).toContain('NOT httpRequest.requestUrl:\\"/api/posts/publish/\\"');
    expect(metric).toContain('NOT httpRequest.requestUrl:\\"/api/cron/\\"');
    expect(runtime).toContain('google_logging_metric.user_facing_latency.name');
    expect(runtime).not.toContain('run.googleapis.com/request_latencies\\"');
  });
});

describeInfra('outcome alerting', () => {
  const tf = readInfra('app/monitoring.tf');
  const metrics = readInfra('app/logging_metrics.tf');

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

  itInfra('labels the cron metrics by job and nothing else', () => {
    // An id or message as a metric label files a new time series per
    // occurrence — the metric equivalent of a per-request fingerprint. Scoped
    // to the cron block: the publish metrics below add platform/reason, which
    // are equally bounded and checked separately.
    const cronBlock = metrics.slice(0, metrics.indexOf('# --- The publish path'));
    const keys = [...cronBlock.matchAll(/key\s*=\s*"([^"]+)"/g)].map(m => m[1]);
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

/**
 * Cloud Run platform alerting.
 *
 * A different layer from everything above: these metrics are produced by the
 * platform whether or not the application logs anything, so they catch what the
 * app cannot report — a handler that died before it could log, or an OOM kill
 * that took the container with it.
 *
 * The thresholds below are the load-bearing part. Changing one without
 * measuring is how a useful alert becomes noise and stops being read.
 */
describeInfra('cloud run platform alerting', () => {
  const tf = readInfra('app/monitoring_runtime.tf');

  it('watches the response code the platform saw, not one the app reported', () => {
    expect(tf).toContain('run.googleapis.com/request_count');
    expect(tf).toContain('response_code_class = \\"5xx\\"');
  });

  it('sets the 5xx threshold to catch a burst, not a stray error', () => {
    // >10 per 5min separates a burst from an occasional 5xx.
    const block = tf.slice(tf.indexOf('cloud_run_5xx_burst'));
    expect(/threshold_value\s*=\s*10\b/.test(block)).toBe(true);
    expect(/alignment_period\s*=\s*"300s"/.test(block)).toBe(true);
  });

  it('groups every policy, so one unhealthy thing cannot mask another', () => {
    // Service for the platform policies, platform/queue for the publish ones —
    // what matters is that none of them collapse everything into one series.
    //
    // A policy that watches one thing has nothing to keep apart, and is named
    // here with what that thing is. Counting groupings against policies broke the day one of
    // these was added, and a count cannot say which policy is the odd one.
    const singleSubject: Record<string, string> = {
      stripe_webhook_failures: 'one route, /api/stripe/webhook, on one service',
    };
    const policies = [...tf.matchAll(/resource "google_monitoring_alert_policy" "(\w+)"/g)].map((match, i, all) => ({
      name: match[1],
      body: tf.slice(match.index, all[i + 1]?.index ?? tf.length),
    }));
    const grouped = (body: string) => /group_by_fields\s*=\s*\[/.test(body);

    expect(policies.length).toBeGreaterThan(0);
    expect(policies.filter((p) => !grouped(p.body) && !(p.name in singleSubject)).map((p) => p.name)).toEqual([]);
    // An exemption for a policy that groups, or that is gone, is a stale one.
    expect(Object.keys(singleSubject).filter((name) => !policies.some((p) => p.name === name && !grouped(p.body)))).toEqual([]);
  });

  it('auto-closes every policy', () => {
    // A recovered service stops emitting points rather than emitting zeros, so
    // without auto_close the incident stays open forever.
    const closes = tf.match(/auto_close/g) ?? [];
    const policies = tf.match(/resource "google_monitoring_alert_policy"/g) ?? [];
    expect(closes.length).toBe(policies.length);
  });

  itInfra('keeps latency well clear of cold starts and cron runs', () => {
    // Cold starts and the cron routes are slow by nature. A tight threshold
    // here would be pure noise, so this is deliberately a "something is
    // hanging" alert, sustained 15 minutes. In seconds: the alert reads
    // `user_facing_latency`, a log-based metric whose unit is s, not Cloud
    // Run's ms metric.
    const block = tf.slice(tf.indexOf('cloud_run_latency'));
    expect(/threshold_value\s*=\s*5\b/.test(block)).toBe(true);
    expect(/duration\s*=\s*"900s"/.test(block)).toBe(true);
  });

  it('stays prd-only, like the cron policies', () => {
    const gates = tf.match(/count\s*=\s*var\.admin_email == "" \? 0 : 1/g) ?? [];
    const policies = tf.match(/resource "google_monitoring_alert_policy"/g) ?? [];
    expect(gates.length).toBe(policies.length);
  });
});

/**
 * The publish path.
 *
 * Everything else in this file watches infrastructure. This watches the thing
 * the product is for: without it, a platform could fail every publish for
 * days with nothing noticing.
 *
 * Two of these tests guard bugs rather than coverage. The publish route used to
 * write `status: 'failed'` before returning 500-for-retry, so the retry hit the
 * `status !== 'scheduled'` guard and Cloud Tasks stopped — max_attempts = 3
 * bought exactly one real attempt. And three of four permanent failure branches
 * left the doc at `scheduled`, making those posts invisible to a failed-posts
 * query and to the stuck detector alike.
 */
describeInfra('publish path observability', () => {
  const route = read('src/app/api/posts/publish/[platform]/route.ts');
  const health = read('src/app/api/cron/health-check/route.ts');
  const metrics = readInfra('app/logging_metrics.tf');
  const tf = readInfra('app/monitoring_runtime.tf');

  it('gives up only when the error is permanent or attempts are exhausted', () => {
    // The bug: an unconditional `status: 'failed'` in the catch made every
    // retry a no-op.
    expect(route).toContain('const giveUp = isPermanent || outOfAttempts');
    expect(route).toContain('x-cloudtasks-taskretrycount');
  });

  itInfra('keeps its attempt ceiling in step with the Cloud Tasks queue', () => {
    // MAX_TASK_ATTEMPTS must match retry_config.max_attempts, or the route
    // gives up on the wrong attempt.
    const queue = readInfra('app/cloud_tasks.tf');
    const configured = /max_attempts\s*=\s*(\d+)/.exec(queue)?.[1];
    const inCode = /MAX_TASK_ATTEMPTS = (\d+)/.exec(route)?.[1];
    expect(inCode).toBe(configured);
  });

  itInfra('marks every permanent failure on the document, not just the platform', () => {
    // Three branches used to set platformStatus alone, leaving status at
    // 'scheduled' forever. The fourth, the unpaid-account branch, came in
    // 2026-10-08 and marks the document the same way, as does the fifth, the
    // disconnected-account branch (2026-10-13), the sixth, the X daily cap
    // (2026-10-13), the seventh, an account paused above its Free/Pro
    // plan's limit, and the eighth, an account Instagram blocked (2026-11-02), the ninth, a
    // publish interrupted mid-call whose claim outlived every retry (#2924),
    // and the tenth, a YouTube upload held for the shared daily allowance
    // (#3493), which also marks the document while it waits, and the eleventh,
    // a YouTube post whose file is approved on the YouTube page.
    const permanentBranches = route.match(/errorMessage: platformError\.errorMessage,/g) ?? [];
    expect(permanentBranches.length).toBe(11);
  });

  it('reports retryable from the decision, not from the status code', () => {
    // The final attempt still answers 500 because the task really did fail, so
    // keying `retryable` off the status code would report it as recoverable.
    expect(route).toContain('retryable: !giveUp');
  });

  it('emits the outcome line from the same place as the PostHog event', () => {
    // Sharing one function is what stops the `reason` taxonomy drifting apart.
    const capture = route.slice(route.indexOf('async function capturePublishFailure'));
    const body = capture.slice(0, capture.indexOf('\n}'));
    expect(body).toContain("event: 'publish_completed'");
    expect(body).toContain('EVENTS.POST_PUBLISH_FAILED');
  });

  it('records every dispatch that dies, including the ones with no post', () => {
    // The 401 and 404 returns emitted nothing at all, so a task could burn all
    // three attempts in silence. Dispatches did exactly that and appeared in no metric.
    const helper = route.slice(route.indexOf('function captureUnattributableFailure'));
    const body = helper.slice(0, helper.indexOf('\n}'));
    expect(body).toContain("event: 'publish_completed'");
    expect(body).toContain("outcome: 'failed'");
    // No captureServer: there is no post, so no ownerId to attribute it to.
    expect(body).not.toContain('captureServer');

    // Gated on the Cloud Tasks header: the route is reachable on the public
    // hostname, so an ungated 401 log would let a passing scanner feed
    // the publish-failure metric and trip the >3/hour alert.
    expect(route).toContain('if (taskName(request) !== null) {');
    expect(route).toContain("undefined, 'unauthorized'");
    expect(route).toContain("'post_not_found'");
    // The outer catch reported an exception but never the outcome line, which
    // kept the one unanticipated failure class out of the publish-failure metric.
    // `unexpected` was declared for this and had never once been passed, so
    // assert the call, not the union member.
    const outer = route.slice(route.indexOf('} catch (outerError) {'));
    expect(outer).toContain("'unexpected'");
    expect(outer).toContain('captureUnattributableFailure');
  });

  itInfra('dead-letters only when the attempts are actually spent', () => {
    // Cloud Tasks has no dead-letter queue, so this stamp is the only record
    // that a post died in transport. Keying it off `giveUp` instead would mark
    // every permanently-rejected post as a transport failure on attempt one.
    const write = route.slice(route.indexOf('const giveUp = isPermanent || outOfAttempts'));
    const block = write.slice(0, write.indexOf('await capturePublishFailure'));
    expect(block).toContain('outOfAttempts');
    expect(block).toContain('deadLetteredAt');
    expect(/\.\.\.\(outOfAttempts\s*\n?\s*\?/.test(block)).toBe(true);
    expect(block).not.toContain('...(giveUp ? { deadLetteredAt');
    // The task's own identity, and the last trace it existed.
    expect(route).toContain('x-cloudtasks-taskname');
  });

  it('counts only posts that could ever have been published', () => {
    // Pre-migration rows carry `platform: null` and were never enqueued.
    // Counting them pins the metric at a constant floor, so a `> 0` alert
    // would fire on that constant and the live failures it exists to find
    // would be indistinguishable from it.
    expect(health).toContain("where('platform', '!=', null)");

    // The query needs its own composite index, and a Firestore deploy aborts
    // on any index the file does not declare.
    const indexes = JSON.parse(read('firestore.indexes.json'));
    const wanted = ['status', 'platform', 'scheduledFor'];
    const present = indexes.indexes.some(
      (i: { collectionGroup: string; fields: { fieldPath: string }[] }) =>
        i.collectionGroup === 'posts' &&
        JSON.stringify(i.fields.map((f) => f.fieldPath)) === JSON.stringify(wanted),
    );
    expect(present).toBe(true);
  });

  it('alerts on our own code failing, from both surfaces', () => {
    // The $exception tier had no notification path at all: those failures went
    // to PostHog and nowhere else, and PostHog's only error-tracking
    // destination has been disabled since the day it was made. PostHog cannot
    // email one either — template-email is internal and sendEmail is reserved.
    expect(metrics).toContain('server_error_count');
    // Next.js writes this before it contacts PostHog, so the metric survives
    // PostHog being down.
    expect(metrics).toContain('jsonPayload.message=\\"server error\\"');
    // agent-service: the bridge's own predicate, as a field rather than the
    // word "Traceback" inside a message.
    expect(metrics).toContain('jsonPayload.exception=true');

    // `app.` only. The Cloud Trace exporter logs tracebacks of its own, and
    // uvicorn.error carries the high-volume ASGI lines.
    // Escaping guard, because getting this wrong fails silently: the metric
    // would simply match nothing and the alert would never fire. Cloud Logging
    // does NOT unescape `\\` inside a filter string, so the file must hold one
    // escaped backslash (rendering to `^app\\.`) and not two. Verified against
    // prd both ways on 2026-09-02: two backslashes returned zero rows, one
    // matched app.main.
    const scopeLine = metrics.split('\n').find((l) => l.includes('scope=~')) ?? '';
    expect(scopeLine).toContain(String.raw`^app\\.`);
    expect(scopeLine).not.toContain(String.raw`^app\\\\.`);
    const py = read('agent-service/app/logging_config.py');
    expect(py).toContain('entry["exception"] = True');
    expect(py.indexOf('entry["exception"] = True')).toBeGreaterThan(
      py.indexOf('if record.exc_info:'),
    );
  });

  it('treats one server error as news, not a rate to tolerate', () => {
    // A real defect can produce only a few errors an hour, so a `> N per hour`
    // rate would miss it.
    const block = tf.slice(tf.indexOf('resource "google_monitoring_alert_policy" "server_errors"'));
    expect(/threshold_value\s*=\s*0\b/.test(block)).toBe(true);
    // Grouped, so a second broken scope is not masked by an open incident on
    // the first.
    expect(block).toContain('metric.label.scope');
  });

  it('measures posts stuck past their slot', () => {
    // The only signal that covers a task never enqueued, or every attempt
    // failing before the route could mark the post failed.
    expect(health).toContain("where('status', '==', 'scheduled')");
    expect(health).toContain("where('scheduledFor', '<', cutoff)");
    expect(health).toContain('stuck_scheduled');
  });

  it('names the stuck posts, capped, with ids and timing but never their text (#2918)', () => {
    // A count alone leaves nobody able to find the post.
    expect(health).toContain("event: 'stuck_scheduled_posts'")
    expect(health).toContain('stuck_posts:')
    expect(health).toContain('.limit(STUCK_NAMED_MAX)')
    const select = health.slice(health.indexOf('stuck.select('), health.indexOf('.limit(STUCK_NAMED_MAX)'))
    expect(select).not.toContain('content')
  });

  it('omits the stuck count when the probe could not run', () => {
    // "Not measured" must never render as zero, which would read as healthy.
    expect(health).toContain('stuckScheduled !== null');
  });

  it.each([
    ['health-check', 'src/app/api/cron/health-check/route.ts', 'health_check'],
    ['refresh-tokens', 'src/app/api/cron/refresh-tokens/route.ts', 'token_refresh'],
  ])('%s emits a run line so the existing cron metrics pick it up', (_l, path, job) => {
    const src = read(path);
    expect(src).toContain("event: 'cron_run_completed'");
    expect(src).toContain(`job: '${job}'`);
  });

  it.each([
    ['health-check', 'src/app/api/cron/health-check/route.ts'],
    ['refresh-tokens', 'src/app/api/cron/refresh-tokens/route.ts'],
  ])('%s does not report user connection state as job failure', (_l, path) => {
    // `attempted`/`updated`/`failed`/`failure_rate_pct` are what
    // the cron failure-rate and dead-run metrics filter on, and they mean "the
    // job could not do its work". For these two jobs the equivalent numbers
    // mean a user's OAuth connection expired — normal background state.
    //
    // A product with abandoned trial accounts always holds expired ones.
    // Emitting those four would breach a failure-rate threshold every day and
    // trip the dead-run alert whenever nothing was refreshable.
    const src = read(path);
    const start = src.indexOf("event: 'cron_run_completed'");
    const body = src.slice(start, src.indexOf('});', start));
    // Match the key itself, not a substring — `reconnect_failed` legitimately
    // contains `failed`.
    for (const field of ['attempted', 'updated', 'failed', 'failure_rate_pct']) {
      expect(body).not.toMatch(new RegExp(`(^|[\\s{,])${field}\\s*:`, 'm'));
    }
  });

  itInfra('labels the publish metric by platform and reason only', () => {
    const block = metrics.slice(metrics.indexOf('publish_failure_count'));
    const keys = [...block.matchAll(/key\s*=\s*"([^"]+)"/g)].map(m => m[1]);
    expect(new Set(keys.slice(0, 2))).toEqual(new Set(['platform', 'reason']));
    // A post id as a label would file a new time series per post.
    expect(keys).not.toContain('postId');
  });

  it('treats any stuck post as worth knowing about', () => {
    const block = tf.slice(tf.indexOf('stuck_scheduled_posts'));
    expect(/threshold_value\s*=\s*0\b/.test(block)).toBe(true);
  });

  it('watches the Cloud Tasks layer beneath the route', () => {
    expect(tf).toContain('cloudtasks.googleapis.com/queue/task_attempt_count');
    expect(tf).toContain('response_code != \\"ok\\"');
  });
});

/**
 * Product alerting.
 *
 * The GCP policies answer "is the machine healthy". These answer "did a person
 * just fail to use the product", for the two cases GCP is structurally blind to:
 * both return HTTP 200, and one never touches our servers at all.
 *
 * The load-bearing decision here is what is NOT alerted. An "activity stopped"
 * alert on a low-volume event fires constantly and trains you to ignore the
 * channel, so absence-of-good is deliberately excluded.
 */
describeInfra('posthog product alerting', () => {
  const tf = readInfra('app/posthog.tf');

  it('alerts on a bad thing appearing, never on a good thing stopping', () => {
    // Only upper thresholds. A lower threshold would be an absence alert, and
    // on a low-volume event it would fire most weeks.
    expect(tf).toContain('threshold_upper');
    expect(tf).not.toContain('threshold_lower');
  });

  it('covers the failures no GCP policy can see', () => {
    // A failed sign-in is a 200 to Cloud Run; a client flow failure never
    // reaches our servers at all. The event names now live in the PostHog
    // insights rather than here, so assert on the alerts this file owns.
    expect(tf).toMatch(/resource "posthog_alert" "sign_in_failures"/);
    expect(tf).toMatch(/resource "posthog_alert" "client_flow_failures"/);
  });

  it('does not duplicate publish failures already covered in GCP', () => {
    // the failure metric in the infrastructure repo breaks down by platform and
    // evaluates hourly; a daily PostHog copy would be strictly worse. Matches
    // the query series, not the comment that explains the omission.
    expect(tf).not.toMatch(/event\s*=\s*"post_publish_failed"/);
  });

  it('stays prd-only, like every other alert in this repo', () => {
    const gates = tf.match(/count\s*=\s*var\.posthog_alert_user_id == 0 \? 0 : 1/g) ?? [];
    const blocks = tf.match(/(resource|data) "posthog_(insight|alert)"/g) ?? [];
    expect(gates.length).toBe(blocks.length);
    expect(blocks.length).toBeGreaterThan(0);
  });

  it('pins each alert to the project this module owns', () => {
    // Without an explicit project_id these land in whatever the provider
    // defaults to, which in dev is the wrong project.
    const projectIds = tf.match(/project_id\s*=\s*posthog_project\.this\.id/g) ?? [];
    const blocks = tf.match(/(resource|data) "posthog_(insight|alert)"/g) ?? [];
    expect(projectIds.length).toBe(blocks.length);
  });

  it('does not try to manage insights, which the provider cannot converge', () => {
    // posthog_insight loses the query on read: a TrendsQuery comes back as
    // {"kind":"InsightVizNode"} with source stripped, so every apply reports an
    // inconsistent result and every plan wants to recreate. Confirmed on
    // provider 1.0.15 and 1.0.17 by importing a live insight and reading state.
    expect(tf).not.toMatch(/resource "posthog_insight"/);
    expect(tf).toMatch(/data "posthog_insight"/);
  });

  it('looks insights up by short_id rather than hardcoding numeric ids', () => {
    // A renamed or deleted insight then fails the plan loudly, instead of
    // leaving an alert pointed at nothing.
    const shortIds = tf.match(/short_id\s*=\s*"[A-Za-z0-9]+"/g) ?? [];
    expect(shortIds.length).toBe(2);
    expect(tf).toMatch(/insight\s*=\s*data\.posthog_insight\./);
  });
});

/**
 * The last_active_at transformation.
 *
 * Its nine-event allowlist is the definition of "this person did something
 * deliberate", and it exists in three places: this transformation, its twin in
 * the dev PostHog project, and the description of the `person_activity`
 * warehouse view. Terraform can only keep one of the three honest, so these
 * tests pin the part that is checkable.
 */
describeInfra('posthog last_active_at transformation', () => {
  const tf = readInfra('app/posthog_pipeline.tf');

  itInfra('is adopted by import, never recreated', () => {
    // It runs live in the ingestion pipeline. A replace would stop stamping
    // last_active_at for the length of the gap, and nothing would report it.
    const prd = readInfra('prd/main.tf');
    expect(prd).toMatch(/import \{[\s\S]*?posthog_hog_function\.stamp_last_active_at/);
  });

  it('carries the full allowlist', () => {
    for (const event of [
      'sign_up', 'sign_in_completed', 'mcp_consent_decided', 'social_account_connected',
      'post_created', 'post_published', 'subscription_started', 'ai_client_connected',
      'mcp_tool_invoked', '$mcp_tool_call',
    ]) {
      expect(tf).toContain(`"${event}"`);
    }
  });

  it('excludes mcp_session_started', () => {
    // It fires on the MCP initialize handshake with a 30-minute dedupe, so it
    // tracks a client process connecting rather than a person doing anything.
    // Counted as activity, a client that reconnects often would read as a
    // highly active person with no real actions at all.
    //
    // Scoped to the allowlist: the description legitimately names the event
    // while explaining why it is excluded.
    const allowlist = tf.slice(tf.indexOf('last_active_events'), tf.indexOf(']', tf.indexOf('last_active_events')));
    expect(allowlist).not.toContain('mcp_session_started');
    expect(allowlist).toContain('$mcp_tool_call');
  });

  it('trims the hog source', () => {
    // PostHog stores it without a trailing newline and a heredoc adds one.
    // Without trimspace every plan shows a phantom diff on a live resource.
    expect(tf).toMatch(/hog\s*=\s*trimspace\(/);
  });

  it('merges into $set rather than replacing it', () => {
    // social_account_connected already carries $set.social_count; clobbering
    // the object would silently drop it.
    expect(tf).toContain('returnEvent.properties.$set ?? {}');
  });
});

/**
 * Synthetic uptime checks.
 *
 * Every other policy in this repo reads a metric Cloud Run produces, so all of
 * them need Cloud Run to be running AND reporting. If DNS, the TLS certificate,
 * the load balancer or the serverless NEG breaks, no request reaches Cloud Run
 * at all — zero 5xx, zero latency samples, zero log lines — and every internal
 * policy reads that as a quiet day.
 *
 * These probe from outside, which is the only way to tell an outage from a
 * quiet Tuesday.
 */
describeInfra('uptime checks', () => {
  const tf = readInfra('app/monitoring_uptime.tf');

  itInfra('probes the public hostnames, not the Cloud Run URLs', () => {
    // The app's ingress is INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER, so
    // https://antwork.io is the only route in — one probe covers DNS, cert, LB,
    // NEG and the app. The *.run.app URL is unreachable externally by design.
    expect(tf).toContain('var.app_url');
    expect(tf).toContain('local.agent_public_url');
    expect(tf).not.toContain('run.app');
  });

  it('validates TLS, so a failed cert renewal is caught', () => {
    // Certificate Manager renews automatically, but a renewal that fails leaves
    // the cert in FAILED and nothing else in this project reports it.
    const sslChecks = tf.match(/validate_ssl\s*=\s*true/g) ?? [];
    expect(sslChecks.length).toBe(2);
  });

  it('asserts on the health body, not just the status code', () => {
    // A process answering 200 with a broken body is exactly what a bare status
    // check misses. jsonencode because MATCHES_JSON_PATH parses the content as
    // a JSON value and rejects a bare string.
    expect(tf).toContain('MATCHES_JSON_PATH');
    expect(tf).toContain('jsonencode("ok")');
  });

  it('requires more than one location to fail before alerting', () => {
    // Checks run from several geographic probes and any one can blip on its own
    // network path. Counting failures separates that from a real outage.
    expect(tf).toContain('REDUCE_COUNT_FALSE');
    const block = tf.slice(tf.indexOf('uptime_failing'));
    expect(/threshold_value\s*=\s*1\b/.test(block)).toBe(true);
  });

  itInfra('keeps one definition of the agent public URL', () => {
    // It used to be the same ternary inline in three places; a domain change
    // could half-land.
    const agent = readInfra('app/agent_service.tf');
    const run = readInfra('app/run.tf');
    expect((agent.match(/api\.antwork\.io"/g) ?? []).length).toBe(1);
    expect(run).not.toContain('https://api.antwork.io');
  });

  it('stays prd-only', () => {
    const gates = tf.match(/count\s*=\s*var\.admin_email == "" \? 0 : 1/g) ?? [];
    const resources = tf.match(/resource "google_monitoring_/g) ?? [];
    expect(gates.length).toBe(resources.length);
  });
});
