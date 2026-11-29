/**
 * What a Google API refusal says was wrong, kept whole.
 *
 * Google answers a refusal with a JSON body whose useful part is not the
 * sentence: `error.errors[].reason` / `location` / `domain` (and, on newer
 * APIs, `error.details[].fieldViolations[].field`) name what was refused. The
 * publishers used to put the whole pretty-printed body in the error message,
 * which the post clips at 200 characters and `post_publish_failed` at 160, so
 * a YouTube "Request contains an invalid argument." kept `"domain": "yout` and
 * nothing that named the field (#3611).
 *
 * `googleErrorSummary` turns the body into one short line with those parts
 * FIRST, so any clip keeps them; `googleErrorFields` reads them back from a
 * message, for the advice and the analytics event.
 */

export interface GoogleErrorFields {
  /** Google's sentence: "Request contains an invalid argument." */
  message?: string;
  /** `errors[].reason`, e.g. `invalidTitle`, `uploadLimitExceeded`. */
  reason?: string;
  /** `errors[].location` or a field violation's `field`, e.g. `snippet.title`. */
  location?: string;
  /** `errors[].domain`, e.g. `youtube.video`. */
  domain?: string;
  /** `error.status`, e.g. `INVALID_ARGUMENT`. */
  status?: string;
}

const KEYS = ['reason', 'location', 'domain', 'status'] as const;

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** The fields of a Google error body, or null when it is not one. */
export function readGoogleErrorBody(body: string): GoogleErrorFields | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    // error-reporting: log-only — a body that is not JSON is not a Google error body; the caller keeps the text
    return null;
  }
  const error = (parsed as { error?: unknown } | null)?.error;
  if (!error || typeof error !== 'object') return null;
  const e = error as { message?: unknown; errors?: unknown; details?: unknown; status?: unknown };
  const first = Array.isArray(e.errors) ? (e.errors.find((x) => x && typeof x === 'object') as Record<string, unknown> | undefined) : undefined;
  let violation: string | undefined;
  if (Array.isArray(e.details)) {
    for (const detail of e.details) {
      const violations = (detail as { fieldViolations?: unknown } | null)?.fieldViolations;
      if (Array.isArray(violations)) violation ??= str((violations[0] as { field?: unknown } | undefined)?.field);
    }
  }
  const fields: GoogleErrorFields = {
    message: str(e.message) ?? str(first?.message),
    reason: str(first?.reason),
    location: str(first?.location) ?? violation,
    domain: str(first?.domain),
    status: str(e.status),
  };
  return Object.values(fields).some(Boolean) ? fields : null;
}

/**
 * A Google error body as one line, the refused field first:
 * `[google reason=invalidTitle; location=snippet.title; domain=youtube.video] The request …`.
 * A body that is not a Google error comes back as it was.
 */
export function googleErrorSummary(body: string): string {
  const fields = readGoogleErrorBody(body);
  if (!fields) return body;
  const parts = KEYS
    .filter((key) => fields[key])
    .map((key) => `${key}=${fields[key]!.replace(/[;\]\s]+/g, '_')}`);
  const head = parts.length ? `[google ${parts.join('; ')}]` : '';
  return [head, fields.message ?? ''].filter(Boolean).join(' ');
}

const SUMMARY = /\[google ([^\]]*)\]/;

/**
 * The refused field, read back from an error message: the summary's bracket,
 * or a raw Google body still embedded in it (an older message, or a
 * publisher that never summarised). Null when neither is there.
 */
export function googleErrorFields(errorMessage: string): GoogleErrorFields | null {
  const match = SUMMARY.exec(errorMessage);
  if (match) {
    const fields: GoogleErrorFields = {};
    for (const part of match[1].split('; ')) {
      const eq = part.indexOf('=');
      const key = part.slice(0, eq) as (typeof KEYS)[number];
      if (eq > 0 && KEYS.includes(key)) fields[key] = part.slice(eq + 1);
    }
    const rest = errorMessage.slice(match.index + match[0].length).trim();
    if (rest) fields.message = rest;
    return fields;
  }
  const start = errorMessage.indexOf('{');
  return start >= 0 ? readGoogleErrorBody(errorMessage.slice(start)) : null;
}

/** The refused field as `post_publish_failed` properties; null where Google named none. */
export function googleErrorEventFields(errorMessage: string): {
  platform_error_reason: string | null;
  platform_error_location: string | null;
  platform_error_domain: string | null;
} {
  const fields = googleErrorFields(errorMessage);
  return {
    platform_error_reason: fields?.reason ?? null,
    platform_error_location: fields?.location ?? null,
    platform_error_domain: fields?.domain ?? null,
  };
}
