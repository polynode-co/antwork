/**
 * Media storage as people read it: "0.3 of 10 GB". Browser-safe, shared by
 * `/billing`, the media page and the refusals (`storage-limit.ts`).
 *
 * A GB here is 1024³ bytes, the unit `formatUploadCap` already uses for the
 * 1 GB upload cap, so "1 GB" means the same number everywhere it is printed.
 */

export const BYTES_PER_GB = 1024 ** 3;

export function gbToBytes(gb: number): number {
  return gb * BYTES_PER_GB;
}

/**
 * `bytes` in GB with one decimal (`0.3`, `12.5`), whole from 100 up (`100`).
 * Anything stored never reads as `0`: below 0.05 GB it is `0.01` or more, so
 * a library with a few images does not look empty.
 */
export function formatStorageGb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0';
  const gb = bytes / BYTES_PER_GB;
  if (gb >= 100) return String(Math.round(gb));
  const tenths = Math.round(gb * 10) / 10;
  if (tenths > 0) return Number.isInteger(tenths) ? String(tenths) : tenths.toFixed(1);
  return String(Math.max(0.01, Math.round(gb * 100) / 100));
}
