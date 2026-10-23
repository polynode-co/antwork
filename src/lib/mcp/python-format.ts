/**
 * Values formatted the way the agent's Python formats them, for the internal
 * routes whose answers MCP passes to the model unchanged. A tool result that
 * moved from Python to one of these routes must read byte for byte as it did.
 */

/**
 * Python's `datetime.isoformat()` for a Firestore time (the agent's
 * `_timestamp_to_iso`): `2026-10-20T10:00:00+00:00`, microseconds only when
 * there are some. A string passes through as Python's `str()` would; null and
 * undefined are null.
 */
export function pythonIsoformat(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  let date: Date | null = null;
  let micros = 0;
  if (value instanceof Date) {
    date = value;
    micros = value.getUTCMilliseconds() * 1000;
  } else if (typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function') {
    const ts = value as { toDate(): Date; nanoseconds?: number };
    date = ts.toDate();
    micros = typeof ts.nanoseconds === 'number' ? Math.floor(ts.nanoseconds / 1000) : date.getUTCMilliseconds() * 1000;
  }
  if (!date || Number.isNaN(date.getTime())) return String(value);
  const base = date.toISOString().slice(0, 19);
  const fraction = micros ? `.${String(micros).padStart(6, '0')}` : '';
  return `${base}${fraction}+00:00`;
}

/** Python's `dict.get(key, default)`: the default only when the key is absent. */
export function pyGet(data: Record<string, unknown>, key: string, fallback: unknown): unknown {
  return key in data ? data[key] : fallback;
}
