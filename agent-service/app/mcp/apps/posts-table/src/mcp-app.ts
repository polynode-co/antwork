// Antwork posts-table MCP App. Compact list for both list_posts and
// search_posts. Each row is a title with a meta line under it — platform,
// status, length against the platform limit, campaign — a 3px status bar at
// the leading edge, and the schedule/publish stamp on the right. Clicking a
// row fetches the post via `get_post` over the bridge and shows it in a detail
// modal — no need for a separate `_meta["ui/resourceUri"]` round-trip through
// the host.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool, getHostCapabilities, openLink, reportUiError } from "../../_shared/ui-bridge";
import { awaitSeededAccounts } from "../../_shared/seeded-accounts";
import { mountPostCard, extractPost, type PostCardController, type PostPayload } from "../../_shared/post-card";
import { mountWorkspaceHeader } from "../../_shared/workspace-header";
import { textLimitFor } from "../../_shared/platform-text-limits";

// External-link glyph for the "view on platform" affordance on published rows.
// Stroke-based so it inherits color from currentColor.
const ICON_OPEN_EXTERNAL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';

// Hand the live-post URL to the host so its browser opens it in a new tab.
// The iframe sandbox can't open external URLs directly — `openLinks` is the
// host capability for this. Silently noop if the host hasn't advertised it
// (the affordance would already be hidden in that case via openLinks check).
async function openPublishedUrl(url: string) {
  if (!("openLinks" in getHostCapabilities())) return;
  try {
    await openLink(url);
  } catch {
    // error-reporting: log-only — the host declined to open a link; the
    // affordance is already hidden where openLinks is unadvertised.
  }
}

/** Last workspace ID we rendered for — used by the refresh button to refetch
 *  the same workspace's posts without depending on the visible rows (which
 *  could be empty in a filtered "no posts match" state). */
let lastWorkspaceId: string | undefined;

/** Re-fetch list_posts and re-render. Shared between the workspace switcher
 *  and the manual refresh button. Resets activeFilter only when `resetState`
 *  is true (true on workspace switch, false on refresh so the user's filter
 *  pill survives). */
async function refetchPosts(workspaceId: string | undefined, resetState: boolean): Promise<void> {
  closeDetail();
  if (resetState) {
    detailCache.clear();
    posts = [];
    activeFilter = "all";
    currentPage = 1;
    // Switching workspace invalidates the cached accounts.
    accountsById = new Map();
  }
  $("wrapper").style.display = "none";
  $("loading").style.display = "block";
  $("loading").textContent = "Loading…";
  try {
    const args: Record<string, unknown> = {};
    if (workspaceId) args.workspace_id = workspaceId;
    const result = await callServerTool<unknown>("list_posts", args);
    applyResult(result);
  } catch (e) {
    reportUiError(e, "posts_table.list_posts_refetch");
    $("loading").textContent = "Couldn't load posts for this workspace.";
  }
}

const wsHeader = mountWorkspaceHeader({
  // When the user switches workspace from the header, refetch posts against
  // the newly chosen workspace. We always use `list_posts` here regardless
  // of which tool produced the original view — search queries don't carry
  // sensibly across workspaces, and the user's intent is "show this other
  // workspace's posts".
  onWorkspaceChange: async (id) => {
    lastWorkspaceId = id;
    await refetchPosts(id, /* resetState= */ true);
  },
});

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

interface PostRow {
  id?: string;
  postId?: string;
  workspaceId?: string;
  text?: string;
  accountId?: string;
  platform?: string;
  /** @deprecated legacy multi-platform; kept for any pre-migration server still emitting it. */
  platforms?: string[];
  status?: string;
  /** Opaque grouping id shared by the variants of one announcement. */
  campaignId?: string;
  scheduledFor?: string;
  publishedAt?: string;
  createdAt?: string;
  /** Live-post URL on the platform. Server fills it from platformStatus.publishedUrl
   *  when the post's bound platform reported a successful publish; null otherwise. */
  publishedUrl?: string | null;
  mediaUrls?: string[];
  /** Index-aligned with mediaUrls; null when no inline preview is available. */
  mediaPreviews?: (string | null)[];
  /** Aggregated engagement across all platforms; populated for published posts only. */
  metrics?: {
    likes?: number;
    comments?: number;
    shares?: number;
    impressions?: number;
  };
}

interface SocialAccount {
  id: string;
  platform: string;
  accountName?: string;
  accountHandle?: string;
  profileImageUrl?: string;
  /** Inlined data URL used by sandboxed iframes that block external HTTPS. */
  profileImageDataUrl?: string;
}

let posts: PostRow[] = [];
let activeFilter: "all" | "draft" | "scheduled" | "published" | "failed" = "all";
const detailCache = new Map<string, PostPayload>();
let accountsById = new Map<string, SocialAccount>();
// Client-side pagination: keep the iframe a predictable height regardless of
// how many posts the server returned. The host's iframe-size reporter only
// grows iframes — without a cap on visible rows we'd get permanently-tall
// iframes after the user opened a modal (the padding-bottom expand-for-modal
// hack never shrinks back).
const PAGE_SIZE = 8;
let currentPage = 1;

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

/** The 15px platform mark that opens the meta line.
 *
 *  The row used to lead with an avatar chip — a 30px profile picture with the
 *  platform on a corner badge. At 15px only one of the two survives, and the
 *  platform is the one the eye is scanning for; the account lands in the title
 *  attribute so "which of my two LinkedIn accounts" is still a hover away.
 */
function platformMark(p: PostRow): HTMLElement {
  const account = p.accountId ? accountsById.get(p.accountId) : undefined;
  const platform = (account?.platform || p.platform || (p.platforms || [])[0] || "").toLowerCase();
  const label = account?.accountName || account?.accountHandle || platform || "unknown";

  const mark = el("span", { class: "platform" });
  mark.title = platform ? `${label} · ${platform}` : label;
  const path = PLATFORM_ICONS[platform];
  if (path) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-label", platform);
    svg.innerHTML = path;
    mark.appendChild(svg);
  } else {
    mark.textContent = (platform || "?").slice(0, 2).toUpperCase();
  }
  return mark;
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

function fmtAbs(iso: string | undefined): string {
  if (!iso) return "no date";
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
    // error-reporting: log-only — an unformattable date renders as a dash.
    return "—";
  }
}

/** The relative half of the timestamp column — and only that.
 *
 *  This used to answer "saved" for a draft and "retry" for a failure, which
 *  put the status in the time slot at the moment the row already states it on
 *  the meta line, and — for a failure — right beside a button that says Retry.
 *  A row with no date says so with a dash. */
function fmtRel(p: PostRow): string {
  const iso = p.publishedAt || p.scheduledFor;
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  const now = Date.now();
  const diffMs = d.getTime() - now;
  const absMs = Math.abs(diffMs);
  const mins = Math.round(absMs / 60_000);
  const hours = Math.round(absMs / 3_600_000);
  const days  = Math.round(absMs / 86_400_000);
  const future = diffMs > 0;
  if (mins < 1) return future ? "now" : "just now";
  if (mins < 60) return future ? `in ${mins}m`  : `${mins}m ago`;
  if (hours < 24) return future ? `in ${hours}h` : `${hours}h ago`;
  if (days  < 30) return future ? `in ${days}d`  : `${days}d ago`;
  return future ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
                : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// 1234 → "1.2k", 12_500 → "12.5k", 1_200_000 → "1.2M". Keeps the row's meta
// line readable when a post racks up thousands of impressions.
function compactNumber(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) {
    const k = n / 1000;
    return (k >= 10 ? Math.round(k) : Math.round(k * 10) / 10) + "k";
  }
  const m = n / 1_000_000;
  return (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10) + "M";
}

function metricsMeta(metrics: PostRow["metrics"]): string {
  if (!metrics) return "";
  const parts: string[] = [];
  const imp = metrics.impressions ?? 0;
  const likes = metrics.likes ?? 0;
  const comments = metrics.comments ?? 0;
  const shares = metrics.shares ?? 0;
  if (imp > 0) parts.push(`${compactNumber(imp)} views`);
  if (likes > 0) parts.push(`${compactNumber(likes)} likes`);
  if (comments > 0) parts.push(`${compactNumber(comments)} comments`);
  if (shares > 0) parts.push(`${compactNumber(shares)} shares`);
  // The meta line is one line, and it still owes room to the campaign tag.
  // Reach is the headline and likes is the one people ask about; the rest is
  // in the post card.
  return parts.slice(0, 2).join(" · ");
}

/** The middle slot of the meta line.
 *
 *  Length against the platform's own limit for anything not yet out the door —
 *  it is the number that decides whether the post can publish at all. Once it
 *  has published, the limit stops mattering and engagement takes the slot.
 */
function metaFigure(p: PostRow): string {
  if (statusOf(p) === "published") {
    const m = metricsMeta(p.metrics);
    if (m) return m;
  }
  const len = (p.text || "").length;
  const platform = (p.platform || (p.platforms || [])[0] || "").toLowerCase();
  const limit = platform ? textLimitFor(platform) : null;
  if (limit) return `${len} / ${limit}`;
  return `${len} chars`;
}

function statusOf(p: PostRow): string {
  return (p.status || "draft").toLowerCase();
}

// ── Filter + render ──────────────────────────────────────────────────

function applyFilter(all: PostRow[]): PostRow[] {
  if (activeFilter === "all") return all;
  return all.filter((p) => statusOf(p) === activeFilter);
}

function renderFilters() {
  const filters = $("filters");
  filters.innerHTML = "";
  const counts = new Map<string, number>();
  for (const p of posts) {
    const s = statusOf(p);
    counts.set(s, (counts.get(s) || 0) + 1);
  }
  const opts: Array<typeof activeFilter> = ["all", "scheduled", "published", "draft", "failed"];
  for (const o of opts) {
    const n = o === "all" ? posts.length : counts.get(o) || 0;
    // A status with nothing in it is a segment that can only ever show an
    // empty list. Drop it rather than paying width for it.
    if (o !== "all" && n === 0) continue;
    const seg = el("button", {
      class: "seg" + (activeFilter === o ? " active" : ""),
      type: "button",
      role: "tab",
      "aria-selected": String(activeFilter === o),
    });
    seg.appendChild(el("span", {}, o));
    seg.appendChild(el("span", { class: "n" }, String(n)));
    seg.addEventListener("click", () => {
      activeFilter = o;
      // Filter change can collapse the visible set — reset to page 1 so the
      // user lands on actual content instead of "no posts on this page."
      currentPage = 1;
      renderFilters();
      renderRows();
    });
    filters.appendChild(seg);
  }
}

const CHEVRON_RIGHT =
  '<svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>';

const ICON_RETRY =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7" /><polyline points="21 4 21 9 16 9" /></svg>';

/** The armed retry, if any. Only one at a time, and a re-render disarms it. */
let armedRetry: { btn: HTMLButtonElement; timer: number } | null = null;

function disarmRetry() {
  if (!armedRetry) return;
  window.clearTimeout(armedRetry.timer);
  armedRetry.btn.classList.remove("armed");
  armedRetry.btn.innerHTML = ICON_RETRY + "<span>Retry</span>";
  armedRetry = null;
}

/** Retry button for a failed row.
 *
 *  Arms on the first click and publishes on the second, within ~4s. A retry
 *  puts content on a real platform, and `window.confirm` is blocked in the MCP
 *  sandbox, so the confirmation has to live in the button — same affordance
 *  the connections panel uses for disconnect.
 */
function retryButton(p: PostRow): HTMLButtonElement {
  const btn = el("button", { class: "retry", type: "button" }) as HTMLButtonElement;
  btn.innerHTML = ICON_RETRY + "<span>Retry</span>";
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (btn.disabled) return;

    if (!armedRetry || armedRetry.btn !== btn) {
      disarmRetry();
      btn.classList.add("armed");
      btn.innerHTML = ICON_RETRY + "<span>Publish now?</span>";
      const timer = window.setTimeout(() => {
        if (armedRetry?.btn === btn) disarmRetry();
      }, 4000);
      armedRetry = { btn, timer };
      return;
    }

    window.clearTimeout(armedRetry.timer);
    armedRetry = null;
    btn.classList.remove("armed");
    btn.classList.add("retrying");
    btn.disabled = true;
    btn.innerHTML = ICON_RETRY + "<span>Retrying…</span>";
    try {
      await callServerTool<unknown>("retry_failed_post", { post_id: p.id || p.postId });
      // The row's status is decided server-side by the publish attempt, so
      // refetch rather than guessing at it here.
      await refetchPosts(lastWorkspaceId, /* resetState= */ false);
    } catch (err) {
      reportUiError(err, "posts_table.retry_failed_post");
      btn.classList.remove("retrying");
      btn.disabled = false;
      btn.innerHTML = ICON_RETRY + "<span>Retry</span>";
    }
  });
  return btn;
}

function renderRows() {
  const host = $("rows");
  host.innerHTML = "";
  disarmRetry();
  const visible = applyFilter(posts);
  if (visible.length === 0) {
    $("empty").classList.add("visible");
    renderPagination(0, 0);
    return;
  }
  $("empty").classList.remove("visible");

  // Clamp current page in case the underlying set shrank (e.g. status filter
  // change). Render the slice for the current page.
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;
  if (currentPage < 1) currentPage = 1;
  const start = (currentPage - 1) * PAGE_SIZE;
  const pageSlice = visible.slice(start, start + PAGE_SIZE);

  const hostCanOpenLinks = "openLinks" in getHostCapabilities();
  for (const p of pageSlice) {
    const status = statusOf(p);
    const row = el("div", { class: "row s-" + status });
    row.appendChild(el("div", { class: "accent" }));

    const body = el("div", { class: "body" });
    const text = (p.text || "").trim();
    const title = el("div", { class: "title" }, text || "(no caption)");
    if (text) title.title = text;
    body.appendChild(title);

    const meta = el("div", { class: "meta" });
    meta.appendChild(platformMark(p));
    meta.appendChild(el("span", { class: "state" }, status));
    meta.appendChild(el("span", { class: "sep" }, "·"));
    meta.appendChild(el("span", {}, metaFigure(p)));
    if (p.campaignId) {
      meta.appendChild(el("span", { class: "sep" }, "·"));
      meta.appendChild(el("span", { class: "campaign" }, p.campaignId));
    }
    body.appendChild(meta);
    row.appendChild(body);

    const when = el("div", { class: "when" });
    when.appendChild(el("div", { class: "rel" }, fmtRel(p)));
    when.appendChild(el("div", { class: "abs" }, fmtAbs(p.publishedAt || p.scheduledFor || p.createdAt)));
    row.appendChild(when);

    // A published row's live URL is a one-click shortcut past the detail card.
    if (status === "published" && p.publishedUrl && hostCanOpenLinks) {
      const url = p.publishedUrl;
      const linkBtn = el("button", {
        class: "row-open-external",
        type: "button",
        title: "View on platform",
      }) as HTMLButtonElement;
      linkBtn.innerHTML = ICON_OPEN_EXTERNAL;
      linkBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        void openPublishedUrl(url);
      });
      row.appendChild(linkBtn);
    }

    if (status === "failed") {
      row.appendChild(retryButton(p));
    } else {
      const chev = document.createElement("span");
      chev.innerHTML = CHEVRON_RIGHT;
      row.appendChild(chev.firstElementChild!);
    }

    row.addEventListener("click", () => openDetail(p));
    host.appendChild(row);
  }

  renderPagination(visible.length, totalPages);
}

function renderPagination(totalItems: number, totalPages: number) {
  const wrap = $("pagination");
  if (totalItems === 0) {
    wrap.classList.remove("visible");
    return;
  }
  // Shown even on a single page: the range is the card's answer to "how much
  // of the list am I looking at", which a one-page list still has.
  wrap.classList.add("visible");
  const start = (currentPage - 1) * PAGE_SIZE + 1;
  const end = Math.min(currentPage * PAGE_SIZE, totalItems);
  $("page-range").textContent = `${start}–${end} of ${totalItems}`;
  $("page-info").textContent = `page ${currentPage} / ${totalPages}`;

  const prev = $("page-prev") as HTMLButtonElement;
  const next = $("page-next") as HTMLButtonElement;
  prev.disabled = currentPage <= 1;
  next.disabled = currentPage >= totalPages;
}

function renderHeader(label: string) {
  $("title").textContent = label;
  $("count").textContent = posts.length === 1 ? "1 post" : `${posts.length} posts`;
}

// ── Detail modal — same editable post-card UI as post-preview ────────

let detailController: PostCardController | null = null;
// Monotonic token so late-arriving get_post responses for a previously-opened
// post don't overwrite the card the user is now looking at. Without this,
// rapid-clicking row A then row B causes a visible flicker (B mounts, then
// A's stale get_post lands and calls update(A) on B's controller, then B's
// get_post lands and re-renders B).
let detailRequestToken = 0;

function rowToPayload(p: PostRow): PostPayload {
  return {
    id: p.id,
    postId: p.postId,
    workspaceId: p.workspaceId,
    text: p.text,
    accountId: p.accountId,
    platform: p.platform,
    status: p.status,
    scheduledFor: p.scheduledFor,
    publishedAt: p.publishedAt,
    // Carry mediaUrls + previews through to the optimistic mount so the
    // attached image renders on first paint instead of after the get_post
    // round-trip. Both fields are optional — list_posts includes them when
    // the server's get_workspace_posts returns them.
    mediaUrls: p.mediaUrls,
    mediaPreviews: p.mediaPreviews,
  };
}

function openDetail(p: PostRow) {
  const id = p.id || p.postId;
  if (!id) return;

  // Bump the token before mounting — any in-flight get_post from a prior
  // openDetail will now skip its update() call on resolution.
  const requestToken = ++detailRequestToken;

  const detailEl = $("detail");
  detailEl.classList.add("visible");
  // Modal is centered (CSS flex) with a fixed max-height matching the list's
  // natural footprint. No row anchoring — that grew the iframe past 1000px
  // when a row near the bottom of the page was clicked, which is exactly
  // what we don't want.

  const detailBody = $("detail-body");
  detailBody.innerHTML = "";
  const cardHost = el("div", { class: "detail-card-host" });
  detailBody.appendChild(cardHost);

  // Optimistic mount from the row data we already have. Any state we miss
  // (hashtags, full platformStatus, etc.) gets filled in once `get_post`
  // returns. The shared module's `update()` re-renders without flicker.
  const initial = detailCache.get(id) ?? rowToPayload(p);
  // Hand the already-loaded social accounts to the post-card so the author
  // block renders with the real avatar/name/handle on first paint — no
  // "Your account / @you" placeholder flash.
  const seedAccounts = Array.from(accountsById.values());
  const mountedController = mountPostCard(cardHost, initial, {
    editable: true,
    onClose: closeDetail,
    seedAccounts,
    onSaved: (fresh) => {
      detailCache.set(id, fresh);
      // Refresh the row in the table (status/text/scheduledFor may have changed).
      const row = posts.find((x) => (x.id || x.postId) === id);
      if (row) {
        Object.assign(row, fresh);
        renderRows();
      }
    },
  });
  detailController = mountedController;

  if (detailCache.has(id)) return;

  callServerTool<unknown>("get_post", { post_id: id })
    .then((result) => {
      const full = extractPost(result);
      if (!full || !(full.id || full.postId)) return;
      detailCache.set(id, full);
      // Guard against stale responses: only apply if this is still the
      // newest detail request AND the controller we mounted is still live.
      if (requestToken !== detailRequestToken) return;
      if (detailController !== mountedController) return;
      if (!$("detail").classList.contains("visible")) return;
      detailController.update(full);
    })
    .catch((err) => {
      reportUiError(err, "posts_table.get_post");
    });
}

function closeDetail() {
  // Bump the token so any in-flight get_post for the just-closed detail
  // doesn't reopen / re-render after close.
  detailRequestToken++;
  const detailEl = $("detail");
  detailEl.classList.remove("visible");
  if (detailController) {
    detailController.destroy();
    detailController = null;
  }
}

// Close button is rendered by the post-card actions row (see `onClose` opt
// passed to mountPostCard). Backdrop click + Escape are the keyboard/mouse
// equivalents.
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
      try {
        candidates.push(JSON.parse(block.text));
      } catch {
        // error-reporting: log-only — probes a text block that may not be
        // JSON. A non-match is the normal case here.
      }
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

function applyResult(raw: unknown) {
  const { posts: found, label } = extractPosts(raw);
  if (found.length === 0) {
    posts = [];
    $("wrapper").style.display = "none";
    $("loading").style.display = "block";
    $("loading").textContent = "No posts in this view yet.";
    return;
  }
  posts = found;
  // Every row in a list_posts result belongs to the same workspace, so the
  // first row's workspaceId is the right header context.
  const wid = posts.find((p) => p.workspaceId)?.workspaceId;
  if (wid) {
    wsHeader.setWorkspaceId(wid);
    lastWorkspaceId = wid;
  }
  $("loading").style.display = "none";
  $("wrapper").style.display = "block";
  renderHeader(label);
  renderFilters();
  renderRows();
  // Make sure we've loaded accounts for THIS workspace. The mount-time call
  // covers the default-workspace case; if the posts came back for a
  // different workspace, refetch. Skip otherwise — no point doubling up.
  if (accountsById.size === 0) void loadAccounts(wid);
}

async function loadAccounts(workspaceId: string | undefined) {
  try {
    // Prefer accounts seeded from the tool result that opened this iframe;
    // only call list_social_accounts when the server didn't ship them.
    const seeded = await awaitSeededAccounts();
    if (seeded && seeded.length > 0) return seeded as SocialAccount[];

    const args: Record<string, unknown> = {};
    if (workspaceId) args.workspace_id = workspaceId;
    const result = await callServerTool<{
      structuredContent?: { accounts?: SocialAccount[] };
      content?: Array<{ type: string; text?: string }>;
    }>("list_social_accounts", args);
    let list: SocialAccount[] = [];
    const sc = result?.structuredContent;
    if (sc && Array.isArray(sc.accounts)) {
      list = sc.accounts;
    } else {
      const tc = result?.content?.find((c) => c.type === "text");
      if (tc && typeof tc.text === "string") {
        try {
          const parsed = JSON.parse(tc.text) as { accounts?: SocialAccount[] };
          if (Array.isArray(parsed.accounts)) list = parsed.accounts;
        } catch {
          // error-reporting: log-only — probes a text block that may not be
          // JSON. A non-match is the normal case here.
        }
      }
    }
    if (list.length > 0) {
      accountsById = new Map(list.map((a) => [a.id, a]));
    }
  } catch {
    // error-reporting: log-only — the flag below still flips, so rows fall
    // back to initials placeholders rather than an empty column.
  }
  // Re-render whatever is already on screen: the account name only reaches
  // the platform mark's tooltip once this resolves.
  if (posts.length > 0) renderRows();
}

onToolResult(applyResult);

// ── Manual refresh ────────────────────────────────────────────────────
// MCP hosts open a fresh iframe per tool call, so this iframe never
// auto-rehydrates when the user creates/updates/publishes a post elsewhere
// in the chat. The refresh button lets the user re-fetch on demand.
const refreshBtn = document.getElementById("refresh") as HTMLButtonElement | null;
if (refreshBtn) {
  refreshBtn.addEventListener("click", async () => {
    if (refreshBtn.disabled) return;
    refreshBtn.disabled = true;
    refreshBtn.classList.add("refreshing");
    try {
      // Refresh keeps the active filter pill the user picked — refetching
      // is "get me the latest", not "reset my view."
      await refetchPosts(lastWorkspaceId, /* resetState= */ false);
    } finally {
      refreshBtn.classList.remove("refreshing");
      refreshBtn.disabled = false;
    }
  });
}

// ── Pagination controls ──────────────────────────────────────────────
const prevBtn = document.getElementById("page-prev") as HTMLButtonElement | null;
const nextBtn = document.getElementById("page-next") as HTMLButtonElement | null;
if (prevBtn) {
  prevBtn.addEventListener("click", () => {
    if (currentPage <= 1) return;
    currentPage -= 1;
    renderRows();
  });
}
if (nextBtn) {
  nextBtn.addEventListener("click", () => {
    currentPage += 1;
    renderRows();
  });
}

connect({ appInfo: { name: "Antwork Posts", version: "1.0.0" }, appSlug: "posts-table" });

// Kick off the social-accounts fetch immediately rather than waiting for
// the posts result to arrive. The MCP server resolves the workspace from
// the user's default when no workspace_id is passed — that's the same
// workspace the list_posts result will use, so the accounts are usually
// ready by the time the first renderRows() runs. Races out the initials
// flash.
void loadAccounts(undefined);
