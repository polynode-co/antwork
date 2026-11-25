/**
 * What the Media page reads from `DELETE /api/workspace/:id/media`.
 *
 * A 404 means the library record is already gone, which is what the person
 * asked for, so it counts as deleted. A second press of Delete while the first
 * was still running asked again for files that request had just removed; the
 * 404 failed the whole batch with a delete error (#3312).
 */
export type MediaDeleteOutcome = 'deleted' | 'in_use' | 'failed'

export function mediaDeleteOutcome(status: number): MediaDeleteOutcome {
  if (status === 409) return 'in_use'
  if (status === 404 || (status >= 200 && status < 300)) return 'deleted'
  return 'failed'
}
