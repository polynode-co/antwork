// Antwork posts-table MCP App. Compact list for both list_posts and
// search_posts: status pill, platform icons (SVG, no text labels), caption
// preview, schedule/publish timestamp. Clicking a row fetches the post via
// `get_post` over the bridge and shows it in a detail modal — no need for a
// separate `_meta["ui/resourceUri"]` round-trip through the host.

import { connect, onToolResult, callServerTool } from "../../_shared/ui-bridge";

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

interface PostRow {
  id?: string;
  postId?: string;
  text?: string;
  platforms?: string[];
  status?: string;
  scheduledFor?: string;
  publishedAt?: string;
  createdAt?: string;
}

interface PostDetail extends PostRow {
  hashtags?: string[];
  mediaUrls?: string[];
  platformTexts?: Record<string, string>;
  optimizePerPlatform?: boolean;
}

let posts: PostRow[] = [];
let activeFilter: "all" | "draft" | "scheduled" | "published" | "failed" = "all";
const detailCache = new Map<string, PostDetail>();

// ── Platform SVG icons (simple-icons-style monochrome, fill=currentColor) ────

const PLATFORM_ICONS: Record<string, string> = {
  linkedin:
    '<path d="M20.5 2h-17A1.5 1.5 0 002 3.5v17A1.5 1.5 0 003.5 22h17a1.5 1.5 0 001.5-1.5v-17A1.5 1.5 0 0020.5 2zM8 19H5v-9h3zM6.5 8.25A1.75 1.75 0 118.3 6.5a1.78 1.78 0 01-1.8 1.75zM19 19h-3v-4.74c0-1.42-.6-1.93-1.38-1.93A1.74 1.74 0 0013 14.19a.66.66 0 000 .14V19h-3v-9h2.9v1.3a3.11 3.11 0 012.7-1.4c1.55 0 3.36.86 3.36 3.66z"/>',
  x:
    '<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>',
  instagram:
    '<path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/>',
  facebook:
    '<path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z"/>',
  threads:
    '<path d="M17.193 11.13c-.084-.04-.17-.078-.257-.115-.15-2.79-1.673-4.387-4.234-4.404h-.034c-1.531 0-2.806.654-3.59 1.844l1.408.967c.586-.89 1.508-1.08 2.183-1.08h.023c.84.005 1.474.25 1.886.725.3.346.5.825.602 1.43-.762-.13-1.585-.17-2.466-.12-2.481.143-4.077 1.59-3.97 3.6.054 1.02.563 1.898 1.43 2.473.736.484 1.682.722 2.667.668 1.299-.072 2.319-.567 3.03-1.475.541-.69.882-1.583 1.024-2.71.578.349 1.008.808 1.245 1.36.404.937.428 2.477-.83 3.733-1.103 1.1-2.428 1.577-4.43 1.591-2.219-.016-3.898-.726-4.99-2.114-1.022-1.298-1.55-3.171-1.57-5.566.02-2.395.548-4.268 1.57-5.566 1.092-1.388 2.771-2.097 4.99-2.113 2.234.016 3.94.728 5.073 2.115.555.682.974 1.539 1.247 2.541l1.553-.414c-.331-1.231-.853-2.291-1.564-3.166C16.998 1.704 14.917.79 12.226.768h-.012c-2.685.018-4.74.93-6.103 2.71C4.86 5.066 4.18 7.359 4.157 10.069v.001c.022 2.71.701 5.003 2.018 6.591 1.366 1.78 3.421 2.692 6.106 2.71h.012c2.395-.017 4.084-.642 5.477-2.029 1.821-1.815 1.766-4.09 1.166-5.483-.43-.998-1.252-1.81-2.378-2.349zm-4.41 4.27c-.71.04-1.448-.279-1.811-.86a1.05 1.05 0 01-.171-.62c.067-1.103 1.293-1.357 2.5-1.357.388 0 .773.025 1.149.075.038.7-.18 2.65-1.667 2.762z"/>',
  tiktok:
    '<path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-5.2 1.74 2.89 2.89 0 012.31-4.64 2.93 2.93 0 01.88.13V9.4a6.84 6.84 0 00-1-.05A6.33 6.33 0 005.8 20.1a6.34 6.34 0 0010.86-4.43V8.34a8.16 8.16 0 002.93.55V5.69z"/>',
  youtube:
    '<path d="M23.498 6.186a3.016 3.016 0 00-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 00.502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 002.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 002.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>',
  pinterest:
    '<path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.77 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.097.118.112.221.085.343-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.402.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.357-.629-2.748-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12.017 24c6.624 0 11.99-5.367 11.99-11.987C24.007 5.367 18.641.001 12.017.001z"/>',
};

function platformIcon(platform: string): HTMLElement {
  const wrapper = document.createElement("span");
  wrapper.className = "platform-icon";
  wrapper.setAttribute("data-p", platform);
  wrapper.title = platform;
  // Build SVG element directly so we don't need innerHTML on a non-SVG ancestor.
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-label", platform);
  const path = PLATFORM_ICONS[platform];
  if (path) {
    svg.innerHTML = path;
  } else {
    // Generic fallback dot for unknown platforms.
    svg.innerHTML = '<circle cx="12" cy="12" r="6"/>';
  }
  wrapper.appendChild(svg);
  return wrapper;
}

// ── DOM helpers ──────────────────────────────────────────────────────

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function el(tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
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

function fmtWhen(p: PostRow): string {
  const iso = p.publishedAt || p.scheduledFor || p.createdAt;
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: sameYear ? undefined : "numeric",
    }) + " · " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "—";
  }
}

function statusOf(p: PostRow): string {
  return (p.status || "draft").toLowerCase();
}

function statusPill(status: string): HTMLElement {
  const st = el("span", { class: "status status-" + status });
  st.appendChild(el("span", { class: "dot" }));
  st.appendChild(document.createTextNode(status));
  return st;
}

// ── Filter + render ──────────────────────────────────────────────────

function applyFilter(all: PostRow[]): PostRow[] {
  if (activeFilter === "all") return all;
  return all.filter((p) => statusOf(p) === activeFilter);
}

function renderFilters() {
  const filters = $("filters");
  filters.innerHTML = "";
  const present = new Set(posts.map(statusOf));
  const opts: Array<typeof activeFilter> = ["all", "scheduled", "published", "draft", "failed"];
  for (const o of opts) {
    if (o !== "all" && !present.has(o)) continue;
    const pill = el("button",
      { class: "pill" + (activeFilter === o ? " active" : "") },
      o,
    );
    pill.addEventListener("click", () => {
      activeFilter = o;
      renderFilters();
      renderRows();
    });
    filters.appendChild(pill);
  }
}

function renderRows() {
  const host = $("rows");
  host.innerHTML = "";
  const visible = applyFilter(posts);
  if (visible.length === 0) {
    $("empty").style.display = "block";
    return;
  }
  $("empty").style.display = "none";

  for (const p of visible) {
    const row = el("div", { class: "row body" });
    row.appendChild(statusPill(statusOf(p)));

    const plats = el("div", { class: "platforms" });
    for (const platform of p.platforms || []) {
      plats.appendChild(platformIcon(platform.toLowerCase()));
    }
    row.appendChild(plats);

    row.appendChild(el("div", { class: "text-cell" }, (p.text || "(no caption)").trim() || "(no caption)"));

    row.appendChild(el("div", { class: "when" }, fmtWhen(p)));

    row.addEventListener("click", () => openDetail(p));
    host.appendChild(row);
  }
}

function renderHeader(label: string) {
  $("title").textContent = label;
  $("count").textContent = posts.length === 1 ? "1 post" : `${posts.length} posts`;
}

// ── Detail modal ─────────────────────────────────────────────────────

function platformTextFor(detail: PostDetail, platform: string): string {
  if (detail.platformTexts && detail.platformTexts[platform]) return detail.platformTexts[platform];
  return detail.text || "";
}

function renderDetail(detail: PostDetail) {
  const head = $("detail-head");
  head.innerHTML = "";
  head.appendChild(statusPill(statusOf(detail)));
  for (const platform of detail.platforms || []) {
    head.appendChild(platformIcon(platform.toLowerCase()));
  }
  const when = fmtWhen(detail);
  if (when !== "—") head.appendChild(el("span", { class: "detail-when" }, when));

  const body = $("detail-body");
  body.innerHTML = "";

  // Show the text for the first platform; if optimizePerPlatform, the
  // platform-specific text is preferred. Keep this minimal — the dedicated
  // post-preview app does the per-platform card view.
  const firstPlatform = (detail.platforms && detail.platforms[0]) || "";
  const text = (firstPlatform ? platformTextFor(detail, firstPlatform) : detail.text) || "";
  const txt = el("div", { class: "detail-text" + (text.trim() ? "" : " empty") });
  txt.textContent = text.trim() || "(no caption)";
  body.appendChild(txt);

  if (detail.hashtags && detail.hashtags.length > 0 && !text.includes("#")) {
    const tags = detail.hashtags.map((h) => (h.startsWith("#") ? h : "#" + h)).join(" ");
    body.appendChild(el("div", { class: "detail-hashtags" }, tags));
  }

  const media = detail.mediaUrls || [];
  if (media.length > 0) {
    const cols = Math.min(media.length, 4);
    const grid = el("div", { class: `detail-media cols-${cols}` });
    for (const url of media.slice(0, 4)) {
      const cell = el("div", { class: "detail-media-cell" });
      if (isVideo(url)) {
        const v = el("video", { src: url }) as HTMLVideoElement;
        v.muted = true;
        v.playsInline = true;
        v.preload = "metadata";
        cell.appendChild(v);
      } else {
        cell.appendChild(el("img", { src: url, alt: "" }));
      }
      grid.appendChild(cell);
    }
    body.appendChild(grid);
  }
}

function openDetail(p: PostRow) {
  const id = p.id || p.postId;
  if (!id) return;

  $("detail").classList.add("visible");

  // Optimistic render from the row data we already have, then upgrade with
  // the full post once `get_post` returns (gives us hashtags + mediaUrls +
  // platformTexts). Cache to avoid re-fetching on revisit.
  renderDetail(p);
  $("detail-body").appendChild(el("div", { class: "detail-loader" }, "Loading details…"));

  const cached = detailCache.get(id);
  if (cached) {
    renderDetail(cached);
    return;
  }

  callServerTool<{ content?: Array<{ type: string; text?: string }>; structuredContent?: PostDetail }>(
    "get_post",
    { post_id: id },
  ).then((result) => {
    let full: PostDetail | null = null;
    if (result?.structuredContent) {
      full = result.structuredContent;
    } else {
      const tc = result?.content?.find((c) => c.type === "text");
      if (tc && typeof tc.text === "string") {
        try {
          full = JSON.parse(tc.text) as PostDetail;
        } catch { /* ignore */ }
      }
    }
    if (full && (full.id || full.postId)) {
      detailCache.set(id, full);
      // Only re-render if user hasn't closed the modal in the meantime.
      if ($("detail").classList.contains("visible")) {
        renderDetail(full);
      }
    }
  }).catch((err) => {
    console.error("[antwork posts] get_post failed:", err);
  });
}

function closeDetail() {
  $("detail").classList.remove("visible");
}

$("btn-close").addEventListener("click", closeDetail);
$("detail").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeDetail();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeDetail();
});

// ── Wire to bridge ───────────────────────────────────────────────────

function extractPosts(raw: unknown): { posts: PostRow[]; label: string } {
  const params = (raw ?? {}) as ToolResultParams;
  const candidates: unknown[] = [];
  if (params.structuredContent) candidates.push(params.structuredContent);
  for (const block of params.content || []) {
    if (block.type === "text" && typeof block.text === "string") {
      try { candidates.push(JSON.parse(block.text)); } catch { /* ignore */ }
    }
  }
  for (const c of candidates) {
    if (c && typeof c === "object") {
      const obj = c as { posts?: PostRow[]; results?: PostRow[] };
      if (Array.isArray(obj.posts)) return { posts: obj.posts, label: "Posts" };
      if (Array.isArray(obj.results)) return { posts: obj.results, label: "Search results" };
    }
  }
  return { posts: [], label: "Posts" };
}

onToolResult((raw) => {
  const { posts: found, label } = extractPosts(raw);
  if (found.length === 0) {
    $("loading").textContent = "No posts in this view yet.";
    return;
  }
  posts = found;
  $("loading").style.display = "none";
  $("wrapper").style.display = "block";
  renderHeader(label);
  renderFilters();
  renderRows();
});

connect({ appInfo: { name: "Antwork Posts", version: "1.0.0" } });
