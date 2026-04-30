// Antwork post-preview MCP App. Renders a post the way it'll appear on each
// target platform, with tabs to flip between them. Wired to multiple tools
// (`get_post`, `create_post`, `update_post_tool`, `duplicate_post`,
// `generate_post`) — all of which return the same post-shaped payload.

import { connect, onToolResult } from "../../_shared/ui-bridge";

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

// Possible field names across the different tools that share this preview.
// `get_post` returns `id`; `create_post` and `generate_post` return `postId`.
interface PostPayload {
  id?: string;
  postId?: string;
  text?: string;
  platforms?: string[];
  status?: string;
  scheduledFor?: string;
  publishedAt?: string;
  hashtags?: string[];
  mediaUrls?: string[];
  media?: string[];
  platformTexts?: Record<string, string>;
  optimizePerPlatform?: boolean;
}

const PLATFORMS = [
  "linkedin",
  "x",
  "instagram",
  "facebook",
  "threads",
  "tiktok",
  "youtube",
  "pinterest",
] as const;
type Platform = (typeof PLATFORMS)[number];

const PLATFORM_LABEL: Record<string, string> = {
  linkedin: "LinkedIn",
  x: "X",
  instagram: "Instagram",
  facebook: "Facebook",
  threads: "Threads",
  tiktok: "TikTok",
  youtube: "YouTube",
  pinterest: "Pinterest",
};

let activePlatform: string = "";
let post: PostPayload = {};

// ── Helpers ──────────────────────────────────────────────────────────

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function el(tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "data-platform") e.setAttribute("data-platform", v);
    else e.setAttribute(k, v);
  }
  for (const c of children) {
    if (typeof c === "string") e.appendChild(document.createTextNode(c));
    else e.appendChild(c);
  }
  return e;
}

function isVideo(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
}

function formatWhen(iso: string | undefined, prefix: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const date = d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    });
    const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    return `${prefix} ${date} · ${time}`;
  } catch {
    return "";
  }
}

function platformText(p: string): string {
  if (post.platformTexts && post.platformTexts[p]) return post.platformTexts[p];
  return post.text || "";
}

function attachedMedia(): string[] {
  return post.mediaUrls || post.media || [];
}

// ── Rendering ────────────────────────────────────────────────────────

function renderTabs() {
  const tabs = $("tabs");
  tabs.innerHTML = "";
  const targets = (post.platforms && post.platforms.length > 0)
    ? post.platforms.filter((p): p is Platform => PLATFORMS.includes(p as Platform))
    : ["linkedin"];

  for (const p of targets) {
    const btn = el("button", {
      class: "tab" + (p === activePlatform ? " active" : ""),
      "data-platform": p,
    }, PLATFORM_LABEL[p] || p);
    btn.addEventListener("click", () => {
      activePlatform = p;
      renderTabs();
      renderCard();
    });
    tabs.appendChild(btn);
  }
}

function renderMetaBar() {
  const status = (post.status || "draft").toLowerCase();
  const statusEl = $("status");
  statusEl.className = "status status-" + status;
  statusEl.innerHTML = "";
  statusEl.appendChild(el("span", { class: "dot" }));
  statusEl.appendChild(document.createTextNode(status));

  const whenEl = $("when");
  whenEl.textContent =
    formatWhen(post.publishedAt, "Published") ||
    formatWhen(post.scheduledFor, "Scheduled") ||
    "";

  const idEl = $("post-id");
  const id = post.id || post.postId;
  idEl.textContent = id ? "#" + id.slice(0, 8) : "";
}

function renderMedia(host: HTMLElement) {
  const urls = attachedMedia();
  if (urls.length === 0) return;
  const cols = Math.min(urls.length, 4);
  const row = el("div", { class: `media-row cols-${cols}` });
  const visible = urls.slice(0, 4);
  visible.forEach((url, i) => {
    const cell = el("div", { class: "media-cell" + (isVideo(url) ? " video" : "") });
    if (isVideo(url)) {
      const v = el("video") as HTMLVideoElement;
      v.src = url;
      v.muted = true;
      v.playsInline = true;
      cell.appendChild(v);
    } else {
      const img = el("img", { src: url, alt: "" });
      cell.appendChild(img);
    }
    if (i === 3 && urls.length > 4) {
      cell.appendChild(el("div", { class: "media-more" }, `+${urls.length - 4}`));
    }
    row.appendChild(cell);
  });
  host.appendChild(row);
}

function renderCard() {
  const host = $("card-host");
  host.innerHTML = "";
  const platform = activePlatform || "linkedin";
  const card = el("div", { class: "card", "data-platform": platform });

  // Head
  const head = el("div", { class: "card-head" });
  head.appendChild(el("div", { class: "avatar" }));
  const meta = el("div", {});
  meta.appendChild(el("div", { class: "author" }, "Your account"));
  meta.appendChild(el("div", { class: "author-sub" }, platformHandle(platform)));
  head.appendChild(meta);
  head.appendChild(el("div", { class: "platform-badge" }, PLATFORM_LABEL[platform] || platform));
  card.appendChild(head);

  // Body
  const body = el("div", { class: "card-body" });
  const text = platformText(platform);
  const textEl = el("div", { class: "body-text" + (text.trim() ? "" : " empty") });
  textEl.textContent = text.trim() || "(no caption)";
  body.appendChild(textEl);

  if (post.hashtags && post.hashtags.length > 0 && !text.includes("#")) {
    const tags = post.hashtags.map((h) => (h.startsWith("#") ? h : "#" + h)).join(" ");
    body.appendChild(el("div", { class: "hashtags" }, tags));
  }

  renderMedia(body);
  card.appendChild(body);

  // Foot — character counter, optimized-per-platform note
  const foot = el("div", { class: "card-foot" });
  foot.appendChild(el("span", {}, `${text.length} chars`));
  if (post.optimizePerPlatform && post.platformTexts && post.platformTexts[platform]) {
    foot.appendChild(el("span", {}, "· optimized for this platform"));
  }
  card.appendChild(foot);

  host.appendChild(card);
}

function platformHandle(p: string): string {
  switch (p) {
    case "x": return "@you";
    case "linkedin": return "Your LinkedIn";
    case "instagram": return "@you";
    case "threads": return "@you";
    case "tiktok": return "@you";
    case "youtube": return "Your channel";
    case "facebook": return "Your page";
    case "pinterest": return "Your account";
    default: return "";
  }
}

function applyData(p: PostPayload) {
  post = p;
  const targets = (post.platforms && post.platforms.length > 0)
    ? post.platforms.filter((x): x is Platform => PLATFORMS.includes(x as Platform))
    : ["linkedin"];
  activePlatform = targets[0] || "linkedin";

  $("loading").style.display = "none";
  $("wrapper").style.display = "block";
  renderMetaBar();
  renderTabs();
  renderCard();
}

// ── Wire to bridge ───────────────────────────────────────────────────

function extractPost(raw: unknown): PostPayload | null {
  const params = (raw ?? {}) as ToolResultParams;
  // Prefer structured content (newer FastMCP behavior).
  if (params.structuredContent && typeof params.structuredContent === "object") {
    const sc = params.structuredContent as PostPayload;
    if (sc.text !== undefined || sc.platforms !== undefined || sc.id || sc.postId) {
      return sc;
    }
  }
  // Fallback: parse the JSON-stringified text content.
  const tc = params.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const parsed = JSON.parse(tc.text) as PostPayload;
      if (parsed.text !== undefined || parsed.platforms !== undefined || parsed.id || parsed.postId) {
        return parsed;
      }
    } catch {
      /* not JSON */
    }
  }
  return null;
}

onToolResult((raw) => {
  const data = extractPost(raw);
  if (!data) {
    $("loading").innerHTML = "No post data received.";
    return;
  }
  if (!data.id && !data.postId && !data.text && (!data.platforms || data.platforms.length === 0)) {
    $("loading").innerHTML = "Empty post payload.";
    return;
  }
  applyData(data);
});

connect({ appInfo: { name: "Antwork Post Preview", version: "1.0.0" } });
