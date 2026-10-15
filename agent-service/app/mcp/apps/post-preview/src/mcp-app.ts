// Antwork post-preview MCP App. Renders a post (the platform's own view, a
// status line, Add media / Schedule / Publish now) using the shared post-card
// module, so the same UI shows up in the calendar's detail page.
//
// Three shapes of result arrive here, because the host paints a fresh iframe
// for every create_post / update_post / get_post call:
//
//   - one post: the card.
//   - `variants` (create_post with alternatives): ONE card with a version
//     switcher, instead of a card per version.
//   - `display: "revision"` (update_post from the model): a one-line note. The
//     post's card is already higher up the chat; this frame hands it the new
//     version (see post-sync) rather than stacking a second full card.

import "../../_shared/design-tokens.css";
import "./post-preview.css";
import { connect, onToolResult } from "../../_shared/ui-bridge";
import { mountPostCard, extractPost, type PostCardController, type PostPayload } from "../../_shared/post-card";
import { publishPost, subscribePosts } from "./post-sync";
import { mountRevisionNote } from "./revision-note";
import { mountVariantSwitcher, readVariants } from "./variant-switcher";

let controller: PostCardController | null = null;
let currentId: string | null = null;
let onRemoteUpdate: ((post: PostPayload) => void) | null = null;

function postIdOf(p: PostPayload): string | null {
  return p.id || p.postId || null;
}

// A newer version of a post shown here, announced by a revision note further
// down the chat. Ignored unless it is the post this card is showing.
subscribePosts((post) => {
  if (onRemoteUpdate) onRemoteUpdate(post);
  else if (controller && currentId && postIdOf(post) === currentId) controller.update(post);
});

onToolResult((raw) => {
  const data = extractPost(raw);
  const loading = document.getElementById("loading")!;
  const wrapper = document.getElementById("wrapper")!;
  if (!data) {
    loading.innerHTML = "No post data received.";
    return;
  }
  if (!data.id && !data.postId && !data.text && (!data.platforms || data.platforms.length === 0)) {
    loading.innerHTML = "Empty post payload.";
    return;
  }
  loading.style.display = "none";
  wrapper.style.display = "block";

  const extra = data as PostPayload & { display?: unknown; variants?: unknown; updatedFields?: unknown };

  if (extra.display === "revision") {
    document.body.classList.add("is-revision");
    publishPost(data);
    if (!controller) {
      controller = mountRevisionNote(wrapper, data, extra.updatedFields, () => {
        document.body.classList.remove("is-revision");
      });
    } else {
      controller.update(data);
    }
    return;
  }

  const variants = readVariants(extra.variants);
  if (variants.length > 1 && !controller) {
    const switcher = mountVariantSwitcher(wrapper, variants);
    controller = switcher;
    onRemoteUpdate = switcher.receive;
    return;
  }

  currentId = postIdOf(data);
  if (controller) {
    controller.update(data);
  } else {
    controller = mountPostCard(wrapper, data, { editable: true });
  }
});

connect({ appInfo: { name: "Antwork Post Preview", version: "1.3.0" }, appSlug: "post-preview" });
