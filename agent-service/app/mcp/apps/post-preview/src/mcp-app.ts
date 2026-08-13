// Antwork post-preview MCP App. Renders a post (per-platform card view +
// inline edit) using the shared post-card module so the same UI shows up
// in posts-table's detail modal.

import "../../_shared/design-tokens.css";
import { connect, onToolResult } from "../../_shared/ui-bridge";
import { mountPostCard, extractPost, type PostCardController } from "../../_shared/post-card";
import { mountWorkspaceHeader } from "../../_shared/workspace-header";

let controller: PostCardController | null = null;
// Post-preview shows a single specific post the user just created or
// opened — switching workspace mid-edit makes no sense. Render the
// header as a static label only.
const wsHeader = mountWorkspaceHeader({ locked: true });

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

  wsHeader.setWorkspaceId(data.workspaceId);

  if (controller) {
    controller.update(data);
  } else {
    controller = mountPostCard(wrapper, data, { editable: true });
  }
});

connect({ appInfo: { name: "Antwork Post Preview", version: "1.2.0" }, appSlug: "post-preview" });
