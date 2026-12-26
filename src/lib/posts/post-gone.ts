/** gRPC `NOT_FOUND`, which Firestore answers an `update` of a missing document with. */
const GRPC_NOT_FOUND = 5;

/**
 * Did this write fail because the post itself was deleted?
 *
 * A publish reads the post, then writes to it seconds or minutes later, and its
 * owner can delete it in between. Only that is matched: the error must name
 * this very post, so a missing account or any other Firestore failure is still
 * an error to the caller.
 */
export function isPostGoneError(error: unknown, postId: string): boolean {
  if (!(error instanceof Error) || (error as { code?: unknown }).code !== GRPC_NOT_FOUND) return false;
  return error.message.split(/[\s"']+/).some((word) => word.endsWith(`/documents/posts/${postId}`));
}

/** Waits for a write to the post. False when the post was deleted; any other failure throws. */
export async function savedUnlessDeleted(postId: string, write: Promise<unknown>): Promise<boolean> {
  try {
    await write;
    return true;
  } catch (error) {
    // error-reporting: log-only — a deleted post is the caller's to answer;
    // everything else is rethrown.
    if (!isPostGoneError(error, postId)) throw error;
    return false;
  }
}
