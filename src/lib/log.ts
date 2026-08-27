/**
 * Structured logging for Cloud Logging.
 *
 * Two facts about this deployment shape everything here, both verified against
 * prd logs:
 *
 *   1. `console.log` from inside a request handler NEVER reaches Cloud Logging.
 *      Four known log-only strings from this repo returned zero hits each; the
 *      only thing on `run.googleapis.com/stdout`, in dev and prd, is the
 *      Next.js startup banner. `console.error` lines from the same routes
 *      landed in `run.googleapis.com/stderr` on every check. So the whole
 *      "log line" tier in CLAUDE.md is, today, a no-op for `console.log`.
 *
 *   2. Cloud Run assigns stderr the ERROR severity by default, but a JSON line
 *      carrying an explicit `severity` field overrides that. So writing an INFO
 *      line to stderr is correct, not a hack: it is ingested as INFO.
 *
 * Hence: JSON on stderr, always with `severity`.
 *
 * `process.stderr.write` rather than `console.error` on purpose. Next patches
 * `console`, and a prefix prepended to the line would break JSON parsing and
 * silently turn a structured entry back into an opaque string — the failure
 * would look exactly like success until someone queried a field.
 *
 * Fields become queryable as `jsonPayload.<name>` and can back a log-based
 * metric with no further code. That is why the naming rule from
 * `api-error.ts` applies here too: keep `job` and `scope` stable and dotted,
 * and never interpolate an id into one. Ids belong in the payload, where
 * cardinality is free; a metric label built from one files a new time series
 * per occurrence.
 */

type Severity = 'DEBUG' | 'INFO' | 'NOTICE' | 'WARNING' | 'ERROR' | 'CRITICAL';

export interface LogFields {
  /** Stable job identifier for scheduled work, e.g. `metrics_refresh`. */
  job?: string;
  /** Dotted scope, matching the PostHog convention in `api-error.ts`. */
  scope?: string;
  /** Discriminator for log-based metric filters, e.g. `cron_run_completed`. */
  event?: string;
  [key: string]: unknown;
}

/**
 * Raw stderr where it exists, `console.error` where it does not.
 *
 * This module is reachable from the EDGE bundle: `instrumentation.ts` calls
 * `onRequestError`, which imports `server-error-reporting`, which imports this.
 * A dynamic `import()` defers execution but not bundling, so the edge build
 * still contains this code and a bare `process.stderr` there is both a compile
 * warning on every request and a crash if it ever runs.
 *
 * Reached through `globalThis` so the bundler's Node-API scan does not attribute
 * it — the same reason `instrumentation.ts` keeps its process handlers in a
 * separate module. A runtime guard alone silences execution, not the warning.
 */
function emit(line: string): void {
  // Resolved per call, not captured at module load: something may patch
  // `process.stderr.write` after this module is first imported, and a captured
  // reference would silently bypass it.
  const proc = (globalThis as { process?: { stderr?: { write?: (s: string) => void } } }).process;
  const stderr = proc?.stderr;
  if (typeof stderr?.write === 'function') {
    stderr.write(line);
    return;
  }
  // `console.error` is the fallback, never the default: Next patches `console`,
  // and a prefix prepended to the line would break JSON parsing and silently
  // turn a structured entry back into an opaque string. The edge runtime offers
  // no alternative, and carries none of the cron or job logging these fields
  // exist for.
  console.error(line.trimEnd());
}

function write(severity: Severity, message: string, fields?: LogFields): void {
  try {
    const entry = {
      severity,
      message,
      app_env: process.env.NEXT_PUBLIC_ENV ?? 'unknown',
      ...fields,
    };
    emit(`${JSON.stringify(entry)}\n`);
  } catch {
    // error-reporting: log-only — logging cannot report its own failure without
    // recursing. A circular or non-serialisable field is the only realistic
    // cause, and losing that one line must not take down the caller.
    emit(`${severity} ${message} <unserialisable fields>\n`);
  }
}

export const log = {
  info: (message: string, fields?: LogFields) => write('INFO', message, fields),
  warn: (message: string, fields?: LogFields) => write('WARNING', message, fields),
  error: (message: string, fields?: LogFields) => write('ERROR', message, fields),
};
