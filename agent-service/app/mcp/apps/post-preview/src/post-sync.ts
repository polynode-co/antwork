// Hands a newer version of a post to the card that is already showing it.
//
// When the model edits a draft, update_post paints a new iframe under the
// original card. That frame shows only a revision note and announces the fresh
// post here; the original card, if it is listening, re-renders in place.
//
// Best effort by construction. Hosts sandbox each iframe, and whether two
// frames of the same app share an origin (and so a BroadcastChannel) is the
// host's call, not ours. Where they don't, nothing is delivered and nothing
// breaks: the revision note carries the new version itself, one click away.

import type { PostPayload } from "../../_shared/post-card";

const CHANNEL = "antwork-post-preview";

let channel: BroadcastChannel | null = null;
try {
  channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(CHANNEL) : null;
} catch {
  // error-reporting: log-only — an opaque-origin sandbox may refuse the channel.
  // That is the expected no-delivery case described above, not a defect.
  channel = null;
}

export function publishPost(post: PostPayload): void {
  try {
    channel?.postMessage({ type: "post-updated", post });
  } catch {
    // error-reporting: log-only — a payload the channel cannot clone only means
    // the earlier card is not refreshed; the note still shows the new version.
  }
}

export function subscribePosts(cb: (post: PostPayload) => void): void {
  if (!channel) return;
  channel.addEventListener("message", (e: MessageEvent) => {
    const msg = e.data as { type?: unknown; post?: unknown } | null;
    if (msg && msg.type === "post-updated" && msg.post && typeof msg.post === "object") {
      cb(msg.post as PostPayload);
    }
  });
}
