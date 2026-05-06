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
    if (isEditing) {
      tabsEl.style.display = "none";
      return;
    }
    tabsEl.style.display = "";
    for (const p of targetPlatforms()) {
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
    if (urls.length === 0) return;
    const previews = post.mediaPreviews || [];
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
        // Prefer the inlined data: URL when available — sandbox iframes
        // block external HTTPS image loads.
        const src = previews[i] || url;
        const img = el("img", { src, alt: "" });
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

    let charSpan: HTMLElement | null = null;

    if (editing) {
      const initialText = hasPerPlatform
        ? (draft!.platformTexts[platform] ?? draft!.text ?? "")
        : draft!.text;
      const ta = el("textarea", {
        class: "body-text body-text-edit",
        rows: "1",
        placeholder: "Write your post…",
      }) as HTMLTextAreaElement;
      ta.value = initialText;
      ta.addEventListener("input", () => {
        if (hasPerPlatform) draft!.platformTexts[platform] = ta.value;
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
      const mediaBtn = el("button", { class: "btn", type: "button" }, "Media") as HTMLButtonElement;
      mediaBtn.addEventListener("click", () => { void openMediaPicker(); });
      actionsEl.appendChild(mediaBtn);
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
  // Overlay shown when the user clicks the "Media" action. Lists their
  // workspace media library, lets them attach unattached items and detach
  // attached ones. Each click hits `attach_media` with the next desired
  // list (the tool replaces the post's media URLs), then re-fetches the
  // post via `get_post` so the card updates without flicker.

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

  async function openMediaPicker() {
    if (pickerEl || !canEdit()) return;
    const id = postId();
    if (!id) return;

    pickerEl = el("div", { class: "media-picker" });
    const head = el("div", { class: "media-picker-head" });
    head.appendChild(el("div", { class: "media-picker-title" }, "Attach media"));
    const closeBtn = el("button", { class: "btn", type: "button" }, "Done") as HTMLButtonElement;
    closeBtn.addEventListener("click", closeMediaPicker);
    head.appendChild(closeBtn);
    pickerEl.appendChild(head);

    const body = el("div", { class: "media-picker-body" });
    body.appendChild(el("div", { class: "media-picker-status" }, "Loading…"));
    pickerEl.appendChild(body);
    root.appendChild(pickerEl);

    try {
      const result = await callServerTool<{
        structuredContent?: { media?: MediaPickerItem[] };
        content?: Array<{ type: string; text?: string }>;
      }>("list_media", { media_type: "image" });
      const items = extractMediaItems(result);
      renderPickerGrid(body, items);
    } catch (err) {
      console.error("[antwork post-card] list_media failed:", err);
      body.innerHTML = "";
      body.appendChild(el("div", { class: "media-picker-status error" }, "Couldn't load media library."));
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

  function renderPickerGrid(body: HTMLElement, items: MediaPickerItem[]) {
    body.innerHTML = "";
    if (items.length === 0) {
      body.appendChild(el("div", { class: "media-picker-status" }, "No images in your library yet."));
      return;
    }
    const attached = new Set(attachedMedia());
    const grid = el("div", { class: "media-picker-grid" });
    for (const item of items) {
      const tile = el("button", {
        class: "media-picker-tile" + (attached.has(item.url) ? " attached" : ""),
        type: "button",
      }) as HTMLButtonElement;
      const src = item.previewDataUrl || item.url;
      const img = el("img", { src, alt: item.name || "" });
      tile.appendChild(img);
      if (attached.has(item.url)) {
        tile.appendChild(el("div", { class: "media-picker-check" }, "✓"));
      }
      tile.addEventListener("click", () => { void togglePickerItem(item, body, items); });
      grid.appendChild(tile);
    }
    body.appendChild(grid);
  }

  async function togglePickerItem(item: MediaPickerItem, body: HTMLElement, items: MediaPickerItem[]) {
    if (pickerBusy) return;
    const id = postId();
    if (!id) return;
    const current = attachedMedia();
    const isAttached = current.includes(item.url);
    const next = isAttached
      ? current.filter((u) => u !== item.url)
      : [...current, item.url];

    pickerBusy = true;
    body.classList.add("busy");
    try {
      await callServerTool("attach_media", { post_id: id, media_urls: next });
      const refreshed = await callServerTool<unknown>("get_post", { post_id: id });
      const fresh = extractPost(refreshed);
      if (fresh) {
        applyData(fresh);
        opts.onSaved?.(fresh);
      } else {
        // Fallback: optimistically update the card so the UI reflects the change.
        applyData({ ...post, mediaUrls: next });
      }
      // Re-render the grid to flip the checkmarks.
      renderPickerGrid(body, items);
    } catch (err) {
      console.error("[antwork post-card] attach_media failed:", err);
      const banner = el("div", { class: "media-picker-status error" }, "Couldn't update attachments.");
      body.prepend(banner);
      setTimeout(() => banner.remove(), 3000);
    } finally {
      body.classList.remove("busy");
      pickerBusy = false;
    }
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
    const targets = targetPlatforms();
    activePlatform = targets[0] || "linkedin";
    render();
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
