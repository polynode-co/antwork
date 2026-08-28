/**
 * Avatar initials for a connected account, tolerant of a document with no name.
 *
 * `name.length` on an undefined `accountName` threw and took the WHOLE
 * connections page down — one malformed row, rendered inside a `.map`, and the
 * route error boundary swallowed every other account with it.
 *
 * The document that caused it came from a real defect (a Facebook batch parked
 * as a `{ accountType: 'page' }` stub with no name, no id and no tokens), fixed
 * at the source. This is the second line: these names come from OAuth
 * providers, so a missing one is always going to be possible, and a table
 * should not be one bad document away from an unusable page.
 */
export function accountInitials(name?: string | null): string {
  const label = (name ?? '').trim();
  if (!label) return '?';
  if (label.length <= 2) return label.toUpperCase();
  return label.substring(0, 1).toUpperCase();
}
