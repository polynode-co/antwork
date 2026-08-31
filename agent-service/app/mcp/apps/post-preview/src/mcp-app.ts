// Antwork post-preview MCP App. Renders a post (per-platform card view +
// inline edit) using the shared post-card module so the same UI shows up
// in posts-table's detail modal.

import "../../_shared/design-tokens.css";
import { connect, onToolResult } from "../../_shared/ui-bridge";
import { mountPostCard, extractPost, type PostCardController } from "../../_shared/post-card";

let controller: PostCardController | null = null;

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

  if (controller) {
    controller.update(data);
  } else {
    controller = mountPostCard(wrapper, data, { editable: true });
  }
});

connect({ appInfo: { name: "Antwork Post Preview", version: "1.2.0" }, appSlug: "post-preview" });
