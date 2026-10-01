// The one-line note an update_post call renders instead of a second card.
//
// It says what changed and, behind "Show post", keeps the full card of the new
// version: on a host that cannot refresh the original card (see post-sync),
// that is where the current copy lives.

import { mountPostCard, type PostCardController, type PostPayload } from "../../_shared/post-card";

const FIELD_LABEL: Record<string, string> = {
  text: "copy",
  hashtags: "hashtags",
  goal: "goal",
  status: "status",
  scheduled_for: "schedule",
  account_id: "account",
  campaign_id: "campaign",
  pinterest_board_id: "board",
};

const PLATFORM_LABEL: Record<string, string> = {
  linkedin: "LinkedIn", x: "X", instagram: "Instagram", facebook: "Facebook",
  threads: "Threads", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest",
};

function changedSummary(fields: unknown): string {
  if (!Array.isArray(fields)) return "";
  const names = fields
    .filter((f): f is string => typeof f === "string")
    .map((f) => FIELD_LABEL[f] ?? f.replace(/_/g, " "));
  return names.length ? `Changed ${names.join(", ")}` : "";
}

function statusLine(post: PostPayload): string {
  const status = (post.status || "draft").toLowerCase();
  if (status === "scheduled" && post.scheduledFor) {
    const when = new Date(post.scheduledFor);
    if (!Number.isNaN(when.getTime())) {
      return `Scheduled for ${when.toLocaleString(undefined, {
        weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
      })}`;
    }
  }
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function mountRevisionNote(
  container: HTMLElement,
  initial: PostPayload,
  updatedFields: unknown,
  onExpand: () => void,
): PostCardController {
  let post = initial;
  let card: PostCardController | null = null;

  container.innerHTML = "";
  const root = document.createElement("div");
  root.className = "pp-revision";
  const line = document.createElement("div");
  line.className = "pp-revision-line";
  const body = document.createElement("div");
  body.className = "pp-revision-card";
  body.hidden = true;
  root.append(line, body);
  container.appendChild(root);

  function render() {
    line.innerHTML = "";
    const mark = document.createElement("span");
    mark.className = "pp-revision-mark";
    mark.textContent = "Updated";
    const platform = PLATFORM_LABEL[(post.platform || "").toLowerCase()] ?? "";
    const what = document.createElement("span");
    what.className = "pp-revision-what";
    what.textContent = [platform ? `${platform} post` : "Post", statusLine(post)].join(" · ");
    const changed = document.createElement("span");
    changed.className = "pp-revision-changed";
    changed.textContent = changedSummary(updatedFields);
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "pp-link";
    toggle.textContent = body.hidden ? "Show post" : "Hide post";
    toggle.addEventListener("click", () => {
      body.hidden = !body.hidden;
      if (!body.hidden) {
        onExpand();
        root.classList.add("is-open");
        if (!card) card = mountPostCard(body, post, { editable: true, onSaved: (p) => { post = p; } });
      } else {
        root.classList.remove("is-open");
      }
      render();
    });
    line.append(mark, what);
    if (changed.textContent) line.append(changed);
    line.append(toggle);
  }

  render();

  return {
    update(p) {
      post = p;
      card?.update(p);
      render();
    },
    isBusy() {
      return card?.isBusy() ?? false;
    },
    destroy() {
      card?.destroy();
      container.innerHTML = "";
    },
  };
}
