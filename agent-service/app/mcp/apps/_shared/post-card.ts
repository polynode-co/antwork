// Antwork shared post-card component.
//
// Renders a post the way it'll appear on each target platform, with tabs
// to flip between them. When `editable: true`, draft and scheduled posts
// pick up an Edit button that turns the card's text/hashtags/schedule
// fields into inline-editable controls — Save calls `update_post` then
// re-fetches via `get_post` to render the canonical persisted state.
//
// Used by post-preview/mcp-app.ts (full iframe surface) and
// posts-table/mcp-app.ts (row-detail modal). Both include
// _shared/post-card.css for layout/styling.

import "./post-card.css";
import { callServerTool, getHostCapabilities, openLink } from "./ui-bridge";

export interface PostPayload {
  id?: string;
  postId?: string;
  workspaceId?: string;
  text?: string;
  platforms?: string[];
  status?: string;
  scheduledFor?: string;
  publishedAt?: string;
  hashtags?: string[];
  mediaUrls?: string[];
  /** Index-aligned with mediaUrls; null when no inline preview available. */
  mediaPreviews?: (string | null)[];
  media?: string[];
  platformTexts?: Record<string, string>;
  optimizePerPlatform?: boolean;
}

export interface SocialAccount {
  id: string;
  platform: string;
  accountName?: string;
  accountHandle?: string;
  profileImageUrl?: string;
  /** Inlined data: URL — used by MCP-app sandbox iframes that block external HTTPS. */
  profileImageDataUrl?: string;
}

export interface MountPostCardOptions {
  /** Show Edit affordance + inline-editable fields. Default: false. */
  editable?: boolean;
  /** Called with the fresh payload after a successful save. */
  onSaved?: (post: PostPayload) => void;
  /**
   * When provided, the actions row gets a "Close" button that calls this.
   * Lets host modals (e.g. posts-table detail) render Edit + Close on the
   * same line instead of stacking the post-card footer above their own.
   */
  onClose?: () => void;
}

export interface PostCardController {
  /** Replace the rendered post (e.g., after a fetch). */
  update(post: PostPayload): void;
  /** Tear down listeners and clear the container. */
  destroy(): void;
}

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

interface EditDraft {
  text: string;
  platformTexts: Record<string, string>;
  hashtags: string;
  scheduledFor: string;
}

const PLATFORMS = [
  "linkedin", "x", "instagram", "facebook",
  "threads", "tiktok", "youtube", "pinterest",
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

function isPdf(url: string): boolean {
  return /\.pdf(\?|$)/i.test(url);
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

function toLocalDatetime(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return "";
  }
}

function fromLocalDatetime(local: string): string | null {
  if (!local) return null;
  const d = new Date(local);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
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

function autosize(ta: HTMLTextAreaElement) {
  ta.style.height = "auto";
  ta.style.height = ta.scrollHeight + "px";
}

// External-link glyph used on the corner button on video media cells.
// Same shape as the lightbox "open" button — keeps the affordance recognizable
// across surfaces. Stroke-based so it inherits color from currentColor.
const ICON_OPEN_EXTERNAL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';

// Hand the raw media URL to the host so its browser plays the video natively
// — the iframe sandbox blocks <video src=https:> on most surfaces, so opening
// in the host is the right place. Falls back to clipboard-copy when the host
// hasn't advertised `openLinks`.
async function openVideoUrl(url: string) {
  if ("openLinks" in getHostCapabilities()) {
    try { await openLink(url); return; }
    catch { /* fall through to clipboard */ }
  }
  try { await navigator.clipboard.writeText(url); } catch { /* ignore */ }
}

// ── Lightbox ─────────────────────────────────────────────────────────
// Single-instance fullscreen modal that renders the focused media at
// full bleed. Images load directly inside the iframe (CSP allows
// img-src https: + data:). Videos and PDFs fall back to a larger
// thumbnail plus an "Open ↗" affordance that asks the host to open the
// raw URL in the user's browser — the iframe sandbox blocks video/PDF
// playback on most surfaces, so the host viewer is the right place.

interface LightboxItem {
  url: string;
  preview: string | null;
}

let lightboxState: {
  items: LightboxItem[];
  index: number;
  root: HTMLElement;
  keyHandler: (e: KeyboardEvent) => void;
} | null = null;

function ensureLightboxRoot(): HTMLElement {
  let root = document.getElementById("post-card-lightbox-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "post-card-lightbox-root";
    document.body.appendChild(root);
  }
  return root;
}

function closeLightbox() {
  if (!lightboxState) return;
  document.removeEventListener("keydown", lightboxState.keyHandler);
  lightboxState.root.innerHTML = "";
  lightboxState = null;
  document.body.style.overflow = "";
}

function renderLightbox() {
  if (!lightboxState) return;
  const { items, index, root } = lightboxState;
  const item = items[index];
  if (!item) {
    closeLightbox();
    return;
  }
  const vid = isVideo(item.url);
  const pdf = isPdf(item.url);

  root.innerHTML = "";
  // `data-mcp-modal` lets the host iframe grow to fit the lightbox content —
  // see ui-bridge's modalContentHeight().
  const backdrop = el("div", { class: "lightbox-backdrop", "data-mcp-modal": "" });
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeLightbox();
  });

  const stage = el("div", { class: "lightbox-stage" });

  if (!vid && !pdf && (item.preview || item.url)) {
    // Images: full-size. Prefer the raw HTTPS URL (sharp), fall back to
    // the inlined preview if the iframe can't reach the original.
    const img = el("img", { class: "lightbox-img", alt: "" }) as HTMLImageElement;
    img.src = item.url;
    img.onerror = () => {
      if (item.preview && img.src !== item.preview) img.src = item.preview;
    };
    stage.appendChild(img);
  } else {
    // Video / PDF: bigger thumbnail in-frame, host-mediated open for
    // actual playback / viewer.
    const placeholder = el("div", { class: "lightbox-placeholder" });
    if (item.preview) {
      placeholder.appendChild(el("img", { src: item.preview, alt: "" }));
    }
    const label = el(
      "div",
      { class: "lightbox-placeholder-label" },
      vid ? "Video" : "PDF",
    );
    placeholder.appendChild(label);
    stage.appendChild(placeholder);

    const open = el(
      "button",
      { class: "lightbox-open", type: "button" },
      vid ? "Play in browser" : "Open PDF",
    ) as HTMLButtonElement;
    open.innerHTML +=
      ' <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:14px;height:14px;vertical-align:-2px;margin-left:4px;"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
    open.addEventListener("click", async () => {
      if ("openLinks" in getHostCapabilities()) {
        try {
          await openLink(item.url);
        } catch {
          try { await navigator.clipboard.writeText(item.url); } catch { /* ignore */ }
        }
      } else {
        try { await navigator.clipboard.writeText(item.url); } catch { /* ignore */ }
      }
    });
    stage.appendChild(open);
  }

  backdrop.appendChild(stage);

  if (items.length > 1) {
    const counter = el(
      "div",
      { class: "lightbox-counter" },
      `${index + 1} / ${items.length}`,
    );
    backdrop.appendChild(counter);

    const prev = el(
      "button",
      { class: "lightbox-nav prev", type: "button", "aria-label": "Previous" },
    ) as HTMLButtonElement;
    prev.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';
    prev.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!lightboxState) return;
      lightboxState.index = (lightboxState.index - 1 + lightboxState.items.length) % lightboxState.items.length;
      renderLightbox();
    });
    backdrop.appendChild(prev);

    const next = el(
      "button",
      { class: "lightbox-nav next", type: "button", "aria-label": "Next" },
    ) as HTMLButtonElement;
    next.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
    next.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!lightboxState) return;
      lightboxState.index = (lightboxState.index + 1) % lightboxState.items.length;
      renderLightbox();
    });
    backdrop.appendChild(next);
  }

  const close = el(
    "button",
    { class: "lightbox-close", type: "button", "aria-label": "Close" },
    "×",
  ) as HTMLButtonElement;
  close.addEventListener("click", (e) => {
    e.stopPropagation();
    closeLightbox();
  });
  backdrop.appendChild(close);

  root.appendChild(backdrop);
}

function openLightbox(items: LightboxItem[], startIndex: number) {
  if (items.length === 0) return;
  closeLightbox();
  const root = ensureLightboxRoot();
  const keyHandler = (e: KeyboardEvent) => {
    if (!lightboxState) return;
    if (e.key === "Escape") closeLightbox();
    else if (e.key === "ArrowRight") {
      lightboxState.index = (lightboxState.index + 1) % lightboxState.items.length;
      renderLightbox();
    } else if (e.key === "ArrowLeft") {
      lightboxState.index = (lightboxState.index - 1 + lightboxState.items.length) % lightboxState.items.length;
      renderLightbox();
    }
  };
  lightboxState = { items, index: Math.max(0, Math.min(startIndex, items.length - 1)), root, keyHandler };
  document.addEventListener("keydown", keyHandler);
  document.body.style.overflow = "hidden";
  renderLightbox();
}

// Hosts deliver tool results as either `structuredContent` (preferred,
// preserves types) or as a JSON string in `content[0].text`. Cover both —
// upload_media's `url` field was previously read only from structuredContent,
// which made every upload look like it failed on hosts that wrap responses.
function readResultPayload(raw: unknown): Record<string, unknown> {
  const params = (raw ?? {}) as ToolResultParams;
  if (params.structuredContent && typeof params.structuredContent === "object") {
    return params.structuredContent as Record<string, unknown>;
  }
  const tc = params.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const parsed = JSON.parse(tc.text);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch { /* not JSON */ }
  }
  return {};
}

// Capture a still frame from a video file. Used to give videos a thumbnail
// in both the upload-in-progress overlay and the picker grid (the server's
// list_media only inlines previews for images, so without this videos are
// stuck showing a "VIDEO" placeholder forever).
function videoThumbnail(file: File, timeoutMs = 6000): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    const objectUrl = URL.createObjectURL(file);
    video.src = objectUrl;
    let done = false;
    const finish = (val: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    video.addEventListener("loadeddata", () => {
      // Skip the first frame — it's often black on encoded videos.
      const target = Math.min(1, (video.duration || 0) * 0.1);
      try { video.currentTime = target; }
      catch { finish(null); }
    }, { once: true });
    video.addEventListener("seeked", () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) return finish(null);
      const max = 320;
      const scale = Math.min(1, max / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return finish(null);
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL("image/jpeg", 0.7));
      } catch {
        // Cross-origin / tainted canvas — give up on the thumbnail rather
        // than blocking the upload.
        finish(null);
      }
    }, { once: true });
    video.addEventListener("error", () => finish(null), { once: true });
  });
}

function imageThumbnail(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readToolError(raw: unknown): string | null {
  const r = (raw ?? {}) as ToolResultParams & { error?: unknown };
  if (r.structuredContent && typeof r.structuredContent === "object") {
    const sc = r.structuredContent as { error?: unknown };
    if (sc.error) return String(sc.error);
  }
  if (typeof r.error === "string") return r.error;
  const tc = r.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const parsed = JSON.parse(tc.text) as { error?: unknown };
      if (parsed.error) return String(parsed.error);
    } catch { /* not JSON */ }
  }
  return null;
}

export function extractPost(raw: unknown): PostPayload | null {
  const params = (raw ?? {}) as ToolResultParams;
  if (params.structuredContent && typeof params.structuredContent === "object") {
    const sc = params.structuredContent as PostPayload;
    if (sc.text !== undefined || sc.platforms !== undefined || sc.id || sc.postId) {
      return sc;
    }
  }
  const tc = params.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const parsed = JSON.parse(tc.text) as PostPayload;
      if (parsed.text !== undefined || parsed.platforms !== undefined || parsed.id || parsed.postId) {
        return parsed;
      }
    } catch { /* not JSON */ }
  }
  return null;
}

export function mountPostCard(
  container: HTMLElement,
  initial: PostPayload,
  opts: MountPostCardOptions = {},
): PostCardController {
  const editable = opts.editable ?? false;

  let post: PostPayload = initial;
  let activePlatform = "";
  let isEditing = false;
  let isSaving = false;
  let saveError: string | null = null;
  let editDraft: EditDraft | null = null;
  let accounts: SocialAccount[] = [];

  // Cache of `previewDataUrl` strings keyed by media URL. Populated from
  // incoming `post.mediaPreviews` (via applyData) and from `list_media`
  // results (via renderPickerGrid). When the user toggles a tile we look up
  // its preview here so the optimistic strip render shows the thumbnail
  // immediately — no need to refetch get_post just to get the bytes back.
  const mediaPreviewByUrl = new Map<string, string>();

  // Serialized attach_media commit. Each click updates `pendingMediaUrls`
  // to the latest desired list; one in-flight call drains the queue so
  // rapid toggles collapse into a single final write (last-write-wins
  // without out-of-order races). The UI updates optimistically before the
  // network call so the user sees instant feedback.
  let pendingMediaUrls: string[] | null = null;
  let attachInFlight = false;

  // Build scaffolding
  container.innerHTML = "";
  const root = el("div", { class: "post-card-root" });
  const metaBar = el("div", { class: "meta-bar" });
  const statusEl = el("span", { class: "status status-draft" });
  statusEl.appendChild(el("span", { class: "dot" }));
  statusEl.appendChild(document.createTextNode("draft"));
  const whenEl = el("span", { class: "meta-when" });
  const idEl = el("span", { class: "meta-id" });
  // Shell-level utility actions (edit, close) live in this top-right zone
  // as icon-only buttons. The footer is reserved for commitment actions
  // (Save/Cancel), so the user never has to hunt for them while editing.
  const headerActions = el("div", { class: "header-actions" });
  metaBar.appendChild(statusEl);
  metaBar.appendChild(whenEl);
  metaBar.appendChild(idEl);
  metaBar.appendChild(headerActions);
  const tabsEl = el("div", { class: "tabs" });
  const cardHost = el("div", { class: "card-host" });
  const errorHost = el("div", { class: "error-host" });
  errorHost.style.display = "none";
  const actionsEl = el("div", { class: "actions footer-actions" });
  root.appendChild(metaBar);
  root.appendChild(tabsEl);
  root.appendChild(cardHost);
  root.appendChild(errorHost);
  root.appendChild(actionsEl);
  container.appendChild(root);

  function targetPlatforms(): Platform[] {
    if (post.platforms && post.platforms.length > 0) {
      return post.platforms.filter((p): p is Platform => PLATFORMS.includes(p as Platform));
    }
    return ["linkedin"];
  }

  function platformText(p: string): string {
    if (post.platformTexts && post.platformTexts[p]) return post.platformTexts[p];
    return post.text || "";
  }

  function attachedMedia(): string[] {
    return post.mediaUrls || post.media || [];
  }

  function postId(): string | null {
    return post.id || post.postId || null;
  }

  function postWorkspaceId(): string | undefined {
    return post.workspaceId || undefined;
  }

  /** Pull a human-readable error string out of a tools/call response. */
  function describeToolError(result: unknown): string | null {
    const params = (result ?? {}) as ToolResultParams & { isError?: boolean };
    const sc = params.structuredContent as { error?: string } | undefined;
    if (sc && typeof sc.error === "string" && sc.error) return sc.error;
    const tc = params.content?.find((c) => c.type === "text");
    if (tc && typeof tc.text === "string") {
      try {
        const parsed = JSON.parse(tc.text) as { error?: string };
        if (parsed?.error) return parsed.error;
      } catch { /* not JSON */ }
      if (params.isError) return tc.text;
    }
    return null;
  }

  function canEdit(): boolean {
    if (!editable) return false;
    if (!postId()) return false;
    const status = (post.status || "draft").toLowerCase();
    return status === "draft" || status === "scheduled";
  }

  function renderMetaBar() {
    const status = (post.status || "draft").toLowerCase();
    statusEl.className = "status status-" + status;
    statusEl.innerHTML = "";
    statusEl.appendChild(el("span", { class: "dot" }));
    statusEl.appendChild(document.createTextNode(status));
    whenEl.textContent =
      formatWhen(post.publishedAt, "Published") ||
      formatWhen(post.scheduledFor, "Scheduled") || "";
    const id = postId();
    idEl.textContent = id ? "#" + id.slice(0, 8) : "";
  }

  function renderTabs() {
    tabsEl.innerHTML = "";
    const targets = targetPlatforms();
    // Hide tabs only when there's nothing to switch between. During editing with
    // multiple platforms, keep them visible so the user can pick which platform's
    // copy they're editing — otherwise a single textarea silently rewrites every
    // platform's text via the base field.
    if (targets.length <= 1) {
      tabsEl.style.display = "none";
      return;
    }
    tabsEl.style.display = "";
    for (const p of targets) {
      const btn = el("button", {
        class: "tab" + (p === activePlatform ? " active" : ""),
        type: "button",
      }, PLATFORM_LABEL[p] || p);
      btn.addEventListener("click", () => {
        activePlatform = p;
        renderTabs();
        renderCard();
      });
      tabsEl.appendChild(btn);
    }
  }

  function renderMedia(host: HTMLElement) {
    const urls = attachedMedia();
    const editable = canEdit();

    // Editable posts (draft/scheduled) render a compose-style horizontal
    // strip of media tiles + a trailing "Add media" tile. Non-editable
    // posts keep the static collage that mimics the published-post look.
    if (editable) {
      renderMediaStrip(host, urls);
      return;
    }
    if (urls.length === 0) return;
    const previews = post.mediaPreviews || [];
    const cols = Math.min(urls.length, 4);
    const row = el("div", { class: `media-row cols-${cols}` });
    const visible = urls.slice(0, 4);
    const allItems: LightboxItem[] = urls.map((u, idx) => ({
      url: u,
      preview: previews[idx] ?? mediaPreviewByUrl.get(u) ?? null,
    }));
    visible.forEach((url, i) => {
      const isVid = isVideo(url);
      const cell = el("div", { class: "media-cell clickable" + (isVid ? " video" : "") });
      // Sandbox iframes (e.g. Claude.ai) enforce a strict CSP:
      // `img-src 'self' data: blob: https://assets.claude.ai`. We can never
      // load the original Firebase URL inside the iframe — only the inlined
      // data: URL works. If we don't have a preview (videos with no cached
      // thumb, oversized images, fetch failures), fall back to a labeled
      // placeholder instead of triggering a CSP error.
      const preview = previews[i] ?? mediaPreviewByUrl.get(url);
      if (preview) {
        cell.appendChild(el("img", { src: preview, alt: "" }));
      } else {
        const label = isVid ? "VIDEO" : isPdf(url) ? "PDF" : "FILE";
        cell.appendChild(el("div", { class: "media-cell-placeholder" }, label));
      }
      if (i === 3 && urls.length > 4) {
        cell.appendChild(el("div", { class: "media-more" }, `+${urls.length - 4}`));
      }
      if (isVid) {
        // Video cells: skip the lightbox — playback can't happen inside the
        // iframe. Cell click + corner icon both ask the host to open the URL
        // in the user's browser, where the native player handles it.
        const openBtn = el(
          "button",
          { class: "media-open-external", type: "button", title: "Open video" },
        ) as HTMLButtonElement;
        openBtn.innerHTML = ICON_OPEN_EXTERNAL;
        openBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          void openVideoUrl(url);
        });
        cell.appendChild(openBtn);
        cell.addEventListener("click", () => { void openVideoUrl(url); });
      } else {
        cell.addEventListener("click", () => openLightbox(allItems, i));
      }
      row.appendChild(cell);
    });
    host.appendChild(row);
  }

  function renderMediaStrip(host: HTMLElement, urls: string[]) {
    const previews = post.mediaPreviews || [];
    const strip = el("div", { class: "media-strip" });
    const allItems: LightboxItem[] = urls.map((u, idx) => ({
      url: u,
      preview: previews[idx] ?? mediaPreviewByUrl.get(u) ?? null,
    }));
    urls.forEach((url, i) => {
      const isVid = isVideo(url);
      const cell = el("div", { class: "media-strip-cell clickable" + (isVid ? " video" : "") });
      const preview = previews[i] ?? mediaPreviewByUrl.get(url);
      if (preview) {
        cell.appendChild(el("img", { src: preview, alt: "" }));
      } else {
        const label = isVid ? "VIDEO" : isPdf(url) ? "PDF" : "FILE";
        cell.appendChild(el("div", { class: "media-strip-placeholder" }, label));
      }
      cell.addEventListener("click", (e) => {
        const target = e.target as HTMLElement;
        if (target.closest(".media-strip-remove") || target.closest(".media-open-external")) return;
        if (isVid) {
          void openVideoUrl(url);
          return;
        }
        openLightbox(allItems, i);
      });
      if (isVid) {
        // Video cells in the editable strip: open-link sits top-LEFT so it
        // doesn't collide with the existing remove (×) button on the right.
        const openBtn = el(
          "button",
          { class: "media-open-external strip", type: "button", title: "Open video" },
        ) as HTMLButtonElement;
        openBtn.innerHTML = ICON_OPEN_EXTERNAL;
        openBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          void openVideoUrl(url);
        });
        cell.appendChild(openBtn);
      }
      const remove = el(
        "button",
        { class: "media-strip-remove", type: "button", title: "Remove" },
        "×",
      ) as HTMLButtonElement;
      remove.addEventListener("click", (e) => {
        e.stopPropagation();
        void detachMedia(url);
      });
      cell.appendChild(remove);
      strip.appendChild(cell);
    });

    const addBtn = el(
      "button",
      { class: "media-strip-add", type: "button", title: "Add media" },
    ) as HTMLButtonElement;
    addBtn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>';
    addBtn.appendChild(el("span", { class: "media-strip-add-label" }, "Add media"));
    addBtn.addEventListener("click", () => { void openMediaPicker(); });
    strip.appendChild(addBtn);

    host.appendChild(strip);
  }

  async function detachMedia(url: string) {
    const next = attachedMedia().filter((u) => u !== url);
    await commitMediaUrls(next);
  }

  function renderCard() {
    cardHost.innerHTML = "";
    const platform = activePlatform || "linkedin";
    const card = el("div", {
      class: "card" + (isEditing ? " editing" : ""),
      "data-platform": platform,
    });

    // Head — populated from the connected social account when available;
    // falls back to "Your account / @you" placeholders before list_social_accounts
    // resolves (or when no account is connected for this platform yet).
    const head = el("div", { class: "card-head" });
    const account = accounts.find((a) => a.platform === platform);
    const avatar = el("div", { class: "avatar" });
    const avatarSrc = account?.profileImageDataUrl || account?.profileImageUrl;
    if (avatarSrc) {
      const img = el("img", {
        src: avatarSrc,
        alt: account?.accountName || account?.accountHandle || platform,
      }) as HTMLImageElement;
      img.onerror = () => { img.remove(); };
      avatar.appendChild(img);
    }
    head.appendChild(avatar);
    const meta = el("div", {});
    const authorName = account?.accountName?.trim() || "Your account";
    const handleStr = account?.accountHandle?.trim();
    const authorSub = handleStr
      ? (handleStr.startsWith("@") ? handleStr : "@" + handleStr)
      : platformHandle(platform);
    meta.appendChild(el("div", { class: "author" }, authorName));
    meta.appendChild(el("div", { class: "author-sub" }, authorSub));
    head.appendChild(meta);
    head.appendChild(el("div", { class: "platform-badge", "data-platform": platform }, PLATFORM_LABEL[platform] || platform));
    card.appendChild(head);

    // Body
    const body = el("div", { class: "card-body" });
    const draft = editDraft;
    const editing = isEditing && draft !== null;
    const hasPerPlatform = editing
      ? Object.values(draft!.platformTexts).some((v) => v && v.trim())
      : Boolean(post.platformTexts && Object.values(post.platformTexts).some((v) => v && v.trim()));
    // When the post targets multiple platforms, every edit must be scoped to the
    // active tab — otherwise typing on one platform rewrites the base text and
    // silently changes the copy on every other platform too.
    const editPerPlatform = editing && (hasPerPlatform || targetPlatforms().length > 1);

    let charSpan: HTMLElement | null = null;

    if (editing) {
      const initialText = editPerPlatform
        ? (draft!.platformTexts[platform] ?? draft!.text ?? "")
        : draft!.text;
      const ta = el("textarea", {
        class: "body-text body-text-edit",
        rows: "1",
        placeholder: "Write your post…",
      }) as HTMLTextAreaElement;
      ta.value = initialText;
      ta.addEventListener("input", () => {
        if (editPerPlatform) draft!.platformTexts[platform] = ta.value;
        else draft!.text = ta.value;
        autosize(ta);
        if (charSpan) charSpan.textContent = `${ta.value.length} chars`;
      });
      body.appendChild(ta);
      requestAnimationFrame(() => autosize(ta));

      const tagInput = el("input", {
        class: "hashtags hashtags-edit",
        type: "text",
        placeholder: "#tag1 #tag2",
      }) as HTMLInputElement;
      tagInput.value = draft!.hashtags
        ? draft!.hashtags
            .split(/[\s,]+/)
            .map((t) => t.replace(/^#+/, "").trim())
            .filter(Boolean)
            .map((t) => "#" + t)
            .join(" ")
        : "";
      tagInput.addEventListener("input", () => {
        draft!.hashtags = tagInput.value;
      });
      body.appendChild(tagInput);
    } else {
      const text = platformText(platform);
      const textEl = el("div", { class: "body-text" + (text.trim() ? "" : " empty") });
      textEl.textContent = text.trim() || "(no caption)";
      body.appendChild(textEl);
      if (post.hashtags && post.hashtags.length > 0 && !text.includes("#")) {
        const tags = post.hashtags.map((h) => (h.startsWith("#") ? h : "#" + h)).join(" ");
        body.appendChild(el("div", { class: "hashtags" }, tags));
      }
    }

    renderMedia(body);
    card.appendChild(body);

    // Foot
    const foot = el("div", { class: "card-foot" });
    const currentText = editing
      ? (hasPerPlatform ? (draft!.platformTexts[platform] || draft!.text || "") : draft!.text)
      : platformText(platform);
    charSpan = el("span", {}, `${currentText.length} chars`);
    foot.appendChild(charSpan);

    const showOptimized =
      (editing && hasPerPlatform && draft!.platformTexts[platform]) ||
      (!editing && post.optimizePerPlatform && post.platformTexts && post.platformTexts[platform]);
    if (showOptimized) foot.appendChild(el("span", {}, "· optimized for this platform"));

    if (editing) {
      foot.appendChild(el("span", { class: "foot-spacer" }));
      foot.appendChild(el("span", { class: "sched-label" }, "Schedule"));
      const schedInput = el("input", {
        class: "sched-input",
        type: "datetime-local",
        title: "Scheduled for (leave empty to keep as draft)",
      }) as HTMLInputElement;
      schedInput.value = draft!.scheduledFor;
      schedInput.addEventListener("input", () => {
        draft!.scheduledFor = schedInput.value;
      });
      foot.appendChild(schedInput);
      if (draft!.scheduledFor) {
        const clear = el("button", { class: "sched-clear", type: "button", title: "Clear schedule" }, "×") as HTMLButtonElement;
        clear.addEventListener("click", () => {
          draft!.scheduledFor = "";
          render();
        });
        foot.appendChild(clear);
      }
    }
    card.appendChild(foot);
    cardHost.appendChild(card);
  }

  function renderError() {
    errorHost.innerHTML = "";
    if (isEditing && saveError) {
      errorHost.style.display = "";
      errorHost.appendChild(el("div", { class: "editor-error" }, saveError));
    } else {
      errorHost.style.display = "none";
    }
  }

  // SVG icon factory. Inline SVG keeps the iframe self-contained (no
  // icon-font dependency) and inherits currentColor so the same path
  // works in light + dark mode.
  function svgIcon(d: string, viewBox = "0 0 24 24"): SVGElement {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
    return svg;
  }

  function iconButton(
    label: string,
    icon: SVGElement,
    onClick: () => void,
    variant: "" | "danger" = "",
  ): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "icon-btn" + (variant ? " icon-btn-" + variant : "");
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.appendChild(icon);
    btn.addEventListener("click", onClick);
    return btn;
  }

  const ICON_PENCIL_D = "M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z";
  const ICON_CLOSE_D = "M18 6L6 18M6 6l12 12";
  const ICON_UPLOAD_D = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12";

  function renderHeaderActions() {
    headerActions.innerHTML = "";
    // While editing, hide shell-level actions — the only relevant
    // controls are Save/Cancel in the footer. Prevents accidental
    // "close modal" clicks from discarding in-progress edits.
    if (isEditing) return;
    if (canEdit()) {
      headerActions.appendChild(
        iconButton("Edit", svgIcon(ICON_PENCIL_D), startEdit),
      );
    }
    if (opts.onClose) {
      headerActions.appendChild(
        iconButton("Close", svgIcon(ICON_CLOSE_D), () => opts.onClose!()),
      );
    }
  }

  function renderActions() {
    actionsEl.innerHTML = "";
    if (!isEditing) {
      // Hide the footer entirely when idle — utility actions moved to the
      // header zone. Keeping an empty row would still consume vertical
      // space via `margin-top`, so toggle display instead.
      actionsEl.style.display = "none";
      return;
    }
    actionsEl.style.display = "";
    const cancel = el("button", { class: "btn", type: "button" }, "Cancel") as HTMLButtonElement;
    cancel.disabled = isSaving;
    cancel.addEventListener("click", cancelEdit);
    actionsEl.appendChild(cancel);
    const save = el("button", { class: "btn btn-primary", type: "button" }, isSaving ? "Saving…" : "Save") as HTMLButtonElement;
    save.disabled = isSaving;
    save.addEventListener("click", () => { void saveEdits(); });
    actionsEl.appendChild(save);
  }

  // ── Media picker ────────────────────────────────────────────────────
  // Overlay shown when the user clicks the "Add media" tile in the
  // inline media strip. Lists their workspace media library, lets them
  // attach unattached items and detach attached ones. Each click drives
  // through `commitMediaUrls`, which updates the strip + checkmarks
  // optimistically and persists via attach_media in the background —
  // rapid toggles collapse into a single final write.

  interface MediaPickerItem {
    id?: string;
    mediaId?: string;
    url: string;
    previewDataUrl?: string;
    name?: string;
    type?: string;
  }

  let pickerEl: HTMLElement | null = null;
  let pickerBusy = false;
  // Reference to the hidden <input type="file"> so the in-grid upload tile
  // can forward its click — iframe sandboxes only let us open the OS file
  // dialog directly from a click handler on the real input element.
  let pickerFileInput: HTMLInputElement | null = null;

  function closeMediaPicker() {
    if (pickerEl) {
      pickerEl.remove();
      pickerEl = null;
    }
    pickerFileInput = null;
    pickerBusy = false;
  }

  // 10 MB ceiling — base64 over MCP chokes on big payloads. Matches the
  // size the upload_media tool advertises for image inputs.
  const MAX_LOCAL_UPLOAD_BYTES = 10 * 1024 * 1024;

  async function openMediaPicker() {
    if (pickerEl || !canEdit()) return;
    const id = postId();
    if (!id) return;

    pickerEl = el("div", { class: "media-picker", "data-mcp-modal": "" });
    const head = el("div", { class: "media-picker-head" });
    head.appendChild(el("div", { class: "media-picker-title" }, "Attach media"));

    // Hidden file input lives inside the picker so the upload tile in the
    // grid can forward clicks to it. MCP-app iframes can't open OS file
    // dialogs except from a real <input type="file"> click event.
    const fileInput = el("input", {
      type: "file",
      accept: "image/*,video/*,application/pdf",
      style: "display:none",
    }) as HTMLInputElement;
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (file) void uploadFromLocal(file);
    });
    head.appendChild(fileInput);
    pickerFileInput = fileInput;

    // Close affordance is the same icon-button vocabulary as the post-card
    // header — utility actions stay subtle and uniform across surfaces.
    const closeBtn = iconButton("Close", svgIcon(ICON_CLOSE_D), closeMediaPicker);
    head.appendChild(closeBtn);
    pickerEl.appendChild(head);

    const body = el("div", { class: "media-picker-body" });
    body.appendChild(el("div", { class: "media-picker-status" }, "Loading…"));
    pickerEl.appendChild(body);
    root.appendChild(pickerEl);

    await refreshPickerLibrary(body);
  }

  // Fetch the workspace media library and re-render the grid into `body`.
  // Used both on initial open and after a local upload completes.
  async function refreshPickerLibrary(body: HTMLElement) {
    try {
      // No media_type filter on purpose: stricter filtering at the Firestore
      // layer hides any item whose `type` field doesn't exactly match the
      // current MCP schema (older docs, mime-typed values, etc.). The host
      // can still attach any kind of file, so we trust the library's own
      // contents and let users see everything they uploaded.
      const args: Record<string, unknown> = { limit: 50 };
      const wid = postWorkspaceId();
      if (wid) args.workspace_id = wid;
      const result = await callServerTool<{
        structuredContent?: { media?: MediaPickerItem[]; error?: string };
        content?: Array<{ type: string; text?: string }>;
        isError?: boolean;
      }>("list_media", args);
      const errMsg = describeToolError(result);
      if (errMsg) {
        body.innerHTML = "";
        body.appendChild(el("div", { class: "media-picker-status error" }, errMsg));
        return;
      }
      const items = extractMediaItems(result);
      renderPickerGrid(body, items);
    } catch (err) {
      console.error("[antwork post-card] list_media failed:", err);
      body.innerHTML = "";
      const msg = err instanceof Error ? err.message : "Couldn't load media library.";
      body.appendChild(el("div", { class: "media-picker-status error" }, msg));
    }
  }

  function extractMediaItems(raw: unknown): MediaPickerItem[] {
    const params = (raw ?? {}) as ToolResultParams;
    const sc = params.structuredContent as { media?: MediaPickerItem[] } | undefined;
    if (sc && Array.isArray(sc.media)) return sc.media;
    const tc = params.content?.find((c) => c.type === "text");
    if (tc && typeof tc.text === "string") {
      try {
        const parsed = JSON.parse(tc.text) as { media?: MediaPickerItem[] };
        if (Array.isArray(parsed.media)) return parsed.media;
      } catch { /* not JSON */ }
    }
    return [];
  }

  // Read a File as a base64 string (no `data:` prefix — upload_media wants
  // the raw payload).
  function readFileAsBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error("read failed"));
      reader.onload = () => {
        const result = reader.result;
        if (typeof result !== "string") {
          reject(new Error("unexpected reader result"));
          return;
        }
        const comma = result.indexOf(",");
        resolve(comma === -1 ? result : result.slice(comma + 1));
      };
      reader.readAsDataURL(file);
    });
  }

  async function uploadFromLocal(file: File) {
    if (pickerBusy || !pickerEl) return;
    const id = postId();
    if (!id) return;

    const body = pickerEl.querySelector(".media-picker-body") as HTMLElement | null;
    if (!body) return;

    if (file.size > MAX_LOCAL_UPLOAD_BYTES) {
      const banner = el(
        "div",
        { class: "media-picker-status error" },
        `File is too large (${Math.round(file.size / 1024 / 1024)} MB). Max 10 MB.`,
      );
      body.prepend(banner);
      setTimeout(() => banner.remove(), 4000);
      return;
    }

    pickerBusy = true;
    body.classList.add("busy");
    body.innerHTML = "";

    const mime = file.type || "application/octet-stream";
    const isVideoFile = mime.startsWith("video/");
    const isImageFile = mime.startsWith("image/");
    const isPdfFile = mime === "application/pdf";

    // Generate a local preview before kicking off the upload so the
    // uploading state shows the actual file the user picked, and so we have
    // a thumbnail to stash for the picker tile once the upload lands.
    let localPreview: string | null = null;
    if (isVideoFile) localPreview = await videoThumbnail(file);
    else if (isImageFile) localPreview = await imageThumbnail(file);

    const overlay = el("div", { class: "media-upload-overlay" });
    const previewWrap = el("div", { class: "media-upload-preview" });
    if (localPreview) {
      previewWrap.appendChild(el("img", { src: localPreview, alt: file.name }));
    } else {
      const placeholderLabel = isVideoFile ? "VIDEO" : isPdfFile ? "PDF" : "FILE";
      previewWrap.appendChild(el("div", { class: "media-upload-placeholder" }, placeholderLabel));
    }
    const spinner = el("div", { class: "media-upload-spinner" });
    spinner.setAttribute("aria-hidden", "true");
    previewWrap.appendChild(spinner);
    overlay.appendChild(previewWrap);
    overlay.appendChild(el("div", { class: "media-upload-name" }, file.name));
    overlay.appendChild(el("div", { class: "media-upload-meta" }, `${formatBytes(file.size)} · Uploading…`));
    body.appendChild(overlay);

    const wid = postWorkspaceId();
    try {
      const base64 = await readFileAsBase64(file);
      const uploadArgs: Record<string, unknown> = { image_base64: base64, mime_type: mime };
      if (wid) uploadArgs.workspace_id = wid;
      // For videos, hand the locally-captured first-frame thumbnail to the
      // server so list_media can return a real preview going forward —
      // no server-side ffmpeg decode required on the next picker open.
      if (isVideoFile && localPreview) {
        const comma = localPreview.indexOf(",");
        const stripped = comma === -1 ? localPreview : localPreview.slice(comma + 1);
        uploadArgs.thumbnail_base64 = stripped;
      }
      const result = await callServerTool<unknown>("upload_media", uploadArgs);

      const errMsg = describeToolError(result);
      if (errMsg) throw new Error(errMsg);
      // Some hosts pass `url` through structuredContent, others wrap the
      // tool's JSON inside `content[0].text`. Cover both — checking only one
      // was the source of the spurious "Upload returned no URL" message.
      const payload = readResultPayload(result);
      const uploadedUrl = typeof payload.url === "string" ? payload.url : "";
      if (!uploadedUrl) throw new Error("Upload returned no URL.");

      // Stash the locally-derived thumbnail so the picker tile and inline
      // strip render it immediately — the server's list_media doesn't inline
      // previews for videos, so without this they'd revert to the "VIDEO"
      // placeholder after refresh.
      if (localPreview) mediaPreviewByUrl.set(uploadedUrl, localPreview);

      // Auto-attach the uploaded file to the post so the user doesn't have
      // to click a second time after upload. commitMediaUrls is optimistic
      // and serialized; we don't need to await get_post.
      const next = [...attachedMedia(), uploadedUrl];
      pickerBusy = false;
      body.classList.remove("busy");
      void commitMediaUrls(next);
      await refreshPickerLibrary(body);
    } catch (err) {
      console.error("[antwork post-card] upload_media failed:", err);
      pickerBusy = false;
      body.classList.remove("busy");
      // Re-render the library first so the picker still works, then prepend
      // the error so it doesn't get clobbered by the refresh.
      await refreshPickerLibrary(body);
      const msg = err instanceof Error && err.message ? err.message : "Upload failed.";
      const banner = el("div", { class: "media-picker-status error" }, msg);
      body.prepend(banner);
    }
  }

  // Build the dashed "From computer" tile that lives as the first cell in
  // the picker grid. Clicking it forwards to the hidden file input so the
  // OS file dialog opens — keeps upload contextually near the library and
  // removes the chunky header button.
  function buildUploadTile(): HTMLButtonElement {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "media-picker-tile media-picker-tile-upload";
    tile.title = "Upload from your computer";
    tile.setAttribute("aria-label", "Upload from your computer");
    tile.appendChild(svgIcon(ICON_UPLOAD_D));
    tile.appendChild(el("span", { class: "media-picker-tile-upload-label" }, "From computer"));
    tile.addEventListener("click", () => { pickerFileInput?.click(); });
    return tile;
  }

  function renderPickerGrid(body: HTMLElement, items: MediaPickerItem[]) {
    body.innerHTML = "";
    const grid = el("div", { class: "media-picker-grid" });
    grid.appendChild(buildUploadTile());
    if (items.length === 0) {
      body.appendChild(grid);
      body.appendChild(
        el(
          "div",
          { class: "media-picker-status media-picker-status-hint" },
          "Your library is empty — upload a file to get started.",
        ),
      );
      return;
    }
    const attached = new Set(attachedMedia());
    for (const item of items) {
      // Cache the tile's preview by URL so attaching it later can paint the
      // strip thumbnail without another server fetch.
      if (item.previewDataUrl) {
        mediaPreviewByUrl.set(item.url, item.previewDataUrl);
      }
      const tile = el("button", {
        class: "media-picker-tile" + (attached.has(item.url) ? " attached" : ""),
        type: "button",
      }) as HTMLButtonElement;
      tile.dataset.url = item.url;
      const itemType = (item.type || "").toLowerCase();
      // Sandbox iframes block cross-origin <img src> (host CSP usually only
      // allows `data:` and `blob:`). Use the inlined preview when it exists;
      // otherwise show a labeled placeholder. Never fall back to the Firebase
      // URL — it'll just trigger a CSP error in the host. The cache also
      // surfaces thumbnails captured client-side at upload time, which is the
      // only way videos get a preview at all (server list_media skips them).
      const tilePreview = item.previewDataUrl || mediaPreviewByUrl.get(item.url);
      if (tilePreview) {
        tile.appendChild(el("img", { src: tilePreview, alt: item.name || "" }));
        if (itemType === "video") {
          tile.appendChild(el("div", { class: "media-picker-play" }, "▶"));
        }
      } else {
        const label =
          itemType === "video" ? "VIDEO" :
          itemType === "document" ? "PDF" :
          itemType === "image" ? "IMG" : "FILE";
        tile.appendChild(el("div", { class: "media-picker-placeholder" }, label));
      }
      if (attached.has(item.url)) {
        tile.appendChild(el("div", { class: "media-picker-check" }, "✓"));
      }
      tile.addEventListener("click", () => { void togglePickerItem(item); });
      grid.appendChild(tile);
    }
    body.appendChild(grid);
  }

  async function togglePickerItem(item: MediaPickerItem) {
    const current = attachedMedia();
    const isAttached = current.includes(item.url);
    const next = isAttached
      ? current.filter((u) => u !== item.url)
      : [...current, item.url];
    // Stash the picker tile's preview so the strip can render it instantly
    // when attaching — no get_post round-trip required.
    if (item.previewDataUrl) {
      mediaPreviewByUrl.set(item.url, item.previewDataUrl);
    }
    await commitMediaUrls(next);
  }

  function render() {
    renderMetaBar();
    renderHeaderActions();
    renderTabs();
    renderCard();
    renderError();
    renderActions();
  }

  function startEdit() {
    if (!canEdit()) return;
    isEditing = true;
    saveError = null;
    editDraft = {
      text: post.text || "",
      platformTexts: { ...(post.platformTexts || {}) },
      hashtags: (post.hashtags || []).map((h) => (h.startsWith("#") ? h.slice(1) : h)).join(" "),
      scheduledFor: post.scheduledFor ? toLocalDatetime(post.scheduledFor) : "",
    };
    render();
  }

  function cancelEdit() {
    if (isSaving) return;
    isEditing = false;
    editDraft = null;
    saveError = null;
    render();
  }

  async function saveEdits() {
    if (!editDraft || isSaving) return;
    const id = postId();
    if (!id) return;
    isSaving = true;
    saveError = null;
    render();

    try {
      const args: Record<string, unknown> = { post_id: id };
      args.text = editDraft.text;

      const trimmedPt: Record<string, string> = {};
      for (const [k, v] of Object.entries(editDraft.platformTexts)) {
        if (v && v.trim()) trimmedPt[k] = v;
      }
      if (Object.keys(trimmedPt).length > 0) args.platform_texts = trimmedPt;

      const tags = editDraft.hashtags
        .split(/[\s,]+/)
        .map((t) => t.replace(/^#+/, "").trim())
        .filter(Boolean);
      args.hashtags = tags;

      if (editDraft.scheduledFor) {
        const iso = fromLocalDatetime(editDraft.scheduledFor);
        if (iso) args.scheduled_for = iso;
      }

      const result = await callServerTool<unknown>("update_post", args);
      const errMsg = readToolError(result);
      if (errMsg) throw new Error(errMsg);

      // update_post now returns the freshly persisted post inline, so we
      // skip the extra get_post round-trip that used to follow every save.
      const fresh = extractPost(result);
      if (fresh) {
        isEditing = false;
        editDraft = null;
        applyData(fresh);
        opts.onSaved?.(fresh);
        return;
      }

      // Fallback — apply local draft optimistically
      const optimistic: PostPayload = {
        ...post,
        text: editDraft.text,
        hashtags: tags,
        platformTexts: Object.keys(trimmedPt).length > 0 ? trimmedPt : post.platformTexts,
        scheduledFor: editDraft.scheduledFor ? fromLocalDatetime(editDraft.scheduledFor) || post.scheduledFor : post.scheduledFor,
        status: editDraft.scheduledFor ? "scheduled" : post.status,
      };
      isEditing = false;
      editDraft = null;
      applyData(optimistic);
      opts.onSaved?.(optimistic);
    } catch (e) {
      saveError = e instanceof Error ? e.message : String(e);
    } finally {
      isSaving = false;
      render();
    }
  }

  function applyData(p: PostPayload) {
    post = p;
    // Stash any inlined previews from this payload so later commits can
    // restore the thumbnail without a get_post round-trip.
    const urls = p.mediaUrls || p.media || [];
    const previews = p.mediaPreviews || [];
    urls.forEach((u, i) => {
      const pv = previews[i];
      if (u && pv) mediaPreviewByUrl.set(u, pv);
    });
    const targets = targetPlatforms();
    activePlatform = targets[0] || "linkedin";
    render();
  }

  // Refresh the picker tiles' attached/checkmark state in place — used after
  // an optimistic commit so checkmarks flip instantly without rebuilding the
  // grid (which would lose scroll position).
  function refreshPickerChecks() {
    if (!pickerEl) return;
    const attached = new Set(attachedMedia());
    const tiles = pickerEl.querySelectorAll<HTMLButtonElement>(".media-picker-tile");
    tiles.forEach((tile) => {
      const url = tile.dataset.url || "";
      const isAttached = attached.has(url);
      tile.classList.toggle("attached", isAttached);
      const existing = tile.querySelector(".media-picker-check");
      if (isAttached && !existing) {
        tile.appendChild(el("div", { class: "media-picker-check" }, "✓"));
      } else if (!isAttached && existing) {
        existing.remove();
      }
    });
  }

  // Optimistic + serialized media commit. Replaces the post's attached
  // media with `next`, updates the local card + picker checkmarks
  // immediately, then drains pending writes via attach_media so the latest
  // user-chosen list always wins on the server.
  async function commitMediaUrls(next: string[]) {
    const id = postId();
    if (!id) return;

    // Optimistic local update: rebuild mediaPreviews from the cache so any
    // URL we've seen before (current post + picker library) keeps its
    // thumbnail in the strip.
    const previews = next.map((u) => mediaPreviewByUrl.get(u) ?? null);
    applyData({ ...post, mediaUrls: next, mediaPreviews: previews });
    refreshPickerChecks();

    pendingMediaUrls = next;
    if (attachInFlight) return;
    attachInFlight = true;
    let allWritesSucceeded = true;
    try {
      while (pendingMediaUrls !== null) {
        const desired = pendingMediaUrls;
        pendingMediaUrls = null;
        try {
          const wid = postWorkspaceId();
          const args: Record<string, unknown> = { post_id: id, media_urls: desired };
          if (wid) args.workspace_id = wid;
          const result = await callServerTool<unknown>("attach_media", args);
          const errMsg = describeToolError(result);
          if (errMsg) throw new Error(errMsg);
        } catch (err) {
          allWritesSucceeded = false;
          console.error("[antwork post-card] attach_media failed:", err);
          if (pickerEl) {
            const body = pickerEl.querySelector(".media-picker-body") as HTMLElement | null;
            if (body) {
              const msg = err instanceof Error && err.message ? err.message : "Couldn't update attachments.";
              const banner = el("div", { class: "media-picker-status error" }, msg);
              body.prepend(banner);
              setTimeout(() => banner.remove(), 5000);
            }
          }
          // Stop draining on failure — keep optimistic state visible so the
          // user can retry without losing their work.
          break;
        }
      }
      if (allWritesSucceeded) opts.onSaved?.(post);
    } finally {
      attachInFlight = false;
    }
  }

  applyData(initial);

  // Lazily enrich the card with the user's connected social accounts so the
  // author block shows their real avatar / name / handle instead of the
  // "Your account" placeholder. Silent: if the call fails or there's no
  // matching account, the card keeps the placeholder.
  void (async () => {
    try {
      const result = await callServerTool<{
        structuredContent?: { accounts?: SocialAccount[] };
        content?: Array<{ type: string; text?: string }>;
      }>("list_social_accounts", {});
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
          } catch { /* not JSON */ }
        }
      }
      if (list.length === 0) return;
      accounts = list;
      // Re-render only the card head + tabs; meta/actions don't depend on accounts.
      renderCard();
    } catch {
      /* keep placeholder */
    }
  })();

  return {
    update(p) { applyData(p); },
    destroy() { container.innerHTML = ""; },
  };
}
