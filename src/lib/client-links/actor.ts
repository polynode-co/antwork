/**
 * How a client link appears where a person's uid usually goes.
 *
 * A client has no Antwork account, so whatever they do through their link is
 * recorded as `client:<linkId>`: `approval.decidedBy` on a post they approved,
 * `connectedBy` on an account they connected, `actorId` on the picker session
 * between the two. Billing and the allowance still run as the workspace owner,
 * who pays, exactly as for a member.
 *
 * Pure, so the browser, the proxy and the OAuth callbacks can all use it.
 */

export const CLIENT_ACTOR_PREFIX = 'client:'

/** Firestore auto-ids: what a link id is, and nothing that could carry a path. */
const LINK_ID = /^[A-Za-z0-9]{1,40}$/

export function clientActor(linkId: string): string {
  return `${CLIENT_ACTOR_PREFIX}${linkId}`
}

export function isClientActor(actor: unknown): actor is string {
  return typeof actor === 'string' && actor.startsWith(CLIENT_ACTOR_PREFIX)
}

/**
 * Who started a social connect, from its signed OAuth state: the member's
 * uid, or `client:<linkId>` when the connect came from a client link
 * (`resolveConnectPrincipal` put `clientLinkId` in the state it signed).
 * The state's `userId` is the workspace owner in that case.
 */
export function connectActorId(claims: { userId: string; clientLinkId?: unknown }): string {
  const linkId = claims.clientLinkId
  return typeof linkId === 'string' && LINK_ID.test(linkId) ? clientActor(linkId) : claims.userId
}
