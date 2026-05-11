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
import { callServerTool } from "./ui-bridge";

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
  metaBar.appendChild(statusEl);
  metaBar.appendChild(whenEl);
  metaBar.appendChild(idEl);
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
    visible.forEach((url, i) => {
      const isVid = isVideo(url);
      const cell = el("div", { class: "media-cell" + (isVid ? " video" : "") });
      // Sandbox iframes (e.g. Claude.ai) enforce a strict CSP:
      // `img-src 'self' data: blob: https://assets.claude.ai`. We can never
      // load the original Firebase URL inside the iframe — only the inlined
      // data: URL works. If the server didn't inline a preview (videos,
      // oversized images, fetch failures), fall back to a labeled placeholder
      // instead of triggering a CSP error.
      const preview = previews[i];
      if (!isVid && preview) {
        cell.appendChild(el("img", { src: preview, alt: "" }));
      } else {
        const label = isVid ? "VIDEO" : isPdf(url) ? "PDF" : "FILE";
        cell.appendChild(el("div", { class: "media-cell-placeholder" }, label));
      }
      if (i === 3 && urls.length > 4) {
        cell.appendChild(el("div", { class: "media-more" }, `+${urls.length - 4}`));
      }
      row.appendChild(cell);
    });
    host.appendChild(row);
  }

  function renderMediaStrip(host: HTMLElement, urls: string[]) {
    const previews = post.mediaPreviews || [];
    const strip = el("div", { class: "media-strip" });
    urls.forEach((url, i) => {
      const isVid = isVideo(url);
      const cell = el("div", { class: "media-strip-cell" + (isVid ? " video" : "") });
      const preview = previews[i];
      if (!isVid && preview) {
        cell.appendChild(el("img", { src: preview, alt: "" }));
      } else {
        const label = isVid ? "VIDEO" : isPdf(url) ? "PDF" : "FILE";
        cell.appendChild(el("div", { class: "media-strip-placeholder" }, label));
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

  function renderActions() {
    actionsEl.innerHTML = "";
    if (isEditing) {
      const cancel = el("button", { class: "btn", type: "button" }, "Cancel") as HTMLButtonElement;
      cancel.disabled = isSaving;
      cancel.addEventListener("click", cancelEdit);
      actionsEl.appendChild(cancel);
      const save = el("button", { class: "btn btn-primary", type: "button" }, isSaving ? "Saving…" : "Save") as HTMLButtonElement;
      save.disabled = isSaving;
      save.addEventListener("click", () => { void saveEdits(); });
      actionsEl.appendChild(save);
      return;
    }
    if (canEdit()) {
      const editBtn = el("button", { class: "btn", type: "button" }, "Edit") as HTMLButtonElement;
      editBtn.addEventListener("click", startEdit);
      actionsEl.appendChild(editBtn);
    }
    if (opts.onClose) {
      const closeBtn = el("button", { class: "btn", type: "button" }, "Close") as HTMLButtonElement;
      closeBtn.addEventListener("click", () => opts.onClose!());
      actionsEl.appendChild(closeBtn);
    }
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

  function closeMediaPicker() {
    if (pickerEl) {
      pickerEl.remove();
      pickerEl = null;
    }
    pickerBusy = false;
  }

  // 10 MB ceiling — base64 over MCP chokes on big payloads. Matches the
  // size the upload_media tool advertises for image inputs.
  const MAX_LOCAL_UPLOAD_BYTES = 10 * 1024 * 1024;

  async function openMediaPicker() {
    if (pickerEl || !canEdit()) return;
    const id = postId();
    if (!id) return;

    pickerEl = el("div", { class: "media-picker" });
    const head = el("div", { class: "media-picker-head" });
    head.appendChild(el("div", { class: "media-picker-title" }, "Attach media"));

    // Hidden file input + visible "Upload" button — MCP-app iframes can't
    // open OS file dialogs from anywhere except a real <input type="file">
    // click, so we keep the input in the DOM and forward the button click.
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

    const uploadBtn = el("button", { class: "btn", type: "button" }, "Upload from computer") as HTMLButtonElement;
    uploadBtn.addEventListener("click", () => fileInput.click());
    head.appendChild(uploadBtn);

    const closeBtn = el("button", { class: "btn", type: "button" }, "Done") as HTMLButtonElement;
    closeBtn.addEventListener("click", closeMediaPicker);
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
    body.appendChild(el("div", { class: "media-picker-status" }, `Uploading ${file.name}…`));

    const wid = postWorkspaceId();
    try {
      const base64 = await readFileAsBase64(file);
      const mime = file.type || "application/octet-stream";
      const uploadArgs: Record<string, unknown> = { image_base64: base64, mime_type: mime };
      if (wid) uploadArgs.workspace_id = wid;
      const result = await callServerTool<{
        structuredContent?: { url?: string; error?: string };
        content?: Array<{ type: string; text?: string }>;
        isError?: boolean;
      }>("upload_media", uploadArgs);

      const errMsg = describeToolError(result);
      if (errMsg) throw new Error(errMsg);
      const sc = (result?.structuredContent ?? {}) as { url?: string };
      const uploadedUrl = sc.url;
      if (!uploadedUrl) throw new Error("Upload returned no URL.");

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

  function renderPickerGrid(body: HTMLElement, items: MediaPickerItem[]) {
    body.innerHTML = "";
    if (items.length === 0) {
      body.appendChild(
        el("div", { class: "media-picker-status" }, "Your media library is empty. Upload a file to get started."),
      );
      return;
    }
    const attached = new Set(attachedMedia());
    const grid = el("div", { class: "media-picker-grid" });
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
      // URL — it'll just trigger a CSP error in the host.
      if (item.previewDataUrl) {
        tile.appendChild(el("img", { src: item.previewDataUrl, alt: item.name || "" }));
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

      const refreshed = await callServerTool<unknown>("get_post", { post_id: id });
      const fresh = extractPost(refreshed);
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
