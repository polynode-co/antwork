/**
 * Bluesky post identifiers, with no server dependencies: `url-constructor`
 * imports this, and client components import that.
 */

export interface StrongRef {
  uri: string;
  cid: string;
}

/** `at://did:plc:x/app.bsky.feed.post/3k...` → its parts. */
export function parseAtUri(uri: string): { repo: string; collection: string; rkey: string } | null {
  const match = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)$/.exec(uri);
  return match ? { repo: match[1], collection: match[2], rkey: match[3] } : null;
}

/**
 * What we store as the platform post id: `<at-uri>|<cid>`.
 *
 * Both halves, because a reply or quote needs the strong ref and the delete
 * needs the rkey; one string, because every other platform stores one id and
 * `platformStatus[platform].postId` is a string everywhere it is read.
 */
export function encodePostId(ref: StrongRef): string {
  return `${ref.uri}|${ref.cid}`;
}

export function decodePostId(postId: string): { uri: string; cid?: string } {
  const [uri, cid] = postId.split('|');
  return { uri, cid: cid || undefined };
}

export function postWebUrl(handle: string | undefined, uri: string): string | null {
  const parsed = parseAtUri(uri);
  if (!parsed) return null;
  return `https://bsky.app/profile/${handle || parsed.repo}/post/${parsed.rkey}`;
}
