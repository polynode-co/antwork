/** 45s, 12m 5s, 3h 20m. Watch time is a duration, not a count. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.round(totalSeconds)
  if (s < 60) return `${s}s`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`
  const rem = s % 60
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`
}
