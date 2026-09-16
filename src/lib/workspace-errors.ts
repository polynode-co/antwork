/**
 * Refusal codes returned by the workspace API, shared by the route that emits
 * them and the client service that reads them.
 *
 * These are deliberately plain strings rather than a thrown Error subclass: a
 * custom class thrown in one Next chunk and caught in another fails
 * `instanceof` in a production bundle, so the branch silently never runs.
 */

/** The account's only workspace. Refused, because deleting it strands the user. */
export const LAST_WORKSPACE = 'last_workspace'
