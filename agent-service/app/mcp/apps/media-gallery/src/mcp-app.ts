// Antwork media-gallery MCP App. Renders the media library as a thumbnail
// grid with click-through detail panel. Wired to two tools:
//   - list_media → multi-item gallery
//   - get_media  → single-item detail

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool, getHostCapabilities, openLink, reportUiError } from "../../_shared/ui-bridge";
import { mountWorkspaceHeader } from "../../_shared/workspace-header";
import { openLightbox, type LightboxItem } from "../../_shared/lightbox";

// External-link glyph used on the corner button on video tiles. Stroke-based
// so it inherits color from currentColor (white on the dark overlay).
const ICON_OPEN_EXTERNAL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';

// Hand the raw video URL to the host so its browser plays the video natively.
// The iframe sandbox blocks <video src=https:> on most surfaces. Falls back
// to clipboard-copy when the host hasn't advertised `openLinks`.
async function openVideoUrl(url: string) {
  if ("openLinks" in getHostCapabilities()) {
    try {
      await openLink(url); return;
    } catch {
      // error-reporting: log-only — the host declined; clipboard below is the
      // documented fallback for exactly that.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // error-reporting: log-only — clipboard is permission-gated in a sandbox.
  }
}

const wsHeader = mountWorkspaceHeader({
  onWorkspaceChange: async (id) => {
    closeDetail();
    items = [];
    activeFilter = "all";
    didFallbackFetch = false;
    $("wrapper").style.display = "none";
    $("loading").style.display = "block";
    $("loading").textContent = "Loading…";
    try {
      const result = await callServerTool<unknown>("list_media", { workspace_id: id });
      applyResult(result);
    } catch (err) {
      reportUiError(err, "media_gallery.list_media_refetch");
      $("loading").textContent = "Couldn't load media for this workspace.";
    }
  },
});

interface ToolResultParams {
  content?: Array<{ type: "text"; text?: string } | { type: string; [k: string]: unknown }>;
  structuredContent?: unknown;
}

interface MediaItem {
  id?: string;
  mediaId?: string;
  url: string;
  /**
   * Optional inlined `data:image/...;base64,...` URL. The MCP server
   * fills this for image items because MCP-app sandbox iframes block
   * external HTTPS image loads. Renderers should prefer this when set.
   */
  previewDataUrl?: string;
  name?: string;
  type?: string;          // "image" | "video" | "document"
  size?: number;
  uploadedAt?: string;
  source?: string;        // "upload"
}

let items: MediaItem[] = [];
let activeFilter: "all" | "image" | "video" | "document" = "all";
// Cached workspaceId from the most recent list_media result. We need it on
// destructive calls (delete_media) so the server can verify ownership —
// without it, resolve_workspace_id(None) fails for users with multiple
// workspaces and no persisted default, and delete silently returns
// "Media not found." while the UI optimistically removes the row.
let currentWorkspaceId: string | undefined;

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

function inferType(item: MediaItem): "image" | "video" | "document" {
  if (item.type === "image" || item.type === "video" || item.type === "document") {
    return item.type;
  }
  // Fallback to URL extension.
  const url = (item.url || "").toLowerCase();
  if (/\.(mp4|webm|mov|m4v)(\?|$)/.test(url)) return "video";
  if (/\.(pdf)(\?|$)/.test(url)) return "document";
  return "image";
}

function formatSize(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string | undefined): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    // error-reporting: log-only — an unformattable date renders empty.
    return "";
  }
}

// ── Rendering ────────────────────────────────────────────────────────

function renderTile(item: MediaItem): HTMLElement {
  const t = inferType(item);
  const tileClasses = ["tile"];
  if (t === "document") tileClasses.push("doc");
  if (t === "video") tileClasses.push("video");
  const tile = el("div", { class: tileClasses.join(" ") });

  // Sandbox iframes (e.g. Claude.ai) enforce strict CSPs that block external
  // HTTPS image/video sources. Only inlined `data:` previews can render here
  // — never fall back to the Firebase URL or the host throws a CSP error.
  // The server provides previewDataUrl for images, videos (ffmpeg first
  // frame), and PDFs (pypdfium2 page 1). When extraction fails server-side
  // (e.g. ffmpeg missing in local dev, pypdfium2 not loaded yet), render
  // the labeled placeholder.
  if ((t === "image" || t === "video" || t === "document") && item.previewDataUrl) {
    tile.appendChild(el("img", { src: item.previewDataUrl, alt: item.name || "" }));
  } else {
    const label = t === "video" ? "VIDEO" : t === "document" ? "PDF" : "IMG";
    tile.appendChild(el("div", { class: "tile-placeholder" }, label));
  }

  // Type badge — orange for AI-generated, dark surface otherwise. Mono caps.
  const isAi = item.source === "ai" || item.source === "ai-video";
  const badgeLabel = isAi
    ? `AI·${t.toUpperCase().slice(0, 3)}`
    : t === "video"
      ? "VIDEO"
      : t === "document"
        ? "PDF"
        : "IMG";
  tile.appendChild(el("div", { class: "tile-badge" + (isAi ? " ai" : "") }, badgeLabel));

  // Filename overlay only when we have one — kept tight so it never overlaps
  // the badge corner on small tiles.
  if (item.name) {
    tile.appendChild(el("div", { class: "tile-meta" }, item.name));
  }

  if (t === "video" || t === "document") {
    // Video + PDF tiles: neither plays/renders cleanly inside the iframe
    // (sandbox CSP, missing host video/PDF viewer), and even with a
    // thumbnail the detail panel just shows the same image plus an "open"
    // button. Cell click and corner icon both open the URL in the host's
    // browser, where native viewers handle them.
    const openBtn = el(
      "button",
      { class: "tile-open-external", type: "button", title: t === "video" ? "Open video" : "Open PDF" },
    ) as HTMLButtonElement;
    openBtn.innerHTML = ICON_OPEN_EXTERNAL;
    openBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void openVideoUrl(item.url);
    });
    tile.appendChild(openBtn);
    tile.addEventListener("click", () => { void openVideoUrl(item.url); });
  } else {
    tile.addEventListener("click", () => openDetail(item));
  }
  return tile;
}

function applyFilter(all: MediaItem[]): MediaItem[] {
  if (activeFilter === "all") return all;
  return all.filter((i) => inferType(i) === activeFilter);
}

function renderFilters() {
  const filters = $("filters");
  filters.innerHTML = "";
  const present = new Set(items.map(inferType));
  const options: Array<typeof activeFilter> = ["all", "image", "video", "document"];
  for (const opt of options) {
    if (opt !== "all" && !present.has(opt)) continue;
    const pill = el(
      "button",
      { class: "filter-pill" + (activeFilter === opt ? " active" : "") },
      opt,
    );
    pill.addEventListener("click", () => {
      activeFilter = opt;
      renderFilters();
      renderGrid();
    });
    filters.appendChild(pill);
  }
}

function renderGrid() {
  const grid = $("grid");
  grid.innerHTML = "";
  const visible = applyFilter(items);
  grid.className = "grid" + (visible.length === 1 ? " single" : "");
  if (visible.length === 0) {
    $("empty").style.display = "block";
    return;
  }
  $("empty").style.display = "none";
  for (const item of visible) {
    grid.appendChild(renderTile(item));
  }
}

function renderHeader() {
  $("count").textContent = items.length === 1
    ? "1 item"
    : `${items.length} items`;
}

// ── Detail panel ─────────────────────────────────────────────────────

let activeItem: MediaItem | null = null;

function openDetail(item: MediaItem) {
  activeItem = item;
  const t = inferType(item);
  const preview = $("detail-preview");
  preview.innerHTML = "";

  // Same CSP constraint as renderTile — only inlined `data:` previews work
  // inside the sandbox iframe. For videos / PDFs / un-inlined images, show a
  // labeled placeholder. (No URL row anymore — the picker focuses on the
  // visual, not the raw Firebase URL.)
  if (item.previewDataUrl) {
    preview.appendChild(el("img", { src: item.previewDataUrl, alt: item.name || "" }));
    if (t === "video") {
      // Video frame thumbnails come from the server's ffmpeg pipeline; mark
      // them with the same play overlay used on grid tiles so the user
      // knows it's a still, not the full video.
      preview.appendChild(el("div", { class: "detail-play-overlay" }, "▶"));
    }
  } else {
    const msg =
      t === "video" ? "No inline preview available for this video."
      : t === "document" ? "No inline preview available for this document."
      : "No inline preview available.";
    preview.appendChild(el("div", { class: "detail-preview-placeholder" }, msg));
  }

  // Lightbox affordance: zoom cursor + clickable preview when the active
  // item has something worth enlarging. Items without an inline preview fall
  // back to host-open (videos/PDFs) — those still get the lightbox button
  // since the lightbox itself routes through openLink.
  preview.classList.toggle("zoomable", !!item.previewDataUrl);

  $("detail-title").textContent = item.name || "(untitled)";

  const metaHost = $("detail-meta");
  metaHost.innerHTML = "";
  const metaRow = el("div", { class: "detail-row" });
  const parts: Array<[string, string]> = [];
  parts.push(["Type", t + (item.source === "ai" ? " · AI" : item.source === "ai-video" ? " · AI" : "")]);
  if (item.size) parts.push(["Size", formatSize(item.size)]);
  if (item.uploadedAt) parts.push(["Added", formatDate(item.uploadedAt)]);
  if (item.id || item.mediaId) parts.push(["ID", "#" + (item.id || item.mediaId)!.slice(0, 8)]);
  for (const [k, v] of parts) {
    if (!v) continue;
    metaRow.appendChild(el("span", {}, ""));  // spacer
    metaRow.appendChild(el("span", { class: "key" }, k));
    metaRow.appendChild(el("span", {}, v));
  }
  metaHost.appendChild(metaRow);

  // Reset delete-arm state every time we open a new item.
  const deleteBtn = $("btn-delete") as HTMLButtonElement;
  deleteBtn.dataset.armed = "0";
  deleteBtn.classList.remove("armed");
  deleteBtn.title = "Delete";
  deleteBtn.disabled = false;

  $("detail").classList.add("visible");
}

function closeDetail() {
  $("detail").classList.remove("visible");
  activeItem = null;
}

$("btn-close").addEventListener("click", closeDetail);
$("detail").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeDetail();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeDetail();
});

// Lightbox affordance — opens the active item full-size, with prev/next
// navigation across the currently-filtered list. Mirrors the post-card
// carousel behavior the user already knows from the post-preview surface.
function previewActiveItem() {
  if (!activeItem) return;
  const visible = applyFilter(items);
  const lightboxItems: LightboxItem[] = visible.map((m) => ({
    url: m.url,
    preview: m.previewDataUrl ?? null,
  }));
  const activeKey = activeItem.id || activeItem.mediaId || activeItem.url;
  const startIndex = Math.max(
    0,
    visible.findIndex((m) => (m.id || m.mediaId || m.url) === activeKey),
  );
  openLightbox(lightboxItems, startIndex);
}

$("btn-preview").addEventListener("click", previewActiveItem);
$("detail-preview").addEventListener("click", (e) => {
  const target = e.currentTarget as HTMLElement;
  if (!target.classList.contains("zoomable")) return;
  previewActiveItem();
});

// Extract an `error` field from a tool result, regardless of whether the
// host delivered it via structuredContent or as a JSON string in content.
// Without this, delete_media's "Media not found." (returned when the
// server can't resolve a workspace) lands in the payload, callServerTool
// resolves successfully, and the UI optimistically removes the row —
// making the user think the delete worked when it didn't.
function readToolError(raw: unknown): string | null {
  const params = (raw ?? {}) as ToolResultParams & { isError?: boolean };
  const sc = params.structuredContent as { error?: string } | undefined;
  if (sc && typeof sc.error === "string" && sc.error) return sc.error;
  const tc = params.content?.find((c) => c.type === "text") as { type: string; text?: string } | undefined;
  if (tc && typeof tc.text === "string") {
    try {
      const parsed = JSON.parse(tc.text) as { error?: string };
      if (parsed?.error) return parsed.error;
    } catch {
      // error-reporting: log-only — probes a text block that may not be JSON.
    }
    if (params.isError) return tc.text;
  }
  return null;
}

$("btn-delete").addEventListener("click", async () => {
  if (!activeItem) return;
  const id = activeItem.id || activeItem.mediaId;
  if (!id) return;
  // Two-click confirmation, communicated via the icon's armed state +
  // tooltip — no native confirm() dialog (some hosts block it inside a
  // sandboxed iframe).
  const btn = $("btn-delete") as HTMLButtonElement;
  if (btn.dataset.armed !== "1") {
    btn.dataset.armed = "1";
    btn.classList.add("armed");
    btn.title = "Click again to confirm delete";
    setTimeout(() => {
      if (btn.dataset.armed === "1") {
        btn.dataset.armed = "0";
        btn.classList.remove("armed");
        btn.title = "Delete";
      }
    }, 2500);
    return;
  }
  btn.disabled = true;
  btn.title = "Deleting…";
  try {
    // Pass workspace_id explicitly. delete_media's ownership check uses
    // resolve_workspace_id, which returns None for users with multiple
    // workspaces and no persisted default — that path silently returns
    // "Media not found." instead of doing the delete.
    const args: Record<string, unknown> = { media_id: id };
    if (currentWorkspaceId) args.workspace_id = currentWorkspaceId;
    const result = await callServerTool<unknown>("delete_media", args);
    const errMsg = readToolError(result);
    if (errMsg) throw new Error(errMsg);
    items = items.filter((i) => (i.id || i.mediaId) !== id);
    renderHeader();
    renderFilters();
    renderGrid();
    closeDetail();
  } catch (err) {
    reportUiError(err, "media_gallery.delete_media");
    btn.disabled = false;
    btn.title = err instanceof Error && err.message ? `Delete failed: ${err.message}` : "Delete failed — retry";
  } finally {
    btn.dataset.armed = "0";
    btn.classList.remove("armed");
  }
});

// ── Wire to bridge ───────────────────────────────────────────────────

function extractItems(raw: unknown): { items: MediaItem[]; workspaceId?: string } {
  // Some hosts (Claude.ai web) drop `structuredContent` for tools that return
  // large payloads — list_media inlines base64 previews per image, so the
  // initial onToolResult notification can arrive with the content text only.
  // Collect every candidate object and pick the first one that has a media
  // array, mirroring the posts-table defensive-extraction pattern.
  const params = (raw ?? {}) as ToolResultParams;
  const candidates: unknown[] = [];
  if (params.structuredContent) candidates.push(params.structuredContent);
  for (const block of params.content || []) {
    if (block.type === "text" && typeof (block as { text?: string }).text === "string") {
      try {
        candidates.push(JSON.parse((block as { text: string }).text));
      } catch {
        // error-reporting: log-only — the host may have rendered a markdown
        // table instead; a non-match is expected here.
      }
    }
  }

  let items: MediaItem[] = [];
  let workspaceId: string | undefined;
  for (const c of candidates) {
    if (!c || typeof c !== "object") continue;
    const obj = c as { media?: MediaItem[]; url?: string; mediaId?: string; id?: string; workspaceId?: string };
    if (!workspaceId && typeof obj.workspaceId === "string") {
      workspaceId = obj.workspaceId;
    }
    if (Array.isArray(obj.media) && obj.media.length > 0) {
      items = obj.media;
      break;
    }
    if (items.length === 0 && (obj.url || obj.mediaId || obj.id)) {
      items = [obj as MediaItem];
    }
  }
  return { items, workspaceId };
}

let didFallbackFetch = false;

async function fetchFallback(workspaceIdHint?: string) {
  if (didFallbackFetch) return;
  didFallbackFetch = true;
  try {
    const args: Record<string, unknown> = {};
    if (workspaceIdHint) args.workspace_id = workspaceIdHint;
    const result = await callServerTool<unknown>("list_media", args);
    const found = extractItems(result);
    if (found.workspaceId) wsHeader.setWorkspaceId(found.workspaceId);
    if (found.items.length === 0) {
      items = [];
      $("wrapper").style.display = "none";
      $("loading").style.display = "block";
      $("loading").textContent = "No media in this workspace yet.";
      return;
    }
    items = found.items;
    $("loading").style.display = "none";
    $("wrapper").style.display = "block";
    renderHeader();
    renderFilters();
    renderGrid();
  } catch (err) {
    reportUiError(err, "media_gallery.list_media_fallback");
    $("loading").textContent = "Couldn't load media — try refreshing the chat.";
  }
}

function applyResult(raw: unknown) {
  const found = extractItems(raw);
  if (found.workspaceId) {
    currentWorkspaceId = found.workspaceId;
    wsHeader.setWorkspaceId(found.workspaceId);
  }
  if (found.items.length === 0) {
    // Initial payload was empty or stripped by the host. Re-fetch directly
    // — list_social_accounts in the connections-panel uses the same retry.
    void fetchFallback(found.workspaceId);
    return;
  }
  items = found.items;
  $("loading").style.display = "none";
  $("wrapper").style.display = "block";
  renderHeader();
  renderFilters();
  renderGrid();
}

onToolResult(applyResult);

connect({ appInfo: { name: "Antwork Media Library", version: "1.0.0" }, appSlug: "media-gallery" });
