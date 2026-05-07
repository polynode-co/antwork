// Antwork media-gallery MCP App. Renders the media library as a thumbnail
// grid with click-through detail panel. Wired to two tools:
//   - list_media → multi-item gallery
//   - get_media  → single-item detail

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool } from "../../_shared/ui-bridge";
import { mountWorkspaceHeader } from "../../_shared/workspace-header";

const wsHeader = mountWorkspaceHeader({
  onWorkspaceChange: async (id) => {
    closeDetail();
    items = [];
    activeFilter = "all";
    $("wrapper").style.display = "none";
    $("loading").style.display = "block";
    $("loading").textContent = "Loading…";
    try {
      const result = await callServerTool<unknown>("list_media", { workspace_id: id });
      applyResult(result);
    } catch (err) {
      console.error("[antwork media] list_media refetch failed:", err);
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
  if (t === "image" && item.previewDataUrl) {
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

  tile.addEventListener("click", () => openDetail(item));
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
  // labeled placeholder and rely on the URL row + Copy URL action.
  if (t === "image" && item.previewDataUrl) {
    preview.appendChild(el("img", { src: item.previewDataUrl, alt: item.name || "" }));
  } else {
    const msg =
      t === "video" ? "Video preview not available inline — open the URL below."
      : t === "document" ? "📄  No inline preview for documents — open the URL below."
      : "Image preview not available inline — open the URL below.";
    preview.appendChild(el("div", { style: "color:#a3a3a3;padding:40px;font-size:13px;text-align:center;" }, msg));
  }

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

  $("detail-url").textContent = item.url || "(no URL — inline data only)";

  // Reset button state
  const copyBtn = $("btn-copy");
  copyBtn.textContent = "Copy URL";
  copyBtn.classList.remove("copied");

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

$("btn-copy").addEventListener("click", async () => {
  if (!activeItem?.url) return;
  try {
    await navigator.clipboard.writeText(activeItem.url);
    const btn = $("btn-copy");
    btn.textContent = "Copied ✓";
    btn.classList.add("copied");
    setTimeout(() => {
      btn.textContent = "Copy URL";
      btn.classList.remove("copied");
    }, 1500);
  } catch {
    /* clipboard might be denied in some sandboxed iframes */
  }
});

$("btn-delete").addEventListener("click", async () => {
  if (!activeItem) return;
  const id = activeItem.id || activeItem.mediaId;
  if (!id) return;
  // Soft-confirm via button label, no native confirm() dialog (some hosts
  // block it inside a sandboxed iframe).
  const btn = $("btn-delete") as HTMLButtonElement;
  if (btn.dataset.armed !== "1") {
    btn.dataset.armed = "1";
    btn.textContent = "Click again to delete";
    setTimeout(() => {
      if (btn.dataset.armed === "1") {
        btn.dataset.armed = "0";
        btn.textContent = "Delete";
      }
    }, 2500);
    return;
  }
  btn.disabled = true;
  btn.textContent = "Deleting…";
  try {
    await callServerTool("delete_media", { media_id: id });
    items = items.filter((i) => (i.id || i.mediaId) !== id);
    renderHeader();
    renderFilters();
    renderGrid();
    closeDetail();
  } catch (err) {
    console.error("[antwork media] delete failed:", err);
    btn.disabled = false;
    btn.textContent = "Delete failed — retry";
  } finally {
    btn.dataset.armed = "0";
  }
});

// ── Wire to bridge ───────────────────────────────────────────────────

function extractItems(raw: unknown): { items: MediaItem[]; workspaceId?: string } {
  const params = (raw ?? {}) as ToolResultParams;
  let items: MediaItem[] = [];
  let workspaceId: string | undefined;

  // 1) structured content (FastMCP serializes return values here).
  const sc = params.structuredContent as
    | { media?: MediaItem[]; url?: string; mediaId?: string; id?: string; workspaceId?: string }
    | undefined;
  if (sc) {
    if (sc.workspaceId) workspaceId = sc.workspaceId;
    if (Array.isArray(sc.media)) {
      items = sc.media;
    } else if (sc.url || sc.mediaId || sc.id) {
      items = [sc as MediaItem];
    }
  }

  // 2) parse JSON-stringified text content (single-item tools that return list, or
  //    fallback when structuredContent is missing).
  if (items.length === 0 && params.content) {
    for (const block of params.content) {
      if (block.type === "text" && typeof (block as { text?: string }).text === "string") {
        try {
          const parsed = JSON.parse((block as { text: string }).text) as
            | { media?: MediaItem[]; url?: string; mediaId?: string; workspaceId?: string }
            | MediaItem;
          if (!workspaceId && (parsed as { workspaceId?: string }).workspaceId) {
            workspaceId = (parsed as { workspaceId: string }).workspaceId;
          }
          if (Array.isArray((parsed as { media?: MediaItem[] }).media)) {
            items = (parsed as { media: MediaItem[] }).media;
          } else if ((parsed as MediaItem).url || (parsed as { mediaId?: string }).mediaId) {
            items = [parsed as MediaItem];
          }
          if (items.length > 0) break;
        } catch {
          /* not JSON */
        }
      }
    }
  }

  return { items, workspaceId };
}

function applyResult(raw: unknown) {
  const found = extractItems(raw);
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
}

onToolResult(applyResult);

connect({ appInfo: { name: "Antwork Media Library", version: "1.0.0" } });
