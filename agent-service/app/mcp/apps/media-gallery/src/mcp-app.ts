// Antwork media-gallery MCP App. Renders the media library as a thumbnail
// grid with click-through detail panel. Wired to four tools:
//   - list_media        → multi-item gallery
//   - get_media         → single-item detail
//   - generate_image    → freshly-generated image (single tile, served from
//                         inline base64 if present, otherwise the URL)
//   - generate_video    → freshly-generated video (single tile, URL only)

import { connect, onToolResult, callServerTool } from "../../_shared/ui-bridge";

interface ToolResultParams {
  content?: Array<
    | { type: "text"; text?: string }
    | { type: "image"; data?: string; mimeType?: string }
    | { type: string; [k: string]: unknown }
  >;
  structuredContent?: unknown;
}

interface MediaItem {
  id?: string;
  mediaId?: string;
  url: string;
  name?: string;
  type?: string;          // "image" | "video" | "document"
  size?: number;
  uploadedAt?: string;
  source?: string;        // "ai" | "ai-video" | "upload"
  /** Base64 fallback for freshly-generated images that haven't propagated yet. */
  inlineData?: { data: string; mimeType: string };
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
  const tile = el("div", { class: "tile" + (t === "document" ? " doc" : "") });

  if (t === "image") {
    const src = item.inlineData
      ? `data:${item.inlineData.mimeType};base64,${item.inlineData.data}`
      : item.url;
    tile.appendChild(el("img", { src, alt: item.name || "" }));
  } else if (t === "video") {
    const v = el("video", { src: item.url }) as HTMLVideoElement;
    v.muted = true;
    v.playsInline = true;
    v.preload = "metadata";
    tile.appendChild(v);
  } else {
    tile.textContent = "📄";
  }

  // Type badge — orange for AI-generated, slate otherwise.
  const isAi = item.source === "ai" || item.source === "ai-video";
  tile.appendChild(el("div", { class: "tile-badge" + (isAi ? " ai" : "") }, isAi ? "AI · " + t : t));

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

  if (t === "image") {
    const src = item.inlineData
      ? `data:${item.inlineData.mimeType};base64,${item.inlineData.data}`
      : item.url;
    preview.appendChild(el("img", { src, alt: item.name || "" }));
  } else if (t === "video") {
    const v = el("video", { src: item.url, controls: "" }) as HTMLVideoElement;
    v.playsInline = true;
    preview.appendChild(v);
  } else {
    preview.appendChild(el("div", { style: "color:#a3a3a3;padding:40px;font-size:13px;" }, "📄  No inline preview for documents — open the URL below."));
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

function extractItems(raw: unknown): MediaItem[] {
  const params = (raw ?? {}) as ToolResultParams;
  let items: MediaItem[] = [];

  // 1) structured content (FastMCP serializes return values here).
  const sc = params.structuredContent as
    | { media?: MediaItem[]; url?: string; mediaId?: string; id?: string }
    | undefined;
  if (sc) {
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
            | { media?: MediaItem[]; url?: string; mediaId?: string }
            | MediaItem;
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

  // 3) generate_image — first content block is an inline image. Attach it to the
  //    first item so the iframe can render before Storage propagates.
  if (params.content && items.length > 0) {
    const imgBlock = params.content.find((b) => b.type === "image") as
      | { type: "image"; data?: string; mimeType?: string }
      | undefined;
    if (imgBlock?.data) {
      items[0] = {
        ...items[0],
        type: items[0].type || "image",
        inlineData: {
          data: imgBlock.data,
          mimeType: imgBlock.mimeType || "image/png",
        },
      };
    }
  }

  return items;
}

onToolResult((raw) => {
  const found = extractItems(raw);
  if (found.length === 0) {
    $("loading").textContent = "No media data received.";
    return;
  }
  items = found;
  $("loading").style.display = "none";
  $("wrapper").style.display = "block";
  renderHeader();
  renderFilters();
  renderGrid();
});

connect({ appInfo: { name: "Antwork Media Library", version: "1.0.0" } });
