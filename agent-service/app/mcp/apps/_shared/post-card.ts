// Antwork shared post-card component.
//
// Renders a post the way it will appear on its platform, with one status line
// under the header saying whether it can go out. The text is display-only: it
// changes in the chat (`update_post`) or in the web composer, which the
// footer's "Edit in Antwork" link opens. When `editable: true`, a draft or
// scheduled post gets the three things a card does better than chat: Add
// media, Schedule (suggested times or the picker) and Publish now.
//
// Used by post-preview/mcp-app.ts (full iframe surface) and calendar's detail
// page. Both include _shared/post-card.css for layout/styling.

import "./post-card.css";
import { callServerTool, getHostCapabilities, openLink, reportUiError, ToolResultError } from "./ui-bridge";
import { openLightbox, type LightboxItem } from "./lightbox";
import { mountDateTimePicker } from "./datetime-picker";
import { buildBackBar, buildBackButton } from "./back-bar";
import { UPLOAD_LIMITS } from "./upload-limits";
import { publishBlocker } from "./publish-blocker";
import { appendMediaThumb } from "./media-thumb";
import {
  NATIVE_PLATFORMS,
  feedLineClamp,
  nativeAuthorRow,
  nativeEngagement,
  nativeMedia,
  type NativeMediaItem,
} from "./post-native";
import { postStatusLine } from "./post-status";
import { suggestedTimes, upcomingSlots } from "./suggested-times";

export interface PostPayload {
  id?: string;
  /** The account this post is bound to, avatar included. Shipped by the
   *  single-post tools so the author block needs no `list_social_accounts`. */
  postAccount?: SocialAccount;
  postId?: string;
  workspaceId?: string;
  text?: string;
  platforms?: string[];
  /** Canonical single-account binding (new shape). When set, this is the
   *  source of truth; `platforms[0]` is kept in sync server-side as a
   *  back-compat mirror so older readers (calendar) still work. */
  accountId?: string;
  /** Platform name derived from `accountId` (linkedin, x, ...). Kept in
   *  sync server-side with `accountId`. */
  platform?: string;
  /** Opaque grouping ID linking related drafts (e.g. cross-account variants
   *  of one announcement). Set via create_post / update_post / create_campaign. */
  campaignId?: string;
  status?: string;
  scheduledFor?: string;
  publishedAt?: string;
  hashtags?: string[];
  mediaUrls?: string[];
  /** Index-aligned with mediaUrls; null when no inline preview available. */
  mediaPreviews?: (string | null)[];
  media?: string[];
  /** @deprecated Legacy multi-platform variant store. Single-account posts only have `text`. */
  platformTexts?: Record<string, string>;
  /** Server-normalized per-platform publish result. Single-account posts
   *  carry one entry: { status, postId?, publishedUrl?, errorMessage?, ... }. */
  platformStatus?: Record<string, PlatformStatusEntry>;
  /** Interpreted engagement, attached by `get_post` for a published post.
   *  Already run through the metric model server-side — see `metricCell`. */
  metricCells?: Record<string, MetricCell>;
  /** When those counters were last read, ISO. */
  metricsFetchedAt?: string | null;
  /** Per-account platform settings, as stored: `{ [accountId]: {...} }`. */
  platformMetadata?: Record<string, Record<string, unknown>>;
  /** The settings this post's platform offers, built by the server's
   *  `platform_options.describe` so the card and the model read one schema. */
  platformOptions?: PlatformOptionsBlock | null;
  /** The post open in the web composer, built by the server. The card's
   *  "Edit in Antwork" link: text changes happen there or in chat. */
  editUrl?: string;
}

export interface PlatformOptionField {
  key: string;
  label: string;
  type: "enum" | "bool" | "text";
  options?: { value: string; label: string }[];
  default?: unknown;
  maxLength?: number;
  placeholder?: string;
}

export interface PlatformOptionsBlock {
  platform: string;
  fields: PlatformOptionField[];
  values: Record<string, unknown>;
}

interface TikTokCreatorInfo {
  privacyLevelOptions: string[];
  commentDisabled: boolean;
  duetDisabled?: boolean;
  stitchDisabled?: boolean;
  maxVideoPostDurationSec: number | null;
  nickname: string | null;
}

interface PostSettingsLookup {
  boards?: { id: string; name: string }[] | null;
  boardsError?: string;
  creatorInfo?: TikTokCreatorInfo;
  creatorInfoError?: string;
}

const TIKTOK_PRIVACY_LABELS: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me",
};

/** Platforms whose settings live in the card's settings panel. */
const PLATFORMS_WITH_SETTINGS = new Set(["instagram", "facebook", "pinterest", "youtube", "tiktok"]);

/** The board picker's "New board" entry; never a real board id. */
const NEW_BOARD_VALUE = "__new_board__";


/**
 * One engagement number, or the reason there isn't one.
 *
 * Mirrors `src/lib/metrics/metric-model.ts`, which the iframe cannot import.
 * Deliberately read-only here: the card never builds a cell, it only renders
 * `measured` ones, so it has no way to put a fabricated zero on screen.
 */
export interface MetricCell {
  value: number | null;
  // `awaiting_permission`: the platform has not released this field to Antwork
  // yet (Instagram/Threads views without the insights permission).
  state: "measured" | "unsupported" | "unreadable" | "never_fetched" | "awaiting_permission";
  basis?: string;
  reason?: string;
  asOf?: string;
}

export interface PlatformStatusEntry {
  status?: string;
  postId?: string;
  publishedUrl?: string;
  errorMessage?: string;
  actionableAdvice?: string;
}

export interface SocialAccount {
  id: string;
  platform: string;
  accountName?: string;
  accountHandle?: string;
  profileImageUrl?: string;
  /** Inlined data: URL — used by MCP-app sandbox iframes that block external HTTPS. */
  profileImageDataUrl?: string;
  /** "healthy" | "needs_reconnection" | "expired" | …. Used by the platform picker
   *  to gate which platforms are pickable as publish targets. */
  tokenHealthStatus?: string;
}

export interface MountPostCardOptions {
  /** Offer the card's actions (Add media, Schedule, Publish now, platform
   *  settings) on a draft or scheduled post. The text is never editable
   *  here. Default: false. */
  editable?: boolean;
  /** Called with the fresh payload after a successful save. */
  onSaved?: (post: PostPayload) => void;
  /**
   * When provided, the actions row gets a "Close" button that calls this.
   * Lets a host modal put its Close in the card's own strip instead of
   * stacking the post-card footer above its own.
   */
  onClose?: () => void;
  /**
   * Seed the social-accounts cache so the author block renders with the
   * real avatar / name / handle on first paint instead of flashing the
   * "Your account / @you" placeholder. The full list is only fetched when
   * the account picker opens.
   */
  seedAccounts?: SocialAccount[];
  /**
   * Put the exit in the card's own meta strip, naming where it lands.
   *
   * A host that shows a post as a page — the calendar — used to
   * stack their own back bar above the card, which drew two boxes: their shell
   * with a "‹ POSTS" bar, and the card's shell under it with its own strip. So
   * a detail page was a card inside a card, and opening the media picker made
   * it two back arrows deep. The card is the page; its strip is where the exit
   * belongs, exactly as the media picker already does it.
   */
  backTo?: { to: string; onBack: () => void };
}

export interface PostCardController {
  /** Replace the rendered post (e.g., after a fetch). */
  update(post: PostPayload): void;
  /** True while a write for the current post is in flight. A caller that
   *  swaps in a different post must wait, or the write lands on the wrong one. */
  isBusy(): boolean;
  /** Tear down listeners and clear the container. */
  destroy(): void;
}

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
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

// Brand glyphs (Simple Icons paths, CC0). Kept inline so each app stays
// self-contained without a shared icon bundle. The 24×24 viewBox plus
// fill via currentColor lets us recolor per badge background in CSS.
//
// Exported for the calendar app's agenda rows, which already bundle this
// module for the detail card — importing the map is free there, whereas a
// third copy of the paths would not be.
export const PLATFORM_SVG: Record<string, string> = {
  linkedin:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>',
  x:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
  facebook:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/></svg>',
  instagram:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>',
  threads:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.781 3.631 2.695 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.749-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.27 8.073c.98-1.452 2.568-2.25 4.487-2.25h.044c3.21.02 5.122 1.985 5.319 5.392.043.018.082.04.123.057 1.605.704 2.781 1.766 3.4 3.073 1.075 2.272.879 5.945-1.713 8.43-1.83 1.755-3.964 2.526-7.07 2.527z"/></svg>',
  tiktok:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>',
  youtube:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
  pinterest:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.402.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.357-.629-2.748-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12.017 24c6.624 0 11.99-5.367 11.99-11.987C24.007 5.367 18.641.001 12.017.001z"/></svg>',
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
    // error-reporting: log-only — an unformattable date renders as empty text.
    return "";
  }
}

/**
 * The schedule line for a post, honest about what the date means.
 *
 * A draft can carry `scheduledFor` without being scheduled: `create_post`
 * pre-fills it as a proposal, and nothing is queued until `schedule_post`.
 * This used to read "Scheduled Sep 26 · 01:00" on such a draft, so on
 * 2026-09-25 a user left a LinkedIn draft believing it was booked, and the
 * time passed with nothing sent. Only `status: scheduled` earns "Scheduled".
 *
 * "Proposed", not "Not scheduled": the card never re-reads the post after
 * `schedule_post` (that tool renders nothing), so a card painted by
 * `create_post` stays up after the model arms it. "Proposed for" stays true
 * either way; the status chip beside it still says draft.
 */
export function scheduleWhen(post: { status?: string; scheduledFor?: string }): string {
  const status = (post.status || "draft").toLowerCase();
  if (status === "scheduled") return formatWhen(post.scheduledFor, "Scheduled");
  const proposed = formatWhen(post.scheduledFor, "Proposed for");
  if (!proposed) return "";
  const t = new Date(post.scheduledFor as string).getTime();
  return t < Date.now() ? `${proposed} (time passed)` : proposed;
}

function toLocalDatetime(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    // error-reporting: log-only — an unformattable date renders as empty text.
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

// Hand the raw media URL to the host so its browser plays the video natively
// — the iframe sandbox blocks <video src=https:> on most surfaces, so opening
// in the host is the right place. Falls back to clipboard-copy when the host
// hasn't advertised `openLinks`.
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

// Hosts deliver tool results as either `structuredContent` (preferred,
// preserves types) or as a JSON string in `content[0].text`. Cover both —
// upload_media_inline's `url` field was previously read only from structuredContent,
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
    } catch {
      // error-reporting: log-only — probes a text block that may not be JSON.
      // A non-match is the normal case here, not a failure.
    }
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
      try {
        video.currentTime = target;
      } catch {
        // error-reporting: log-only — seeking is best-effort; without it the
        // upload proceeds with no generated poster frame.
        finish(null);
      }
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
        // error-reporting: log-only — a cross-origin / tainted canvas gives up
        // on the thumbnail rather than blocking the upload.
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
    } catch {
      // error-reporting: log-only — probes a text block that may not be JSON.
      // A non-match is the normal case here, not a failure.
    }
  }
  return null;
}

/** Where "Edit in Antwork" points when a payload carries no `editUrl`. The
 *  server sends one on every post result, so this is a fallback only. */
const APP_BASE_FALLBACK = "https://antwork.io";

/** Which platforms a publish_post report says failed. */
function readPublishFailures(raw: unknown): {
  allFailed: boolean;
  summary: string | null;
} {
  const payload = readResultPayload(raw);
  const platforms = payload.platforms;
  if (!platforms || typeof platforms !== "object" || Array.isArray(platforms)) {
    return { allFailed: false, summary: null };
  }
  const failed: string[] = [];
  let total = 0;
  for (const [name, entry] of Object.entries(platforms as Record<string, unknown>)) {
    total++;
    if (entry && typeof entry === "object" && (entry as { status?: unknown }).status === "failed") {
      const err = (entry as { error?: unknown }).error;
      failed.push(typeof err === "string" && err ? `${name}: ${err}` : name);
    }
  }
  if (failed.length === 0) return { allFailed: false, summary: null };
  return { allFailed: failed.length === total, summary: `Failed on ${failed.join("; ")}` };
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
    } catch {
      // error-reporting: log-only — probes a text block that may not be JSON.
      // A non-match is the normal case here, not a failure.
    }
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
  let isSaving = false;
  let isPublishing = false;
  let saveError: string | null = null;
  // First click on Publish now flips this true and re-renders the actions row
  // into a confirm/cancel pair — safety gate against accidental live publish
  // (drafted with AI, didn't fully review, fat-fingered). Reset on confirm and
  // on the confirm row's Cancel.
  let awaitingPublishConfirm = false;
  // Unschedule runs straight from the bar, so it needs its own in-flight
  // flag; the others all pass through isSaving / isPublishing.
  let isUnscheduling = false;
  // Picking a time: the card stays as it renders and the compose page's
  // picker, with the suggested times, opens under it.
  let isScheduling = false;
  /** Local `YYYY-MM-DDTHH:mm` while `isScheduling`. */
  let scheduleDraft = "";
  /** Set by startSchedule: the picker row opens at the card's foot, which a
   *  long post can push below the fold of the card's own scroll. */
  let revealScheduleRow = false;
  // Settings panel. The lookup (boards, TikTok creator info) is a live call to
  // the platform, so it runs when the panel opens, once per post.
  let settingsOpen = false;
  // A TikTok post with no audience cannot publish, and the picker that fixes
  // after it shipped). So it opens itself, once per post: collapsing it again
  // is the user's call.
  let settingsAutoOpenedFor: string | null = null;
  let settingsLookup: PostSettingsLookup | null = null;
  let settingsLookupFor: string | null = null;
  let settingsLoading = false;
  let settingsSaving = false;
  let settingsError: string | null = null;
  // Typed but not yet committed text fields, so a re-render mid-typing keeps
  // what was typed and where.
  const settingsTextDrafts = new Map<string, string>();
  // TikTok choices are saved together, behind an explicit Save, because the
  // server re-checks them against TikTok as a set.
  let tiktokDraft: Record<string, unknown> | null = null;
  // Pinterest "New board": the name being typed, or null while the picker
  // shows the existing boards.
  let newBoardDraft: string | null = null;
  // Media reorder: the index being dragged within the strip.
  let reorderFrom: number | null = null;
  // The suggested time the user picked, as local `YYYY-MM-DDTHH:mm`. Null
  // means "the first one offered".
  let pickedSlot: string | null = null;
  // Seed with whatever the mount caller pre-fetched (calendar) plus the
  // post's own `postAccount`, so the author block renders the real
  // avatar/name/handle on first paint. Nothing fetches the full list: the
  // card no longer moves a post between accounts.
  const accounts: SocialAccount[] = opts.seedAccounts ? [...opts.seedAccounts] : [];

  // The bound account rides on the post itself; prefer it over a seeded copy,
  // which may be the lean shape with no avatar.
  function mergePostAccount(p: PostPayload) {
    const own = p.postAccount;
    if (!own?.id) return;
    const i = accounts.findIndex((a) => a.id === own.id);
    if (i === -1) accounts.push(own);
    else accounts[i] = { ...accounts[i], ...own };
  }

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
  // Promise that resolves when the current commitMediaUrls drain finishes.
  // Save / publish flows await it so they don't snapshot a half-written
  // media list (which caused publish_post to fire with only the first image
  // when the user picked several in quick succession).
  let mediaCommitPromise: Promise<void> | null = null;

  // Build scaffolding
  container.innerHTML = "";
  const root = el("div", { class: "post-card-root" });
  const metaBar = el("div", { class: "meta-bar" });
  const statusEl = el("span", { class: "status status-draft" });
  statusEl.appendChild(el("span", { class: "dot" }));
  statusEl.appendChild(document.createTextNode("draft"));
  // Shell-level utility actions (close) live in this top-right zone as
  // icon-only buttons. The footer is reserved for commitment actions.
  const headerActions = el("div", { class: "header-actions" });
  // Leads the strip: the exit is the first thing on the row, in the corner
  // every other page in these apps puts it.
  if (opts.backTo) {
    metaBar.appendChild(
      buildBackButton(opts.backTo.to, opts.backTo.onBack),
    );
  }
  // Where it goes: the account, then the platform, then the status pill.
  const targetEl = el("span", { class: "meta-target" });
  metaBar.appendChild(targetEl);
  metaBar.appendChild(statusEl);
  metaBar.appendChild(headerActions);
  // The status line: ready, or the one thing in the way. See renderStatusLine.
  const statusLineEl = el("div", { class: "pc-status" });
  const cardHost = el("div", { class: "card-host" });
  const errorHost = el("div", { class: "error-host" });
  errorHost.style.display = "none";
  const actionsEl = el("div", { class: "actions footer-actions" });
  // One bordered shell holds the whole card, so the meta strip is its top
  // band and the action bar its bottom one — rather than three stacked
  // elements each drawing its own edge. `cardHost` keeps the per-platform
  // content, so `renderCard()` can still blow it away on every render.
  const shell = el("div", { class: "card-shell" });
  shell.appendChild(metaBar);
  shell.appendChild(statusLineEl);
  shell.appendChild(cardHost);
  shell.appendChild(errorHost);
  shell.appendChild(actionsEl);
  root.appendChild(shell);
  container.appendChild(root);

  function targetPlatforms(): Platform[] {
    // Single-account model: prefer the flat `platform` / `accountId` fields.
    // Fall back to the legacy `platforms[0]` array on any pre-migration docs.
    let entry: string | undefined;
    if (post.platform) {
      entry = post.platform;
    } else if (post.accountId) {
      entry = post.accountId;
    } else if (post.platforms && post.platforms.length > 0) {
      entry = post.platforms[0];
    }
    if (entry) {
      if (PLATFORMS.includes(entry as Platform)) return [entry as Platform];
      const acct = accounts.find((a) => a.id === entry);
      if (acct && PLATFORMS.includes(acct.platform as Platform)) {
        return [acct.platform as Platform];
      }
    }
    return ["linkedin"];
  }

  function _resolveCardHeadAccount(platform: string): SocialAccount | undefined {
    // Single-account: the bound accountId is the source of truth.
    if (post.accountId) {
      const acct = accounts.find((a) => a.id === post.accountId);
      if (acct && acct.platform === platform) return acct;
    }
    return accounts.find((a) => a.platform === platform);
  }

  function platformText(p: string): string {
    // Legacy multi-platform posts can still carry per-platform variants for
    // back-compat reads. New posts only have the base `text`.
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
      } catch {
        // error-reporting: log-only — probes a text block that may not be JSON.
      }
      if (params.isError) return tc.text;
    }
    return null;
  }

  /** Whether the card offers its actions: a draft or scheduled post, on a
   *  card mounted `editable`. Says nothing about the text, which never
   *  edits here. */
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
    targetEl.innerHTML = "";
    const platform = activePlatform || "linkedin";
    const acct = _resolveCardHeadAccount(platform);
    const icon = el("span", { class: "meta-target-icon", "data-platform": platform });
    icon.innerHTML = PLATFORM_SVG[platform] || "";
    targetEl.appendChild(icon);
    const name = acct?.accountName?.trim() || acct?.accountHandle?.trim();
    if (name) targetEl.appendChild(el("span", { class: "meta-target-name" }, name));
    targetEl.appendChild(el("span", { class: "meta-target-platform" }, PLATFORM_LABEL[platform] || platform));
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
      // PDF type badge — page-1 thumbnails look like image cells, so a
      // small corner pill keeps the file type readable at a glance.
      // Same vocabulary as the picker's media-picker-type-badge.
      if (isPdf(url)) {
        cell.appendChild(el("div", { class: "media-type-badge" }, "PDF"));
      }
      if (isVid) {
        // Video cells: skip the lightbox — playback can't happen inside the
        // iframe. Cell click asks the host to open the URL in the user's
        // browser, where the native player handles it. The center ▶ overlay
        // (CSS ::after on .media-cell.video) signals it's a video.
        cell.addEventListener("click", () => { void openVideoUrl(url); });
      } else {
        cell.addEventListener("click", () => openLightbox(allItems, i));
      }
      row.appendChild(cell);
    });
    host.appendChild(row);
  }

  // For a published post, surface the "View on <platform>" link the
  // server recorded. Single-account: one link per post. Renders nothing for
  // drafts/scheduled/failed-with-no-URL.
  function renderPublishLinks(host: HTMLElement, platform: string) {
    const ps = post.platformStatus?.[platform];
    if (!ps?.publishedUrl) return;
    const platformLabel = PLATFORM_LABEL[platform] || platform;
    const links: Array<{ url: string; label: string }> = [
      { url: ps.publishedUrl, label: `View on ${platformLabel}` },
    ];

    const row = el("div", { class: "publish-links" });
    for (const { url, label } of links) {
      // Iframe sandbox blocks <a target="_blank"> and window.open — route
      // through the host bridge instead. If the host hasn't advertised
      // openLinks, render the URL as plain text so the user can still
      // copy it manually.
      if ("openLinks" in getHostCapabilities()) {
        const btn = el("button", { class: "publish-link", type: "button" }, label) as HTMLButtonElement;
        // error-reporting: log-only — the host declined to open a link; nothing
        // further is possible from an iframe
        btn.addEventListener("click", () => { void openLink(url).catch(() => {}); });
        row.appendChild(btn);
      } else {
        const span = el("span", { class: "publish-link publish-link-text", title: url }, label);
        row.appendChild(span);
      }
    }
    host.appendChild(row);
  }

  /** The editable media row. `compact` is the native frame's: the frame
   *  already shows the media large, so this is just thumbnails to remove,
   *  reorder or add to, with the drop/paste hint folded into a tooltip. */
  function renderMediaStrip(host: HTMLElement, urls: string[], compact = false) {
    const previews = post.mediaPreviews || [];
    const strip = el("div", { class: "media-strip" + (compact ? " compact" : "") });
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
        if (target.closest(".media-strip-remove")) return;
        if (isVid) {
          void openVideoUrl(url);
          return;
        }
        openLightbox(allItems, i);
      });
      // PDF type badge — page-1 thumbnails look like image tiles, so a
      // small corner pill keeps the file type readable at a glance.
      // Same vocabulary as the picker's media-picker-type-badge.
      if (isPdf(url)) {
        cell.appendChild(el("div", { class: "media-type-badge" }, "PDF"));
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

      // Drag a tile onto another to reorder, as the composer's carousel does.
      // The first item is the cover on most platforms, so order matters.
      // Marked with its own data type so a file dropped on the strip is
      // never mistaken for a reorder, or a reorder for an upload.
      if (urls.length > 1 && canEdit()) {
        cell.setAttribute("draggable", "true");
        cell.title = "Drag to reorder";
        cell.addEventListener("dragstart", (e) => {
          reorderFrom = i;
          e.dataTransfer?.setData("application/x-antwork-media-index", String(i));
          if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
          cell.classList.add("dragging");
        });
        cell.addEventListener("dragend", () => {
          reorderFrom = null;
          cell.classList.remove("dragging");
        });
        cell.addEventListener("dragover", (e) => {
          if (reorderFrom === null) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          cell.classList.add("drop-target");
        });
        cell.addEventListener("dragleave", () => cell.classList.remove("drop-target"));
        cell.addEventListener("drop", (e) => {
          if (reorderFrom === null) return;
          e.preventDefault();
          e.stopPropagation();
          cell.classList.remove("drop-target");
          const from = reorderFrom;
          reorderFrom = null;
          moveMedia(from, i);
        });
      }
      strip.appendChild(cell);
    });

    // In-place "uploading" tiles for files added via direct drag-drop / paste.
    // They sit right where the finished media will land, so the upload reads as
    // happening in the carousel itself — no modal.
    directUploads.forEach((up) => {
      const cell = el("div", {
        class: "media-strip-cell media-strip-pending" + (up.failed ? " failed" : ""),
      });
      if (up.preview) {
        cell.appendChild(el("img", { src: up.preview, alt: "" }));
      } else {
        cell.appendChild(el("div", { class: "media-strip-placeholder" }, "…"));
      }
      const overlay = el("div", { class: "media-strip-pending-overlay" });
      overlay.appendChild(
        up.failed
          ? el("div", { class: "media-strip-pending-msg", title: up.name }, "Failed")
          : el("div", { class: "media-strip-spinner", "aria-label": "Uploading" }),
      );
      cell.appendChild(overlay);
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

    // The strip is itself a drop target, so the user can drag files straight
    // onto the card without opening the picker first. Mirrors the picker's
    // dragenter/over/leave/drop dance (depth counter for a stable highlight).
    strip.addEventListener("dragenter", (e) => {
      if (!canEdit() || reorderFrom !== null) return;
      e.preventDefault();
      stripDragDepth += 1;
      strip.classList.add("drop-active");
    });
    strip.addEventListener("dragover", (e) => {
      if (!canEdit() || reorderFrom !== null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });
    strip.addEventListener("dragleave", () => {
      stripDragDepth = Math.max(0, stripDragDepth - 1);
      if (stripDragDepth === 0) strip.classList.remove("drop-active");
    });
    strip.addEventListener("drop", (e) => {
      e.preventDefault();
      if (reorderFrom !== null) return;
      stripDragDepth = 0;
      strip.classList.remove("drop-active");
      const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
      if (dropped.length > 0) void uploadDirect(dropped);
    });

    host.appendChild(strip);
    if (compact) {
      addBtn.title = "Add media. You can also drag & drop or paste an image, video, or PDF.";
      return;
    }
    // Discoverability: drag-drop + paste are invisible without a nudge. One
    // quiet caption under the strip tells the user the affordance exists.
    host.appendChild(
      el("div", { class: "media-strip-hint" }, "Drag & drop or paste an image, video, or PDF"),
    );
  }

  // Direct upload for the card's OWN drag-drop / paste: upload each file and
  // attach it straight to this post's carousel, WITHOUT opening the picker
  // modal. Progress shows in place as "uploading" tiles in the strip. (The
  // picker's own internal drop/paste still uses uploadFromLocal — that path is
  // already inside the modal.)
  async function uploadDirect(files: File[]) {
    if (!canEdit() || !postId()) return;
    const usable = uploadableFiles(files);
    if (usable.length === 0) return;

    const accepted: File[] = [];
    const rejected: { file: File; reason: string }[] = [];
    for (const f of usable) {
      const { cap, label, hint } = localUploadCapFor(f);
      if (f.size > cap) rejected.push({ file: f, reason: `too large (max ${label}). ${hint}`.trim() });
      else accepted.push(f);
    }
    if (rejected.length > 0) {
      flashStripNotice(
        rejected.length === 1
          ? `${rejected[0].file.name}: ${rejected[0].reason}`
          : `${rejected.length} files skipped (too large, ${CAPS_SUMMARY}). ${BIG_FILE_HINT}`,
      );
    }
    if (accepted.length === 0) return;

    // Capture previews + register pending tiles up front, then paint once so
    // every dropped file appears in the strip immediately.
    const entries = await Promise.all(
      accepted.map(async (file) => {
        const mime = file.type || "";
        let preview: string | null = null;
        if (mime.startsWith("video/")) preview = await videoThumbnail(file);
        else if (mime.startsWith("image/")) preview = await imageThumbnail(file);
        const key = `dz-${directUploadSeq++}`;
        directUploads.push({ key, preview, name: file.name });
        return { file, preview, key };
      }),
    );
    render();

    const wid = postWorkspaceId() ?? null;
    // Sequential: base64-over-RPC is heavy enough that parallel uploads choke
    // the channel. Each success swaps its pending tile for the real attachment.
    for (const entry of entries) {
      try {
        const { url } = await inlineUploadFile(entry.file, wid, entry.preview);
        if (entry.preview) mediaPreviewByUrl.set(url, entry.preview);
        directUploads = directUploads.filter((d) => d.key !== entry.key);
        // commitMediaUrls applies optimistic state synchronously (re-renders the
        // strip with the new tile) and coalesces concurrent writes, so a plain
        // fire-and-forget keeps the carousel instant without serializing on the
        // attach round-trip.
        void commitMediaUrls([...attachedMedia(), url]);
      } catch (err) {
        reportUiError(err, "post_card.direct_upload");
        const pending = directUploads.find((d) => d.key === entry.key);
        if (pending) pending.failed = true;
        render();
        const failedKey = entry.key;
        flashStripNotice(`Couldn't upload ${entry.file.name}.`);
        setTimeout(() => {
          directUploads = directUploads.filter((d) => d.key !== failedKey);
          render();
        }, 4000);
      }
    }
  }

  // Core inline upload of one file: read → upload_media_inline → return the
  // stored URL (+ mediaId). No UI of its own — callers own the progress
  // feedback. Throws on error.
  async function inlineUploadFile(
    file: File,
    wid: string | null,
    preview: string | null,
  ): Promise<{ url: string; mediaId?: string }> {
    const mime = file.type || "application/octet-stream";
    const base64 = await readFileAsBase64(file);
    const uploadArgs: Record<string, unknown> = {
      image_base64: base64,
      mime_type: mime,
      from_ui_bridge: true,
    };
    if (wid) uploadArgs.workspace_id = wid;
    if (mime.startsWith("video/") && preview) {
      const comma = preview.indexOf(",");
      uploadArgs.thumbnail_base64 = comma === -1 ? preview : preview.slice(comma + 1);
    }
    const result = await callServerTool<unknown>("upload_media_inline", uploadArgs);
    const errMsg = describeToolError(result);
    if (errMsg) throw new ToolResultError(errMsg);
    const payload = readResultPayload(result);
    const url = typeof payload.url === "string" ? payload.url : "";
    if (!url) throw new Error("Upload returned no URL.");
    return { url, mediaId: typeof payload.mediaId === "string" ? payload.mediaId : undefined };
  }

  // Transient toast pinned to the card root — used for direct-upload errors
  // (oversize / failed) so we surface them without a modal.
  function flashStripNotice(message: string) {
    const notice = el("div", { class: "media-strip-notice" }, message);
    root.appendChild(notice);
    setTimeout(() => notice.remove(), 4000);
  }

  async function detachMedia(url: string) {
    const next = attachedMedia().filter((u) => u !== url);
    await commitMediaUrls(next);
  }

  // ── Platform settings ───────────────────────────────────────────────
  // The composer's per-platform options (Instagram and Facebook publish type,
  // Pinterest board, new board and title, YouTube visibility/title/category/
  // kids, TikTok audience, interactions and disclosures), so a post drafted in
  // an AI can be finished here rather than at antwork.io. Everything but TikTok
  // saves as it changes, through update_post, the way the composer's controls
  // do (a new board is update_post's `platform_options.newBoardName`).

  function postPlatform(): string {
    return (post.platform || activePlatform || "").toLowerCase();
  }

  function storedSettings(): Record<string, unknown> {
    const fromBlock = post.platformOptions?.values;
    if (fromBlock) return fromBlock;
    const own = post.accountId ? post.platformMetadata?.[post.accountId] : undefined;
    return own && typeof own === "object" ? own : {};
  }

  function hasSettings(): boolean {
    return PLATFORMS_WITH_SETTINGS.has(postPlatform());
  }

  function payloadMessage(raw: unknown): string | null {
    const payload = readResultPayload(raw);
    const err = payload.error;
    if (!err) return null;
    const message = payload.message;
    return typeof message === "string" && message ? message : String(err);
  }

  async function loadSettingsLookup() {
    const id = postId();
    if (!id || settingsLoading || settingsLookupFor === id) return;
    settingsLoading = true;
    settingsError = null;
    render();
    try {
      const result = await callServerTool<unknown>("get_post_settings", {
        post_id: id,
        from_ui_bridge: true,
        ...(postWorkspaceId() ? { workspace_id: postWorkspaceId() } : {}),
      });
      const problem = payloadMessage(result);
      if (problem) throw new ToolResultError(problem);
      const payload = readResultPayload(result) as PostSettingsLookup & {
        platformOptions?: PlatformOptionsBlock | null;
      };
      settingsLookup = payload;
      settingsLookupFor = id;
      if (payload.platformOptions && !post.platformOptions) {
        post = { ...post, platformOptions: payload.platformOptions };
      }
    } catch (e) {
      // error-reporting: log-only — the tool reports its own failures
      // server-side; the panel shows the message and the post still saves.
      settingsError = e instanceof Error ? e.message : String(e);
    } finally {
      settingsLoading = false;
      render();
    }
  }

  async function saveSettings(tool: string, args: Record<string, unknown>) {
    const id = postId();
    if (!id || settingsSaving) return;
    settingsSaving = true;
    settingsError = null;
    render();
    try {
      // Same ordering as publishNow: a media write still in flight lands first.
      if (mediaCommitPromise) {
        try {
          await mediaCommitPromise;
        } catch {
          // error-reporting: log-only — commitMediaUrls already surfaced it.
        }
      }
      const result = await callServerTool<unknown>(tool, { post_id: id, ...args });
      const problem = payloadMessage(result);
      if (problem) throw new ToolResultError(problem);
      // A board made by "New board" joins the picker without a second lookup.
      const created = readResultPayload(result).pinterestBoardCreated as
        | { id: string; name: string }
        | undefined;
      if (created?.id && settingsLookup) {
        const boards = settingsLookup.boards || [];
        if (!boards.some((b) => b.id === created.id)) {
          settingsLookup = { ...settingsLookup, boards: [...boards, created] };
        }
        newBoardDraft = null;
      }
      const fresh = extractPost(result);
      if (fresh) {
        if (tool === "set_tiktok_post_options") tiktokDraft = null;
        applyData({ ...post, ...fresh });
        opts.onSaved?.(post);
      }
    } catch (e) {
      // error-reporting: log-only — same reasoning as publishNow.
      settingsError = e instanceof Error ? e.message : String(e);
    } finally {
      settingsSaving = false;
      render();
    }
  }

  function saveOption(key: string, value: unknown) {
    void saveSettings("update_post", { platform_options: { [key]: value } });
  }

  function settingsSummary(): string {
    const values = storedSettings();
    const platform = postPlatform();
    const parts: string[] = [];
    if (platform === "tiktok") {
      const level = values.privacyLevel as string | undefined;
      parts.push(level ? TIKTOK_PRIVACY_LABELS[level] || level : "Audience not chosen");
    }
    if (platform === "pinterest") {
      const boardId = values.boardId as string | undefined;
      const board = settingsLookup?.boards?.find((b) => b.id === boardId);
      parts.push(board ? board.name : boardId ? "Board chosen" : "First board");
    }
    for (const field of post.platformOptions?.fields || []) {
      const v = values[field.key];
      if (v === undefined || v === null || v === "") continue;
      if (field.type === "enum") {
        parts.push(field.options?.find((o) => o.value === v)?.label || String(v));
      } else if (field.type === "bool") {
        if (v === true) parts.push(field.label);
      } else {
        parts.push(`"${String(v)}"`);
      }
    }
    return parts.join(" · ");
  }

  function settingsRow(label: string, control: HTMLElement): HTMLElement {
    const row = el("label", { class: "settings-row" });
    row.appendChild(el("span", { class: "settings-label" }, label));
    row.appendChild(control);
    return row;
  }

  function settingsSelect(
    options: { value: string; label: string }[],
    current: string,
    placeholder: string | null,
    onPick: (value: string) => void,
  ): HTMLSelectElement {
    const select = el("select", { class: "settings-select" }) as HTMLSelectElement;
    if (placeholder !== null) {
      const ph = el("option", { value: "" }, placeholder) as HTMLOptionElement;
      ph.disabled = true;
      select.appendChild(ph);
    }
    for (const o of options) select.appendChild(el("option", { value: o.value }, o.label));
    select.value = current;
    select.disabled = settingsSaving;
    select.addEventListener("change", () => onPick(select.value));
    return select;
  }

  function settingsCheckbox(checked: boolean, disabled: boolean, onToggle: (v: boolean) => void) {
    const box = el("input", { type: "checkbox", class: "settings-check" }) as HTMLInputElement;
    box.checked = checked;
    box.disabled = disabled || settingsSaving;
    box.addEventListener("change", () => onToggle(box.checked));
    return box;
  }

  function renderOptionField(host: HTMLElement, field: PlatformOptionField, values: Record<string, unknown>) {
    const value = values[field.key];
    if (field.type === "enum") {
      const current = typeof value === "string" ? value : String(field.default ?? "");
      host.appendChild(
        settingsRow(
          field.label,
          settingsSelect(field.options || [], current, null, (v) => saveOption(field.key, v)),
        ),
      );
      return;
    }
    if (field.type === "bool") {
      // `madeForKids` is tri-state: unset means the channel default, so the
      // box reads unticked without claiming the user said no.
      host.appendChild(
        settingsRow(
          field.label,
          settingsCheckbox(value === true, false, (v) => saveOption(field.key, v)),
        ),
      );
      return;
    }
    const draftKey = `${postId()}:${field.key}`;
    const input = el("input", {
      type: "text",
      class: "settings-input",
      "data-settings-key": field.key,
      placeholder: field.placeholder || "",
    }) as HTMLInputElement;
    if (field.maxLength) input.maxLength = field.maxLength;
    input.value = settingsTextDrafts.get(draftKey) ?? (typeof value === "string" ? value : "");
    input.disabled = settingsSaving;
    const commit = () => {
      if (!settingsTextDrafts.has(draftKey)) return;
      const next = input.value.trim();
      settingsTextDrafts.delete(draftKey);
      if (next === (typeof value === "string" ? value : "")) return;
      saveOption(field.key, next || null);
    };
    input.addEventListener("input", () => settingsTextDrafts.set(draftKey, input.value));
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        input.blur();
      }
    });
    host.appendChild(settingsRow(field.label, input));
  }

  function renderPinterestBoard(host: HTMLElement, values: Record<string, unknown>) {
    const boards = settingsLookup?.boards;
    if (settingsLookup?.boardsError) {
      host.appendChild(el("div", { class: "settings-note" }, settingsLookup.boardsError));
    }
    if (!boards) return;
    if (boards.length === 0) {
      host.appendChild(
        el("div", { class: "settings-note warn" },
          "This Pinterest account has no boards yet. Create one below to pin this post to it."),
      );
      renderNewBoardForm(host, false);
      return;
    }
    if (newBoardDraft !== null) {
      renderNewBoardForm(host, true);
      return;
    }
    const current = (values.boardId as string) || "";
    host.appendChild(
      settingsRow(
        "Board",
        settingsSelect(
          [
            ...boards.map((b) => ({ value: b.id, label: b.name })),
            { value: NEW_BOARD_VALUE, label: "+ New board…" },
          ],
          current,
          current ? null : "First board (default)",
          (v) => {
            if (v === NEW_BOARD_VALUE) {
              newBoardDraft = "";
              render();
              return;
            }
            void saveSettings("update_post", { pinterest_board_id: v });
          },
        ),
      ),
    );
  }

  /** The composer's "Create board": a name, then the post is pinned to it. */
  function renderNewBoardForm(host: HTMLElement, cancellable: boolean) {
    const input = el("input", {
      type: "text",
      class: "settings-input",
      "data-settings-key": "newBoardName",
      placeholder: "Board name",
    }) as HTMLInputElement;
    input.value = newBoardDraft ?? "";
    input.disabled = settingsSaving;
    const create = el("button", { class: "btn btn-primary settings-save", type: "button" },
      settingsSaving ? "Creating…" : "Create board") as HTMLButtonElement;
    create.disabled = settingsSaving || !input.value.trim();
    const submit = () => {
      const name = input.value.trim();
      if (!name || settingsSaving) return;
      void saveSettings("update_post", { platform_options: { newBoardName: name } });
    };
    input.addEventListener("input", () => {
      newBoardDraft = input.value;
      create.disabled = settingsSaving || !input.value.trim();
    });
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        submit();
      } else if (ev.key === "Escape" && cancellable) {
        ev.preventDefault();
        newBoardDraft = null;
        render();
      }
    });
    create.addEventListener("click", submit);
    host.appendChild(settingsRow("New board", input));
    const actions = el("div", { class: "settings-actions" });
    if (cancellable) {
      const cancel = el("button", { class: "btn settings-save", type: "button" }, "Cancel") as HTMLButtonElement;
      cancel.disabled = settingsSaving;
      cancel.addEventListener("click", () => {
        newBoardDraft = null;
        render();
      });
      actions.appendChild(cancel);
    }
    actions.appendChild(create);
    host.appendChild(actions);
  }

  function renderTikTokSettings(host: HTMLElement, values: Record<string, unknown>) {
    const info = settingsLookup?.creatorInfo;
    if (settingsLookup?.creatorInfoError) {
      host.appendChild(el("div", { class: "settings-note warn" }, settingsLookup.creatorInfoError));
      return;
    }
    if (!info) return;
    const draft = tiktokDraft ?? {
      privacyLevel: values.privacyLevel ?? "",
      allowComments: values.allowComments ?? false,
      allowDuet: values.allowDuet ?? false,
      allowStitch: values.allowStitch ?? false,
      brandedContent: values.brandedContent === true,
      brandOrganic: values.brandOrganic === true,
      aiGenerated: values.aiGenerated === true,
    };
    const edit = (patch: Record<string, unknown>) => {
      tiktokDraft = { ...draft, ...patch };
      render();
    };
    if (info.nickname) {
      host.appendChild(el("div", { class: "settings-note" }, `Posting as ${info.nickname} on TikTok.`));
    }
    // TikTok's rule: offered from creator_info, never preselected.
    host.appendChild(
      settingsRow(
        "Who can see this video",
        settingsSelect(
          info.privacyLevelOptions.map((o) => ({ value: o, label: TIKTOK_PRIVACY_LABELS[o] || o })),
          String(draft.privacyLevel || ""),
          "Choose…",
          (v) => edit({ privacyLevel: v }),
        ),
      ),
    );
    // Interactions are opt-in (TikTok: "none should be checked by default"),
    // and greyed out when the creator switched one off in TikTok.
    const interactions = [
      { key: "allowComments", label: "comments", off: info.commentDisabled === true },
      { key: "allowDuet", label: "Duet", off: info.duetDisabled === true },
      { key: "allowStitch", label: "Stitch", off: info.stitchDisabled === true },
    ] as const;
    for (const item of interactions) {
      host.appendChild(
        settingsRow(
          item.off ? `${item.label[0].toUpperCase()}${item.label.slice(1)} (turned off on this account)` : `Allow ${item.label}`,
          settingsCheckbox(draft[item.key] === true && !item.off, item.off, (v) => edit({ [item.key]: v })),
        ),
      );
    }
    host.appendChild(
      settingsRow("Promotes your own brand", settingsCheckbox(draft.brandOrganic === true, false, (v) => edit({ brandOrganic: v }))),
    );
    host.appendChild(
      settingsRow("Branded content (paid partnership)", settingsCheckbox(draft.brandedContent === true, false, (v) => edit({ brandedContent: v }))),
    );
    host.appendChild(
      settingsRow("AI-generated content", settingsCheckbox(draft.aiGenerated === true, false, (v) => edit({ aiGenerated: v }))),
    );
    if (draft.brandedContent && draft.privacyLevel === "SELF_ONLY") {
      host.appendChild(el("div", { class: "settings-note warn" }, "Branded content can't be private."));
    }
    // TikTok's required consent copy, the same as the composer's.
    host.appendChild(
      el("div", { class: "settings-note" },
        draft.brandedContent
          ? "By posting, you agree to TikTok's Branded Content Policy and Music Usage Confirmation."
          : "By posting, you agree to TikTok's Music Usage Confirmation."),
    );
    if (tiktokDraft) {
      const save = el("button", { class: "btn btn-primary settings-save", type: "button" },
        settingsSaving ? "Saving…" : "Save TikTok settings") as HTMLButtonElement;
      save.disabled = settingsSaving || !draft.privacyLevel;
      save.addEventListener("click", () => {
        void saveSettings("set_tiktok_post_options", {
          privacy_level: draft.privacyLevel,
          allow_comments: info.commentDisabled ? false : draft.allowComments === true,
          allow_duet: info.duetDisabled ? false : draft.allowDuet === true,
          allow_stitch: info.stitchDisabled ? false : draft.allowStitch === true,
          branded_content: draft.brandedContent === true,
          brand_organic: draft.brandOrganic === true,
          ai_generated: draft.aiGenerated === true,
          from_ui_bridge: true,
        });
      });
      host.appendChild(save);
    }
  }

  function renderSettings(host: HTMLElement) {
    if (!hasSettings() || !canEdit()) return;
    const platform = postPlatform();
    const id = postId();
    if (
      platform === "tiktok" &&
      id &&
      settingsAutoOpenedFor !== id &&
      !tiktokDraft &&
      !storedSettings().privacyLevel
    ) {
      settingsAutoOpenedFor = id;
      settingsOpen = true;
      // After this render: the lookup re-renders, and doing that from inside
      // one would wipe the card mid-build.
      queueMicrotask(() => void loadSettingsLookup());
    }
    const label = `${PLATFORM_LABEL[platform] || platform} settings`;
    const wrap = el("div", { class: "settings" + (settingsOpen ? " open" : "") });
    const toggle = el("button", { class: "settings-toggle", type: "button" }) as HTMLButtonElement;
    toggle.setAttribute("aria-expanded", String(settingsOpen));
    toggle.appendChild(el("span", { class: "settings-title" }, label));
    const summary = settingsSummary();
    if (summary) toggle.appendChild(el("span", { class: "settings-summary" }, summary));
    toggle.appendChild(el("span", { class: "settings-caret" }, settingsOpen ? "−" : "+"));
    toggle.addEventListener("click", () => {
      settingsOpen = !settingsOpen;
      if (settingsOpen) void loadSettingsLookup();
      render();
    });
    wrap.appendChild(toggle);
    if (settingsOpen) {
      const panel = el("div", { class: "settings-panel" });
      const values = { ...storedSettings() };
      if (settingsLoading) panel.appendChild(el("div", { class: "settings-note" }, "Loading…"));
      if (platform === "pinterest") renderPinterestBoard(panel, values);
      if (platform === "tiktok") renderTikTokSettings(panel, values);
      for (const field of post.platformOptions?.fields || []) renderOptionField(panel, field, values);
      if (platform === "facebook" && values.publishType === "story") {
        panel.appendChild(el("div", { class: "settings-note" },
          "A Facebook Story is one photo or one video of up to 60 seconds. Its text is not shown."));
      }
      if (settingsError) panel.appendChild(el("div", { class: "settings-note warn" }, settingsError));
      wrap.appendChild(panel);
    }
    host.appendChild(wrap);
  }

  /** Why the post's commit buttons are disabled right now, or null. */
  function currentBlocker(): string | null {
    const text = post.text || "";
    const values = tiktokDraft ? {} : storedSettings();
    return publishBlocker(postPlatform(), text, attachedMedia(), values);
  }

  function moveMedia(from: number, to: number) {
    const urls = [...attachedMedia()];
    if (from === to || from < 0 || to < 0 || from >= urls.length || to >= urls.length) return;
    const [moved] = urls.splice(from, 1);
    urls.splice(to, 0, moved);
    void commitMediaUrls(urls);
  }

  /** The round profile picture, with the platform badge for the generic head. */
  function buildAvatar(account: SocialAccount | undefined, platform: string, withBadge: boolean): HTMLElement {
    const avatar = el("div", { class: "avatar" });
    const avatarPic = el("div", { class: "avatar-pic" });
    const avatarSrc = account?.profileImageDataUrl || account?.profileImageUrl;
    if (avatarSrc) {
      const img = el("img", {
        src: avatarSrc,
        alt: account?.accountName || account?.accountHandle || platform,
      }) as HTMLImageElement;
      img.onerror = () => {
        img.remove();
        avatarPic.appendChild(
          el("span", { class: "avatar-initials" },
            _initialsFor(account?.accountName || account?.accountHandle || platform)),
        );
      };
      avatarPic.appendChild(img);
    } else if (account) {
      avatarPic.appendChild(
        el("span", { class: "avatar-initials" },
          _initialsFor(account.accountName || account.accountHandle || platform)),
      );
    }
    avatar.appendChild(avatarPic);
    if (withBadge && PLATFORM_SVG[platform]) {
      const badge = el("div", { class: "avatar-platform-badge", "data-platform": platform });
      badge.innerHTML = PLATFORM_SVG[platform];
      avatar.appendChild(badge);
    }
    return avatar;
  }

  /**
   * The copy, read-only and always in full: the card is where the post is
   * reviewed, so nothing is cut. In a native frame a thin marker shows where
   * the feed folds it behind "more". Text changes happen in chat or in the web
   * composer ("Edit in Antwork"), never here: the card keeps only what it
   * does better than chat (media, schedule, publish).
   */
  function buildReadText(platform: string, igHandle: string | undefined): HTMLElement {
    const text = platformText(platform);
    const native = NATIVE_PLATFORMS.has(platform);
    const inline = platform === "instagram";
    const textEl = el(inline ? "span" : "div", { class: "body-text" + (text.trim() ? "" : " empty") });
    textEl.textContent = text.trim() || "(no caption)";
    const tags =
      post.hashtags && post.hashtags.length > 0 && !text.includes("#")
        ? post.hashtags.map((h) => (h.startsWith("#") ? h : "#" + h)).join(" ")
        : "";
    if (!native) {
      if (!tags) return textEl;
      const wrap = el("div", {}, textEl);
      wrap.appendChild(el("div", { class: "hashtags" }, tags));
      return wrap;
    }

    const wrap = el("div", { class: "nv-text" });
    const body = el("div", { class: "nv-body" });
    if (inline) {
      body.appendChild(el("span", { class: "nv-caption-name" }, igHandle || "you"));
      body.appendChild(document.createTextNode(" "));
    }
    body.appendChild(textEl);
    wrap.appendChild(body);
    if (tags) wrap.appendChild(el("div", { class: "hashtags" }, tags));
    // Where the feed would fold it: a dashed hairline under its last visible
    // line, only when the text runs past it. Measured after layout, off the
    // body's own line height, so it follows the platform's type. No inline
    // label: any text on the line sits on top of the copy; the tooltip says it.
    const lines = feedLineClamp(platform);
    if (lines && text.trim()) {
      const fold = el("div", { class: "nv-fold", "aria-hidden": "true" });
      fold.hidden = true;
      body.appendChild(fold);
      requestAnimationFrame(() => {
        const lh = parseFloat(getComputedStyle(textEl).lineHeight);
        if (!lh) return;
        const top = lines * lh;
        if (body.scrollHeight > top + lh / 2) {
          fold.style.top = `${top}px`;
          fold.hidden = false;
          body.title = "The dashed line marks where the feed cuts the post behind \"more\".";
        }
      });
    }
    return wrap;
  }

  /** The post's media in the platform's frame, or null when there is none. */
  function buildNativeMedia(platform: string): HTMLElement | null {
    const urls = attachedMedia();
    const previews = post.mediaPreviews || [];
    const items: NativeMediaItem[] = urls.map((u, i) => ({
      url: u,
      preview: previews[i] ?? mediaPreviewByUrl.get(u) ?? null,
      kind: isVideo(u) ? "video" : isPdf(u) ? "pdf" : "image",
    }));
    const lightboxItems: LightboxItem[] = items.map((it) => ({ url: it.url, preview: it.preview }));
    return nativeMedia(platform, items, (i) => {
      // Videos open in the host: the sandbox cannot play them in place.
      if (items[i].kind === "video") void openVideoUrl(items[i].url);
      else openLightbox(lightboxItems, i);
    });
  }

  /** One schedulable time on offer, as the chips and the button name it. */
  interface Slot {
    local: string;
    at: Date;
    tag: string;
  }

  /**
   * The times on offer, at most three: the draft's own proposed time
   * first when it is still ahead (`create_post` pre-fills one), then the
   * suggestions. No history reaches the card, so those are the common
   * fallbacks and carry no "your usual" tag.
   */
  function scheduleSlots(): Slot[] {
    const now = new Date();
    const out: Slot[] = [];
    const status = (post.status || "draft").toLowerCase();
    if (status === "draft" && post.scheduledFor) {
      const at = new Date(post.scheduledFor);
      if (at.getTime() > now.getTime()) {
        out.push({ local: toLocalDatetime(post.scheduledFor), at, tag: "Proposed" });
      }
    }
    for (const s of upcomingSlots(suggestedTimes([]), now)) {
      if (out.length >= 3) break;
      const local = toLocalDatetime(s.at.toISOString());
      if (out.some((o) => o.local === local)) continue;
      out.push({ local, at: s.at, tag: s.basis === "yours" ? "Your usual" : "" });
    }
    return out;
  }

  function selectedSlot(): Slot | null {
    const slots = scheduleSlots();
    return slots.find((s) => s.local === pickedSlot) ?? slots[0] ?? null;
  }

  /** "Tue 9:30", in the viewer's locale for the day. */
  function slotLabel(at: Date): string {
    const day = at.toLocaleDateString(undefined, { weekday: "short" });
    return `${day} ${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
  }

  const ICON_CHECK_CIRCLE_D = "M22 11.08V12a10 10 0 1 1-5.93-9.14 M22 4 12 14.01l-3-3";
  const ICON_X_CIRCLE_D = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M15 9l-6 6 M9 9l6 6";
  const STATUS_ICON: Record<string, string> = {
    ok: ICON_CHECK_CIRCLE_D,
    published: ICON_CHECK_CIRCLE_D,
    warn: "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z M12 9v4 M12 17h.01",
    bad: ICON_X_CIRCLE_D,
    failed: ICON_X_CIRCLE_D,
    scheduled: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2",
  };

  /**
   * The one line under the header: ready to post, or the single thing in the
   * way and the button that fixes it. It replaced the checks rail, which took
   * a column of ticks to answer that one question. Same checks underneath
   * (`postChecks`), so the line and the disabled buttons cannot disagree.
   */
  function renderStatusLine() {
    statusLineEl.innerHTML = "";
    const platform = postPlatform() || activePlatform || "linkedin";
    const bound = post.postAccount?.id === post.accountId ? post.postAccount : undefined;
    const ps = post.platformStatus?.[platform];
    const line = postStatusLine({
      platform,
      text: post.text || "",
      mediaUrls: attachedMedia(),
      settings: tiktokDraft ? {} : storedSettings(),
      tokenHealthStatus: (bound ?? _resolveCardHeadAccount(platform))?.tokenHealthStatus,
      status: post.status,
      scheduledFor: post.scheduledFor,
      publishedAt: post.publishedAt,
      publishedUrl: ps?.publishedUrl,
      errorMessage: ps?.errorMessage,
    });
    statusLineEl.className = `pc-status tone-${line.tone}`;
    statusLineEl.appendChild(svgIcon(STATUS_ICON[line.tone]));
    const text = el("div", { class: "pc-status-text" });
    text.appendChild(el("span", { class: "pc-status-main" }, line.main));
    if (line.detail) text.appendChild(el("span", { class: "pc-status-detail" }, ` · ${line.detail}`));
    if (line.short) text.appendChild(el("span", { class: "pc-status-short" }, ` · ${line.short}`));
    statusLineEl.appendChild(text);

    const fixButton = (label: string, onClick: () => void): HTMLButtonElement => {
      const btn = el("button", { class: "pc-status-fix", type: "button" }, label) as HTMLButtonElement;
      btn.disabled = isSaving || isPublishing || isUnscheduling;
      btn.addEventListener("click", onClick);
      return btn;
    };
    const label = line.fixLabel || "";
    if (line.fix === "media" && canEdit()) {
      statusLineEl.appendChild(fixButton(label, () => { void openMediaPicker(); }));
    } else if (line.fix === "settings" && canEdit() && hasSettings()) {
      statusLineEl.appendChild(fixButton(label, () => {
        settingsOpen = true;
        void loadSettingsLookup();
        render();
      }));
    } else if (line.fix === "reschedule" && canEdit() && !isScheduling) {
      statusLineEl.appendChild(fixButton(label, () => startSchedule()));
    } else if (line.fix === "text") {
      const url = editLinkUrl();
      if (url && "openLinks" in getHostCapabilities()) {
        // error-reporting: log-only — the host declined to open a link.
        statusLineEl.appendChild(fixButton(label, () => { void openLink(url).catch(() => {}); }));
      }
    } else if (line.fix === "view") {
      renderPublishLinks(statusLineEl, platform);
    }
  }

  /** The web composer for this post: the server's `editUrl`, else built here. */
  function editLinkUrl(): string | null {
    if (post.editUrl) return post.editUrl;
    const id = postId();
    const wid = postWorkspaceId();
    return id && wid ? `${APP_BASE_FALLBACK}/workspace/${wid}/compose?postId=${encodeURIComponent(id)}` : null;
  }

  /** "Edit in Antwork": where the text changes. Absent when the host cannot
   *  open links, the same rule as the published post's "View on" link. */
  function buildEditLink(): HTMLElement | null {
    const url = editLinkUrl();
    if (!url || !("openLinks" in getHostCapabilities())) return null;
    const btn = el("button", { class: "pc-edit-link", type: "button" }) as HTMLButtonElement;
    btn.appendChild(svgIcon(ICON_PENCIL_D));
    btn.appendChild(el("span", {}, "Edit in Antwork"));
    btn.title = "Open this post in the Antwork composer to change its text";
    // error-reporting: log-only — the host declined to open a link; nothing
    // further is possible from an iframe.
    btn.addEventListener("click", () => { void openLink(url).catch(() => {}); });
    return btn;
  }

  /** The suggested times under the picker while scheduling. */
  function renderTimeChips(host: HTMLElement, onPick: (local: string) => void) {
    host.innerHTML = "";
    for (const slot of scheduleSlots()) {
      const on = slot.local === scheduleDraft;
      const chip = el("button", {
        class: "pc-time" + (on ? " selected" : ""),
        type: "button",
        "aria-pressed": String(on),
      }) as HTMLButtonElement;
      chip.appendChild(el("span", { class: "pc-time-label" }, slotLabel(slot.at)));
      if (slot.tag) chip.appendChild(el("span", { class: "pc-time-tag" }, slot.tag));
      chip.disabled = isSaving;
      chip.addEventListener("click", () => onPick(slot.local));
      host.appendChild(chip);
    }
  }

  /** Instagram's square with nothing in it: says so, and offers the fix. */
  function buildMediaSlot(): HTMLElement {
    const slot = el("div", { class: "nv-media-empty" });
    slot.appendChild(el("div", { class: "nv-media-empty-msg" }, "Instagram needs an image or a video"));
    if (canEdit()) {
      const add = el("button", { class: "btn nv-media-empty-add", type: "button" }) as HTMLButtonElement;
      add.appendChild(svgIcon(ICON_UPLOAD_D));
      add.appendChild(document.createTextNode("Add media"));
      add.addEventListener("click", () => { void openMediaPicker(); });
      slot.appendChild(add);
    }
    return slot;
  }

  function renderCard() {
    const focusedSetting =
      (document.activeElement as HTMLElement | null)?.getAttribute?.("data-settings-key") ?? null;
    cardHost.innerHTML = "";
    const platform = activePlatform || "linkedin";
    const native = NATIVE_PLATFORMS.has(platform);
    const card = el("div", {
      class: "card" + (native ? " is-native" : ""),
      "data-platform": platform,
    });
    const main = el("div", { class: "pc-main" });
    const preview = el("div", { class: "pc-preview" });
    main.appendChild(preview);
    card.appendChild(main);

    // The bound account, else the first connected account for the platform.
    const account = _resolveCardHeadAccount(platform);

    if (native) {
      // The post as the platform's feed draws it, text read-only.
      const frame = el("div", { class: `nv nv-${platform}` });
      const handle = account?.accountHandle?.trim().replace(/^@/, "") || undefined;
      frame.appendChild(
        nativeAuthorRow(
          platform,
          { name: account?.accountName?.trim() || handle || "Your account", handle },
          buildAvatar(account, platform, false),
        ),
      );
      const textBlock = buildReadText(platform, handle);
      const media = buildNativeMedia(platform);
      if (platform === "instagram") {
        frame.appendChild(media ?? buildMediaSlot());
        frame.appendChild(nativeEngagement(platform));
        frame.appendChild(textBlock);
      } else {
        frame.appendChild(textBlock);
        if (media) frame.appendChild(media);
        frame.appendChild(nativeEngagement(platform));
      }
      preview.appendChild(frame);
      // Media and settings sit under the frame, not in it: they are not part
      // of what the audience will see.
      if (canEdit()) {
        const tools = el("div", { class: "pc-tools" });
        // An empty Instagram square already carries Add media; a second one
        // under it would be the same button twice.
        const slotOffersMedia = platform === "instagram" && attachedMedia().length === 0 && directUploads.length === 0;
        if (!slotOffersMedia) renderMediaStrip(tools, attachedMedia(), true);
        renderSettings(tools);
        if (tools.childElementCount > 0) preview.appendChild(tools);
      }
    } else {
      // Head — populated from the connected social account when available;
      // falls back to "Your account / @you" placeholders before
      // list_social_accounts resolves (or when no account is connected for
      // this platform yet). A round profile pic with a small platform badge
      // overlapping the bottom-right corner, as in the platform picker.
      const head = el("div", { class: "card-head" });
      head.appendChild(buildAvatar(account, platform, true));
      const meta = el("div", {});
      const authorName = account?.accountName?.trim() || "Your account";
      const handleStr = account?.accountHandle?.trim();
      const authorSub = handleStr
        ? (handleStr.startsWith("@") ? handleStr : "@" + handleStr)
        : platformHandle(platform);
      meta.appendChild(el("div", { class: "author" }, authorName));
      meta.appendChild(el("div", { class: "author-sub" }, authorSub));
      head.appendChild(meta);
      preview.appendChild(head);

      const body = el("div", { class: "card-body" });
      body.appendChild(buildReadText(platform, undefined));
      renderMedia(body);
      renderSettings(body);
      preview.appendChild(body);
    }

    // The schedule picker, under the card, with the suggested times beside it.
    // The card stays as it renders: picking a time is the only thing in play.
    if (isScheduling) {
      const foot = el("div", { class: "card-foot sched-row" });
      foot.appendChild(el("span", { class: "sched-eyebrow" }, "SCHEDULE"));
      const tail = el("span", { class: "sched-tail" });
      const chips = el("div", { class: "pc-time-list" });
      const paintTail = () => {
        tail.innerHTML = "";
        if (!scheduleDraft) tail.appendChild(el("span", { class: "sched-hint" }, "Pick a date and time"));
      };
      const pick = (local: string) => {
        scheduleDraft = local;
        pickedSlot = local;
        picker.setValue(local);
        paintTail();
        renderTimeChips(chips, pick);
        renderActions();
      };
      // The compose page's picker, not the browser's: a native
      // `datetime-local` shares no typeface, accent or grid with /compose.
      const picker = mountDateTimePicker(foot, {
        value: scheduleDraft,
        onChange: (next) => {
          scheduleDraft = next;
          paintTail();
          renderTimeChips(chips, pick);
          // Only the action bar: a disjoint subtree, so repainting it cannot
          // collapse the picker panel the user is still inside.
          renderActions();
        },
      });
      foot.appendChild(tail);
      paintTail();
      renderTimeChips(chips, pick);
      if (chips.childElementCount > 0) {
        const times = el("div", { class: "pc-times" });
        times.appendChild(el("span", { class: "pc-eyebrow" }, "Suggested"));
        times.appendChild(chips);
        foot.appendChild(times);
      }
      card.appendChild(foot);
      if (revealScheduleRow) {
        revealScheduleRow = false;
        requestAnimationFrame(() => foot.scrollIntoView({ block: "nearest" }));
      }
    }
    cardHost.appendChild(card);
    if (focusedSetting) {
      const input = cardHost.querySelector<HTMLInputElement>(
        `[data-settings-key="${focusedSetting}"]`,
      );
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  }

  function renderError() {
    errorHost.innerHTML = "";
    // Any saveError: schedule, unschedule, publish and settings all write here.
    if (saveError) {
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

  const ICON_CLOSE_D = "M18 6L6 18M6 6l12 12";
  const ICON_UPLOAD_D = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12";
  const ICON_CALENDAR_D =
    "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z";
  const ICON_SEND_D = "M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z";
  const ICON_PENCIL_D = "M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z";
  const ICON_EYE_D = "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
  const ICON_HEART_D =
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1L12 21l7.7-7.7 1.1-1a5.5 5.5 0 0 0 0-7.8z";
  const ICON_REPEAT_D = "M17 1l4 4-4 4 M3 11V9a4 4 0 0 1 4-4h14 M7 23l-4-4 4-4 M21 13v2a4 4 0 0 1-4 4H3";
  const ICON_COMMENT_D = "M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.9-.9L3 21l1.9-5a8.4 8.4 0 0 1-.9-3.9 8.4 8.4 0 0 1 8.4-9 8.4 8.4 0 0 1 8.6 8.4z";

  /**
   * Which counters the card shows, in order.
   *
   * Reach first because it is the denominator the others are read against,
   * then the three engagement fields. Anything past four turns the bar into a
   * dashboard, which the analytics page already is.
   */
  const METRIC_ROW: Array<{ field: string; icon: string; label: string }> = [
    { field: "impressions", icon: ICON_EYE_D, label: "Reach" },
    { field: "likes", icon: ICON_HEART_D, label: "Likes" },
    { field: "comments", icon: ICON_COMMENT_D, label: "Comments" },
    { field: "shares", icon: ICON_REPEAT_D, label: "Shares" },
  ];

  /** 4812 -> "4,812". Thousands separators only; no lossy k/M rounding. */
  function formatCount(n: number): string {
    return n.toLocaleString();
  }

  /** A labelled button for the read-only action bar. */
  function actionButton(
    label: string,
    iconPath: string | null,
    onClick: () => void,
    disabled: boolean,
  ): HTMLButtonElement {
    const btn = el("button", { class: "btn", type: "button" }) as HTMLButtonElement;
    if (iconPath) btn.appendChild(svgIcon(iconPath));
    btn.appendChild(document.createTextNode(label));
    btn.disabled = disabled;
    btn.addEventListener("click", onClick);
    return btn;
  }

  function renderHeaderActions() {
    headerActions.innerHTML = "";
    if (opts.onClose) {
      headerActions.appendChild(
        iconButton("Close", svgIcon(ICON_CLOSE_D), () => opts.onClose!()),
      );
    }
  }

  /**
   * The left half of the action bar: the way to the composer while the post
   * can still change, and what it earned once it is out.
   */
  function renderReadout(): HTMLElement | null {
    const status = (post.status || "draft").toLowerCase();
    if (status === "published") {
      const metrics = renderMetrics();
      const readout = el("div", { class: "action-readout" });
      if (metrics) readout.appendChild(metrics);
      else {
        readout.classList.add("action-note");
        readout.appendChild(document.createTextNode(
          "Published posts can't be edited here. Ask your AI how it's doing, or for a follow-up post.",
        ));
      }
      return readout;
    }
    return buildEditLink();
  }

  /**
   * Engagement, for a published post.
   *
   * Renders a counter only when the server marked it `measured`. Everything
   * else is dropped rather than shown as a zero: a platform that has no
   * shares endpoint (YouTube), no likes at all (Pinterest), or a token
   * without the scope to see impressions (X on a basic token) must not read
   * as a post nobody engaged with. That judgement is made once, in
   * `build-cells.ts`, and arrives here already made.
   */
  function renderMetrics(): HTMLElement | null {
    const cells = post.metricCells;
    if (!cells) return null;
    // A withheld counter is shown as such rather than dropped: with reach
    // missing and likes present, a card that silently omitted it read as if
    // views were simply not a thing on Instagram.
    const shown = METRIC_ROW.filter((m) => {
      const cell = cells[m.field];
      return cell && ((cell.state === "measured" && cell.value !== null) || cell.state === "awaiting_permission");
    });
    if (shown.length === 0) return null;

    const row = el("div", { class: "metric-row" });
    for (const m of shown) {
      const cell = cells[m.field]!;
      const item = el("span", { class: "metric" });
      item.appendChild(svgIcon(m.icon));
      if (cell.state === "awaiting_permission") {
        item.appendChild(el("span", { class: "metric-value metric-pending" }, "Not available yet"));
        item.title = `${m.label}: ${post.platform === "threads" ? "Threads" : "Instagram"} does not share this for this account yet.`;
        row.appendChild(item);
        continue;
      }
      item.appendChild(
        el("span", { class: "metric-value" }, formatCount(cell.value as number)),
      );
      // The label is the reach basis where there is one — "views" and
      // "impressions" are not the same measurement and the tooltip is the
      // only place that fits saying so.
      item.title = cell.basis ? `${m.label} (${cell.basis})` : m.label;
      row.appendChild(item);
    }
    return row;
  }

  function renderActions() {
    actionsEl.innerHTML = "";
    actionsEl.style.display = "";
    const status = (post.status || "draft").toLowerCase();
    // The reason, when there is one, is the status line's (and the disabled
    // buttons' tooltip); here it only disables.
    const blocker = canEdit() ? currentBlocker() : null;

    // Publish-now confirmation. Names the account the post is about to land
    // on, so a live publish is never one stray click.
    if (awaitingPublishConfirm) {
      const platform = postPlatform() || activePlatform || "linkedin";
      const acct = _resolveCardHeadAccount(platform);
      const acctLabel = acct?.accountName || acct?.accountHandle || "";
      const platformLabel = PLATFORM_LABEL[platform] || platform;
      const target = acctLabel ? `${platformLabel} (${acctLabel})` : platformLabel;
      actionsEl.appendChild(el("span", { class: "publish-confirm-prompt" }, `Publish to ${target} now?`));
      const cancel = el("button", { class: "btn", type: "button" }, "Cancel") as HTMLButtonElement;
      cancel.disabled = isPublishing;
      cancel.addEventListener("click", () => {
        awaitingPublishConfirm = false;
        renderActions();
      });
      actionsEl.appendChild(cancel);
      const confirm = el(
        "button",
        { class: "btn btn-primary", type: "button" },
        isPublishing ? "Publishing…" : "Yes, publish now",
      ) as HTMLButtonElement;
      confirm.disabled = isPublishing || !!blocker;
      confirm.addEventListener("click", () => {
        awaitingPublishConfirm = false;
        void publishNow();
      });
      actionsEl.appendChild(confirm);
      return;
    }

    if (isScheduling) {
      // Two buttons, because there are exactly two things to do here. The
      // primary one stays disabled until a time is picked.
      actionsEl.appendChild(el("span", { class: "foot-spacer" }));
      const cancel = el("button", { class: "btn", type: "button" }, "Cancel") as HTMLButtonElement;
      cancel.disabled = isSaving;
      cancel.addEventListener("click", cancelSchedule);
      actionsEl.appendChild(cancel);

      const pending = scheduleDraft ? new Date(scheduleDraft) : null;
      const confirm = el(
        "button",
        { class: "btn btn-primary", type: "button" },
        isSaving
          ? "Scheduling…"
          : pending && !isNaN(pending.getTime())
            ? `Schedule · ${slotLabel(pending)}`
            : "Schedule",
      ) as HTMLButtonElement;
      confirm.disabled = isSaving || !scheduleDraft || !!blocker;
      if (blocker) confirm.title = blocker;
      confirm.addEventListener("click", () => { void commitSchedule(); });
      actionsEl.appendChild(confirm);
      return;
    }

    const readout = renderReadout();
    if (readout) actionsEl.appendChild(readout);

    const controls = el("div", { class: "action-links" });
    const busy = isPublishing || isUnscheduling || isSaving;
    const askToPublish = () => {
      awaitingPublishConfirm = true;
      renderActions();
    };
    if (canEdit()) {
      if (status === "scheduled") {
        controls.appendChild(
          actionButton(isUnscheduling ? "Unscheduling…" : "Unschedule", null, () => void unschedule(), busy),
        );
        const now = actionButton(
          isPublishing ? "Publishing…" : "Publish now instead",
          ICON_SEND_D,
          askToPublish,
          busy || !!blocker,
        );
        if (blocker) now.title = blocker;
        controls.appendChild(now);
      } else if (status === "draft") {
        // Names the time it will offer, so one tap opens the picker already
        // on it. Still a picker, not a commit: the date is shown before it
        // is booked, as on /compose.
        const slot = selectedSlot();
        const schedule = actionButton(
          slot ? `Schedule · ${slotLabel(slot.at)}` : "Schedule",
          ICON_CALENDAR_D,
          () => startSchedule(slot?.local),
          busy || !!blocker,
        );
        schedule.classList.add("pc-schedule-btn");
        if (blocker) schedule.title = blocker;
        controls.appendChild(schedule);
        const publish = actionButton(
          isPublishing ? "Publishing…" : "Publish now",
          ICON_SEND_D,
          askToPublish,
          busy || !!blocker,
        );
        publish.classList.add("btn-primary");
        if (blocker) publish.title = blocker;
        controls.appendChild(publish);
      }
    }

    const hasControls = controls.childElementCount > 0;
    if (hasControls) {
      actionsEl.appendChild(el("span", { class: "foot-spacer" }));
      actionsEl.appendChild(controls);
    }
    actionsEl.style.display = readout || hasControls ? "" : "none";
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

  // Stale-while-revalidate cache for the workspace media library, keyed by
  // workspaceId. Rendering from sessionStorage on picker open turns the
  // perceived load from "Loading… for a network round-trip" into "render
  // immediately, reconcile when the fresh list lands." 5-minute TTL spans a
  // typical compose session; uploads from elsewhere in the app reconcile on
  // the next picker open. Reads/writes are best-effort — any sessionStorage
  // error (quota, opaque-origin restrictions) silently falls back to the
  // old fetch-on-open behavior.
  const MEDIA_CACHE_PREFIX = "antwork-media-cache:";
  const MEDIA_CACHE_TTL_MS = 5 * 60 * 1000;

  interface CachedMediaEntry {
    items: MediaPickerItem[];
    cachedAt: number;
  }

  function readMediaCache(workspaceId: string): MediaPickerItem[] | null {
    try {
      const raw = sessionStorage.getItem(MEDIA_CACHE_PREFIX + workspaceId);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<CachedMediaEntry>;
      if (!Array.isArray(parsed.items) || typeof parsed.cachedAt !== "number") return null;
      if (Date.now() - parsed.cachedAt > MEDIA_CACHE_TTL_MS) return null;
      return parsed.items;
    } catch {
      // error-reporting: log-only — an unreadable or blocked cache behaves
      // exactly like a cache miss.
      return null;
    }
  }

  function writeMediaCache(workspaceId: string, items: MediaPickerItem[]) {
    try {
      const entry: CachedMediaEntry = { items, cachedAt: Date.now() };
      sessionStorage.setItem(MEDIA_CACHE_PREFIX + workspaceId, JSON.stringify(entry));
    } catch {
      // error-reporting: log-only — quota exceeded or storage unavailable;
      // the next open behaves like the no-cache path.
    }
  }

  // Equal if the same URLs appear in the same order AND each side has the
  // same preview state. Preview presence has to be part of the comparison
  // because the cache paint can hold an optimistic post-upload item with no
  // `previewDataUrl`; the live fetch then comes back with the server-rendered
  // preview filled in. If we compared only URLs we'd report "no change" and
  // skip the re-render, leaving the user staring at a "VIDEO"/"IMG"
  // placeholder for the rest of the cache TTL.
  function sameMediaList(a: MediaPickerItem[], b: MediaPickerItem[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i].url !== b[i].url) return false;
      const ap = a[i].previewDataUrl ? 1 : 0;
      const bp = b[i].previewDataUrl ? 1 : 0;
      if (ap !== bp) return false;
    }
    return true;
  }

  let pickerEl: HTMLElement | null = null;
  /** The picker's foot. Repainted on every attach/detach, not re-created. */
  let pickerFootEl: HTMLElement | null = null;
  let pickerBusy = false;
  // Reference to the hidden <input type="file"> so the in-grid upload tile
  // can forward its click — iframe sandboxes only let us open the OS file
  // dialog directly from a click handler on the real input element.
  let pickerFileInput: HTMLInputElement | null = null;
  // Document-level paste listener installed while the picker is open so the
  // user can Ctrl/Cmd-V a copied image/file straight into the library. Lives
  // on `document` (not the picker) because paste only fires on the focused
  // element, which the picker grid usually isn't. Removed on close.
  let pickerPasteHandler: ((e: ClipboardEvent) => void) | null = null;
  // Document-level paste listener for the CARD itself (picker closed) so the
  // user can Ctrl/Cmd-V an image straight onto the post without opening the
  // picker first. Installed once at init, removed on destroy. Bails while the
  // picker is open — its own handler owns paste then (avoids double upload).
  let cardPasteHandler: ((e: ClipboardEvent) => void) | null = null;
  // Depth counter for dragenter/dragleave: child elements fire their own
  // leave events as the cursor crosses them, so a naive toggle flickers.
  // Counting enter/leave pairs keeps the drop-active state stable until the
  // cursor truly exits the picker.
  let pickerDragDepth = 0;
  // Same depth-counter trick for the media strip's own drop target (the strip
  // is a dropzone independent of the open picker).
  let stripDragDepth = 0;
  // Files uploading via the card's direct drag-drop / paste (no picker modal).
  // Rendered as in-place "uploading" tiles in the strip so the user sees the
  // file land in the carousel and progress there — never a modal. Cleared per
  // file as each upload finishes (attached) or fails (after a brief notice).
  let directUploads: { key: string; preview: string | null; name: string; failed?: boolean }[] = [];
  let directUploadSeq = 0;
  // Accumulator across paginated `list_media` calls. The cache + initial
  // fetch fill it; "Load more" clicks append to it. Tracking the full list
  // here (rather than reading from the DOM) lets render passes redraw the
  // grid cheaply without having to merge data back out of tiles.
  let pickerItems: MediaPickerItem[] = [];
  let pickerNextCursor: string | null = null;
  let pickerLoadingMore = false;
  // Page size for both the initial load and "Load more" clicks. 50 matches
  // the dashboard's first-page density and is well under the server's 100-
  // item cap, leaving room for the cap to grow without a client change.
  const MEDIA_PAGE_SIZE = 50;

  function closeMediaPicker() {
    if (pickerEl) {
      pickerEl.remove();
      pickerEl = null;
    }
    root.classList.remove("picker-open");
    if (pickerPasteHandler) {
      document.removeEventListener("paste", pickerPasteHandler);
      pickerPasteHandler = null;
    }
    pickerDragDepth = 0;
    pickerFileInput = null;
    pickerBusy = false;
    pickerItems = [];
    pickerNextCursor = null;
    pickerLoadingMore = false;
  }

  // Caps come from the platform rules (`uploadLimits`, generated into
  // ./upload-limits). Images take the store's own cap. Video and PDF do NOT:
  // the card sends the file base64 through `upload_media_inline`, and the MCP
  // transport refuses a request body past 30 MiB (agent-service main.py), so
  // `inlineBytes` is the most this path can carry. It used to say 100 MB, and
  // every file between ~22 and 100 MB was accepted here and then died as an
  // HTTP 413. Bigger files go through the web app's Media page, which uploads
  // straight to storage up to the store's cap and shows up in the picker.
  const MAX_LOCAL_UPLOAD_BYTES_IMAGE = UPLOAD_LIMITS.imageBytes;
  const MAX_LOCAL_UPLOAD_BYTES_VIDEO_PDF = Math.min(
    UPLOAD_LIMITS.inlineBytes,
    UPLOAD_LIMITS.videoPdfBytes,
  );

  function formatCap(bytes: number): string {
    const mb = bytes / (1024 * 1024);
    return mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${Math.round(mb)} MB`;
  }

  const IMAGE_CAP_LABEL = formatCap(MAX_LOCAL_UPLOAD_BYTES_IMAGE);
  const VIDEO_PDF_CAP_LABEL = formatCap(MAX_LOCAL_UPLOAD_BYTES_VIDEO_PDF);
  const BIG_FILE_HINT =
    `Bigger video or PDF (up to ${formatCap(UPLOAD_LIMITS.videoPdfBytes)}): upload it on the ` +
    "Media page at antwork.io, then pick it from your library here.";
  const CAPS_SUMMARY = `max ${IMAGE_CAP_LABEL} for images, ${VIDEO_PDF_CAP_LABEL} for videos/PDFs here`;

  function localUploadCapFor(file: File): { cap: number; label: string; hint: string } {
    const mime = file.type || "";
    if (mime.startsWith("video/") || mime === "application/pdf") {
      return { cap: MAX_LOCAL_UPLOAD_BYTES_VIDEO_PDF, label: VIDEO_PDF_CAP_LABEL, hint: BIG_FILE_HINT };
    }
    return { cap: MAX_LOCAL_UPLOAD_BYTES_IMAGE, label: IMAGE_CAP_LABEL, hint: "" };
  }

  // Keep only files whose mime matches the picker's accept set. Drag/drop and
  // paste hand over whatever's on the clipboard/desktop — folders, text/html
  // snippets, OS metadata — so we drop non-media before queueing. Mirrors the
  // <input accept="image/*,video/*,application/pdf"> filter the file dialog
  // enforces for us. Size caps are applied later in uploadFromLocal.
  function uploadableFiles(files: File[]): File[] {
    return files.filter((f) => {
      const m = f.type || "";
      return m.startsWith("image/") || m.startsWith("video/") || m === "application/pdf";
    });
  }

  async function openMediaPicker() {
    if (pickerEl || !canEdit()) return;
    const id = postId();
    if (!id) return;

    pickerEl = el("div", { class: "media-picker", "data-mcp-modal": "" });

    // The same bar the detail pages got in #1055, for the same reason: this
    // is a page that replaced the card, not a dialog floating over it, and
    // "Post" says where leaving lands you. It replaces an `×` in the corner,
    // which said only that something would close.
    pickerEl.appendChild(
      buildBackBar({ to: "Post", context: "Attach media", onBack: closeMediaPicker }),
    );

    // Hidden file input lives inside the picker so the upload tile in the
    // grid can forward clicks to it. MCP-app iframes can't open OS file
    // dialogs except from a real <input type="file"> click event.
    // `multiple` lets the user batch a whole shoot's worth of files in one
    // dialog open — the queue UI tracks each file's progress independently.
    const fileInput = el("input", {
      type: "file",
      accept: "image/*,video/*,application/pdf",
      multiple: "multiple",
      style: "display:none",
    }) as HTMLInputElement;
    fileInput.addEventListener("change", () => {
      const files = fileInput.files ? Array.from(fileInput.files) : [];
      fileInput.value = "";
      if (files.length > 0) void uploadFromLocal(files);
    });
    pickerEl.appendChild(fileInput);
    pickerFileInput = fileInput;

    const body = el("div", { class: "media-picker-body" });
    body.appendChild(el("div", { class: "media-picker-status" }, "Loading…"));
    pickerEl.appendChild(body);

    // The way out once you have chosen something. Tapping a tile already
    // commits — that is what the tick means — so this button is not "apply",
    // it is "done, take me back to the post", and it says how many it is
    // taking with it. Without it the only exit from a picker you had just
    // used was the same control you would use to abandon it.
    pickerFootEl = el("div", { class: "media-picker-foot" });
    pickerEl.appendChild(pickerFootEl);

    root.appendChild(pickerEl);
    // Flip the root into "picker open" mode so the sibling post-card content
    // collapses out of flow — without this the iframe size reporter would
    // still account for the (now hidden behind the picker) card height.
    root.classList.add("picker-open");

    // Drag-and-drop: the whole picker is a drop target. dragover must
    // preventDefault on every move or the browser treats the drop as a
    // navigation and opens the file instead of firing our handler. The depth
    // counter keeps the highlight stable while the cursor crosses child tiles.
    pickerEl.addEventListener("dragenter", (e) => {
      e.preventDefault();
      pickerDragDepth += 1;
      pickerEl?.classList.add("drop-active");
    });
    pickerEl.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });
    pickerEl.addEventListener("dragleave", () => {
      pickerDragDepth = Math.max(0, pickerDragDepth - 1);
      if (pickerDragDepth === 0) pickerEl?.classList.remove("drop-active");
    });
    pickerEl.addEventListener("drop", (e) => {
      e.preventDefault();
      pickerDragDepth = 0;
      pickerEl?.classList.remove("drop-active");
      if (pickerBusy) return;
      const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
      const files = uploadableFiles(dropped);
      if (files.length > 0) void uploadFromLocal(files);
    });

    // Paste: Ctrl/Cmd-V a copied image or file into the open picker. Prefer
    // clipboardData.files; fall back to items[].getAsFile() for browsers that
    // only expose pasted images through the items list.
    pickerPasteHandler = (e: ClipboardEvent) => {
      if (!pickerEl || pickerBusy) return;
      const dt = e.clipboardData;
      if (!dt) return;
      const fromFiles = dt.files && dt.files.length ? Array.from(dt.files) : [];
      const fromItems = fromFiles.length
        ? []
        : Array.from(dt.items || [])
            .filter((it) => it.kind === "file")
            .map((it) => it.getAsFile())
            .filter((f): f is File => f != null);
      const files = uploadableFiles([...fromFiles, ...fromItems]);
      if (files.length === 0) return;
      e.preventDefault();
      void uploadFromLocal(files);
    };
    document.addEventListener("paste", pickerPasteHandler);

    await refreshPickerLibrary(body);
  }

  // Fetch the workspace media library and re-render the grid into `body`.
  // Used both on initial open and after a local upload completes.
  //
  // Stale-while-revalidate: paints from sessionStorage cache instantly when
  // available, then fires list_media in the background and re-renders only
  // if the fresh list differs. Errors during the background refresh are
  // swallowed when the cache already painted — the user can still pick from
  // it; the error path only surfaces when there's nothing on screen.
  async function refreshPickerLibrary(body: HTMLElement) {
    const wid = postWorkspaceId();

    // Reset accumulator — this path always re-fetches the first page from
    // scratch (used on initial open and after a local upload completes).
    pickerItems = [];
    pickerNextCursor = null;
    pickerLoadingMore = false;

    // 1. Paint cache (if any) so the picker is interactive within a frame.
    // Cache only ever holds the first page — older entries get re-fetched on
    // demand via "Load more". Showing the cached page keeps the load-more
    // affordance visible if the library was already known to be paginated.
    let painted: MediaPickerItem[] | null = null;
    if (wid) {
      const cached = readMediaCache(wid);
      if (cached) {
        painted = cached;
        pickerItems = cached;
        // Assume there might be more until the live fetch confirms otherwise.
        // Worst case: load-more tile appears for an instant before the live
        // response collapses it. Better than hiding it and missing a page.
        pickerNextCursor = cached.length >= MEDIA_PAGE_SIZE ? "__cache__" : null;
        renderPickerGrid(body, pickerItems, pickerNextCursor !== null);
      }
    }

    // 2. Background refresh — overwrites the cache and reconciles the UI
    //    only when the list actually changed.
    try {
      // No media_type filter on purpose: stricter filtering at the Firestore
      // layer hides any item whose `type` field doesn't exactly match the
      // current MCP schema (older docs, mime-typed values, etc.). The host
      // can still attach any kind of file, so we trust the library's own
      // contents and let users see everything they uploaded.
      const args: Record<string, unknown> = { limit: MEDIA_PAGE_SIZE };
      if (wid) args.workspace_id = wid;
      const result = await callServerTool<{
        structuredContent?: { media?: MediaPickerItem[]; nextCursor?: string | null; error?: string };
        content?: Array<{ type: string; text?: string }>;
        isError?: boolean;
      }>("list_media", args);
      const errMsg = describeToolError(result);
      if (errMsg) {
        if (!painted) {
          body.innerHTML = "";
          body.appendChild(el("div", { class: "media-picker-status error" }, errMsg));
        }
        return;
      }
      const page = extractMediaPage(result);
      if (wid) writeMediaCache(wid, page.items);
      // Capture the placeholder state before we overwrite — a cache paint
      // that synthesized "__cache__" needs a reconcile pass even when the
      // items are identical, since the live response is what tells us
      // whether `hasMore` is actually true.
      const cacheUsedPlaceholder = pickerNextCursor === "__cache__";
      pickerItems = page.items;
      pickerNextCursor = page.nextCursor;
      if (!painted || !sameMediaList(painted, page.items) || cacheUsedPlaceholder) {
        renderPickerGrid(body, pickerItems, pickerNextCursor !== null);
      }
    } catch (err) {
      reportUiError(err, "post_card.list_media");
      if (!painted) {
        body.innerHTML = "";
        const msg = err instanceof Error ? err.message : "Couldn't load media library.";
        body.appendChild(el("div", { class: "media-picker-status error" }, msg));
      }
    }
  }

  // Fetch the next page of media using the cursor from the previous response
  // and append the results to `pickerItems`. Re-renders the grid in place.
  // No-op if there's no cursor or another load is already in flight.
  async function loadMorePickerLibrary(body: HTMLElement) {
    if (pickerLoadingMore) return;
    if (!pickerNextCursor || pickerNextCursor === "__cache__") return;
    pickerLoadingMore = true;
    // Re-render so the "Load more" tile flips to a loading state immediately;
    // gives the user feedback that their click registered.
    renderPickerGrid(body, pickerItems, true);

    const wid = postWorkspaceId();
    try {
      const args: Record<string, unknown> = {
        limit: MEDIA_PAGE_SIZE,
        cursor: pickerNextCursor,
      };
      if (wid) args.workspace_id = wid;
      const result = await callServerTool<{
        structuredContent?: { media?: MediaPickerItem[]; nextCursor?: string | null; error?: string };
        content?: Array<{ type: string; text?: string }>;
        isError?: boolean;
      }>("list_media", args);
      const errMsg = describeToolError(result);
      if (errMsg) {
        // Surface the error inline without dropping what we already loaded.
        pickerLoadingMore = false;
        renderPickerGrid(body, pickerItems, true);
        const banner = el("div", { class: "media-picker-status error" }, errMsg);
        body.appendChild(banner);
        return;
      }
      const page = extractMediaPage(result);
      // Dedupe by URL — if the library was mutated between pages a row could
      // straddle two responses. The first occurrence wins (preserves the
      // user's current scroll position).
      const seen = new Set(pickerItems.map((it) => it.url));
      for (const it of page.items) {
        if (!seen.has(it.url)) {
          pickerItems.push(it);
          seen.add(it.url);
        }
      }
      pickerNextCursor = page.nextCursor;
    } catch (err) {
      reportUiError(err, "post_card.list_media_more");
    } finally {
      pickerLoadingMore = false;
      renderPickerGrid(body, pickerItems, pickerNextCursor !== null);
    }
  }

  function extractMediaPage(raw: unknown): { items: MediaPickerItem[]; nextCursor: string | null } {
    const params = (raw ?? {}) as ToolResultParams;
    const sc = params.structuredContent as
      | { media?: MediaPickerItem[]; nextCursor?: string | null }
      | undefined;
    if (sc && Array.isArray(sc.media)) {
      return { items: sc.media, nextCursor: typeof sc.nextCursor === "string" ? sc.nextCursor : null };
    }
    const tc = params.content?.find((c) => c.type === "text");
    if (tc && typeof tc.text === "string") {
      try {
        const parsed = JSON.parse(tc.text) as { media?: MediaPickerItem[]; nextCursor?: string | null };
        if (Array.isArray(parsed.media)) {
          return {
            items: parsed.media,
            nextCursor: typeof parsed.nextCursor === "string" ? parsed.nextCursor : null,
          };
        }
      } catch {
        // error-reporting: log-only — probes a text block that may not be JSON.
      }
    }
    return { items: [], nextCursor: null };
  }

  // Read a File as a base64 string (no `data:` prefix — upload_media_inline
  // wants the raw payload). The bytes go to the MCP server over the postMessage
  // RPC channel — NOT through the LLM's conversation context — so this
  // doesn't bloat the chat. Direct fetch from MCP iframes is blocked by
  // the host's `connect-src 'self'` CSP, which is why this path exists.
  // `onProgress` fires for each FileReader chunk so the queue row can
  // animate a real progress bar during the read phase.
  function readFileAsBase64(
    file: File,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error("read failed"));
      if (onProgress) {
        reader.onprogress = (ev) => {
          if (ev.lengthComputable) onProgress(ev.loaded, ev.total);
        };
      }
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

  // Per-file row state shown in the upload queue. The progress bar is the
  // only visual that has to mutate during an upload, so we keep a reference
  // to its filling element directly on the row rather than re-querying the
  // DOM each tick.
  interface UploadRowHandles {
    container: HTMLElement;
    bar: HTMLElement;
    status: HTMLElement;
  }

  type UploadPhase = "queued" | "reading" | "uploading" | "done" | "error";

  function buildUploadRow(file: File, preview: string | null): UploadRowHandles {
    const container = el("div", { class: "media-upload-row" });
    const thumb = el("div", { class: "media-upload-row-thumb" });
    if (preview) {
      thumb.appendChild(el("img", { src: preview, alt: file.name }));
    } else {
      const mime = file.type || "";
      const placeholderLabel =
        mime.startsWith("video/") ? "VIDEO" :
        mime === "application/pdf" ? "PDF" :
        mime.startsWith("image/") ? "IMG" : "FILE";
      thumb.appendChild(el("div", { class: "media-upload-row-placeholder" }, placeholderLabel));
    }
    container.appendChild(thumb);

    const body = el("div", { class: "media-upload-row-body" });
    body.appendChild(el("div", { class: "media-upload-row-name" }, file.name));
    const meta = el(
      "div",
      { class: "media-upload-row-meta" },
      `${formatBytes(file.size)} · Queued`,
    );
    body.appendChild(meta);
    const track = el("div", { class: "media-upload-row-track" });
    const bar = el("div", { class: "media-upload-row-bar" });
    track.appendChild(bar);
    body.appendChild(track);
    container.appendChild(body);
    return { container, bar, status: meta };
  }

  function setRowProgress(row: UploadRowHandles, pct: number) {
    const clamped = Math.max(0, Math.min(100, pct));
    row.bar.style.width = `${clamped}%`;
  }

  function setRowPhase(row: UploadRowHandles, phase: UploadPhase, file: File, message?: string) {
    row.container.dataset.phase = phase;
    const sizeLabel = formatBytes(file.size);
    const label =
      message ??
      (phase === "queued" ? "Queued" :
        phase === "reading" ? "Reading…" :
        phase === "uploading" ? "Uploading…" :
        phase === "done" ? "Uploaded" :
        "Failed");
    row.status.textContent = `${sizeLabel} · ${label}`;
  }

  async function uploadFromLocal(files: File[]) {
    if (pickerBusy || !pickerEl) return;
    if (files.length === 0) return;
    const id = postId();
    if (!id) return;

    const body = pickerEl.querySelector(".media-picker-body") as HTMLElement | null;
    if (!body) return;

    // Split out oversize files up front so the user gets per-file feedback
    // instead of one all-or-nothing banner. Anything within the cap is
    // queued; anything over the cap is reported inline below the queue.
    const accepted: File[] = [];
    const rejected: { file: File; reason: string }[] = [];
    for (const f of files) {
      const { cap, label, hint } = localUploadCapFor(f);
      if (f.size > cap) {
        rejected.push({
          file: f,
          reason: `Too large (${Math.round(f.size / 1024 / 1024)} MB). Max ${label} here. ${hint}`.trim(),
        });
      } else {
        accepted.push(f);
      }
    }

    if (accepted.length === 0) {
      // All rejected — surface a single banner and bail without taking over
      // the picker UI. The library stays visible so the user can pick from
      // existing media.
      const banner = el(
        "div",
        { class: "media-picker-status error" },
        rejected.length === 1
          ? `${rejected[0].file.name}: ${rejected[0].reason}`
          : `${rejected.length} files were too large (${CAPS_SUMMARY}). ${BIG_FILE_HINT}`,
      );
      body.prepend(banner);
      setTimeout(() => banner.remove(), 5000);
      return;
    }

    pickerBusy = true;
    body.classList.add("busy");
    body.innerHTML = "";

    // Build the queue UI shell first; per-row previews populate as their
    // thumbnails resolve so the user sees the right number of slots
    // immediately.
    const overlay = el("div", { class: "media-upload-queue" });
    const header = el(
      "div",
      { class: "media-upload-queue-header" },
      accepted.length === 1
        ? `Uploading 1 file…`
        : `Uploading ${accepted.length} files…`,
    );
    overlay.appendChild(header);
    const list = el("div", { class: "media-upload-queue-list" });
    overlay.appendChild(list);
    body.appendChild(overlay);

    if (rejected.length > 0) {
      const note = el(
        "div",
        { class: "media-picker-status error" },
        rejected.length === 1
          ? `Skipped ${rejected[0].file.name}: ${rejected[0].reason}`
          : `${rejected.length} files were too large to upload (${CAPS_SUMMARY}). ${BIG_FILE_HINT}`,
      );
      overlay.appendChild(note);
    }

    // Capture thumbnails + row handles per file. Thumbnails resolve in
    // parallel so the queue paints quickly even for a 20-image batch.
    const rows: { file: File; row: UploadRowHandles; preview: string | null }[] = [];
    for (const f of accepted) {
      const placeholderRow = buildUploadRow(f, null);
      list.appendChild(placeholderRow.container);
      rows.push({ file: f, row: placeholderRow, preview: null });
    }
    await Promise.all(
      rows.map(async (entry, idx) => {
        const mime = entry.file.type || "";
        let preview: string | null = null;
        if (mime.startsWith("video/")) preview = await videoThumbnail(entry.file);
        else if (mime.startsWith("image/")) preview = await imageThumbnail(entry.file);
        rows[idx].preview = preview;
        if (preview) {
          const thumb = entry.row.container.querySelector(".media-upload-row-thumb");
          if (thumb) {
            thumb.innerHTML = "";
            thumb.appendChild(el("img", { src: preview, alt: entry.file.name }));
          }
        }
      }),
    );

    const wid = postWorkspaceId();
    const uploadedUrls: string[] = [];
    // Optimistic picker rows for the files that just uploaded. Built from
    // local data (server URL + filename + locally-captured preview) so the
    // grid can render the new tiles the instant the queue dismisses —
    // without this we'd flash the *old* library while the live list_media
    // round-tripped, which reads as "the upload broke."
    const optimisticItems: MediaPickerItem[] = [];
    let successCount = 0;
    let failCount = 0;

    // Upload sequentially — base64-over-RPC is heavy enough that parallel
    // uploads choke the channel on anything more than a couple of files.
    // Predictable per-row progress also reads better than scattered jumps.
    for (const entry of rows) {
      // Picker closed mid-batch (user dismissed). Stop processing — the
      // rows already in `uploadedUrls` are still attached below.
      if (!pickerEl || !pickerBusy) break;
      const { file, row, preview } = entry;
      const mime = file.type || "application/octet-stream";
      const isVideoFile = mime.startsWith("video/");

      try {
        setRowPhase(row, "reading", file);
        setRowProgress(row, 0);
        const base64 = await readFileAsBase64(file, (loaded, total) => {
          // Reading caps at 40% of the bar; uploading owns the remainder so
          // there's visible motion during the (untracked) MCP round trip.
          if (total > 0) setRowProgress(row, (loaded / total) * 40);
        });

        setRowPhase(row, "uploading", file);
        setRowProgress(row, 50);

        // from_ui_bridge marks this as an iframe-originated upload so the
        // server accepts it on any host that renders the picker — not just
        // the claude.ai host-name allowlist (which excludes Claude Desktop /
        // the desktop-embedded Claude Code, where this modal also appears).
        const uploadArgs: Record<string, unknown> = { image_base64: base64, mime_type: mime, from_ui_bridge: true };
        if (wid) uploadArgs.workspace_id = wid;
        if (isVideoFile && preview) {
          const comma = preview.indexOf(",");
          const stripped = comma === -1 ? preview : preview.slice(comma + 1);
          uploadArgs.thumbnail_base64 = stripped;
        }
        const result = await callServerTool<unknown>("upload_media_inline", uploadArgs);
        const errMsg = describeToolError(result);
        if (errMsg) throw new ToolResultError(errMsg);
        const payload = readResultPayload(result);
        const uploadedUrl = typeof payload.url === "string" ? payload.url : "";
        if (!uploadedUrl) throw new Error("Upload returned no URL.");

        if (preview) mediaPreviewByUrl.set(uploadedUrl, preview);
        uploadedUrls.push(uploadedUrl);
        successCount += 1;
        optimisticItems.push({
          id: typeof payload.mediaId === "string" ? payload.mediaId : undefined,
          mediaId: typeof payload.mediaId === "string" ? payload.mediaId : undefined,
          url: uploadedUrl,
          name: file.name,
          type: mime.startsWith("video/") ? "video" :
                mime === "application/pdf" ? "document" :
                mime.startsWith("image/") ? "image" : "image",
          previewDataUrl: preview ?? undefined,
        });
        setRowProgress(row, 100);
        setRowPhase(row, "done", file);
      } catch (err) {
        reportUiError(err, "post_card.media_upload");
        failCount += 1;
        const msg = err instanceof Error && err.message ? err.message : "Upload failed.";
        setRowPhase(row, "error", file, msg);
        setRowProgress(row, 100);
      }
    }

    pickerBusy = false;
    body.classList.remove("busy");

    if (uploadedUrls.length > 0) {
      // Auto-attach everything that succeeded. commitMediaUrls is optimistic
      // and serialized; we don't need to await a confirming get_post.
      const next = [...attachedMedia(), ...uploadedUrls];
      void commitMediaUrls(next);
    }

    // Update the header to reflect outcome so the user has a moment to
    // read it before the library re-renders. Errors stick around as row
    // status text; the library refresh below shows the new uploads at top.
    header.textContent =
      failCount === 0
        ? successCount === 1
          ? "Uploaded 1 file."
          : `Uploaded ${successCount} files.`
        : successCount === 0
          ? "Upload failed."
          : `Uploaded ${successCount}/${successCount + failCount}. Some failed.`;
    overlay.classList.toggle("has-error", failCount > 0);

    // Prepend the just-uploaded items to the cache so the library refresh's
    // cache-paint pass renders them at the top of the grid immediately —
    // closing the "old library briefly visible while list_media is in
    // flight" gap that read as a regression.
    if (optimisticItems.length > 0 && wid) {
      const existing = readMediaCache(wid) ?? [];
      const seenUrls = new Set(optimisticItems.map((it) => it.url));
      const merged = [...optimisticItems, ...existing.filter((it) => !seenUrls.has(it.url))];
      writeMediaCache(wid, merged);
    }

    // No artificial delay: cache now contains the new items, so refresh
    // paints them immediately. The live fetch runs in the background and
    // (almost always) confirms — `sameMediaList` short-circuits the
    // re-render if URLs match, so the user sees one smooth transition from
    // queue → grid-with-new-items at top.
    if (!pickerEl) return;
    const currentBody = pickerEl.querySelector(".media-picker-body") as HTMLElement | null;
    if (!currentBody) return;
    void refreshPickerLibrary(currentBody);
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

  function renderPickerGrid(body: HTMLElement, items: MediaPickerItem[], hasMore: boolean) {
    renderPickerFoot();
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
    // Pre-build the lightbox payload from the full picker list so prev/next
    // can scrub through every item without re-walking the grid on each click.
    const lightboxItems: LightboxItem[] = items.map((it) => ({
      url: it.url,
      preview: it.previewDataUrl ?? mediaPreviewByUrl.get(it.url) ?? null,
    }));
    items.forEach((item, idx) => {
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
      // Prefers the inlined preview, falls back to the signed URL, and only
      // then to a labeled placeholder — see media-thumb.ts for why the URL is
      // the right fallback and why ChatGPT is the host that needs it. The
      // cache also surfaces thumbnails captured client-side at upload time,
      // which is the only way videos get one (server list_media skips them).
      const painted = appendMediaThumb(tile, item, {
        placeholderClass: "media-picker-placeholder",
        cachedPreview: mediaPreviewByUrl.get(item.url),
      });
      if (painted && itemType === "video") {
        tile.appendChild(el("div", { class: "media-picker-play" }, "▶"));
      }
      // Type badge for PDFs — page-1 thumbnails look like image tiles, so a
      // small corner pill keeps the file type readable at a glance.
      if (itemType === "document") {
        tile.appendChild(el("div", { class: "media-picker-type-badge" }, "PDF"));
      }
      if (attached.has(item.url)) {
        tile.appendChild(el("div", { class: "media-picker-check" }, "✓"));
      }
      // Preview-bigger affordance — small expand icon, top-left. Click stops
      // propagation so the tile's attach-toggle doesn't fire.
      const previewBtn = el("span", {
        class: "media-picker-preview",
        role: "button",
        "aria-label": "Preview full size",
        title: "Preview full size",
      });
      previewBtn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
      previewBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openLightbox(lightboxItems, idx);
      });
      tile.appendChild(previewBtn);
      tile.addEventListener("click", () => { void togglePickerItem(item); });
      grid.appendChild(tile);
    });
    if (hasMore) {
      grid.appendChild(buildLoadMoreTile(body));
    }
    body.appendChild(grid);
  }

  // Trailing tile that fetches the next page of media on click. Sits in the
  // last grid cell so it lines up visually with the other tiles; switches to
  // a "Loading…" state while a fetch is in flight so the user can't queue
  // overlapping requests.
  function buildLoadMoreTile(body: HTMLElement): HTMLButtonElement {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "media-picker-tile media-picker-tile-more";
    const loading = pickerLoadingMore;
    tile.disabled = loading;
    tile.title = loading ? "Loading…" : "Load more from your library";
    tile.setAttribute("aria-label", tile.title);
    tile.appendChild(
      el("span", { class: "media-picker-tile-more-label" }, loading ? "Loading…" : "Load more"),
    );
    tile.addEventListener("click", () => { void loadMorePickerLibrary(body); });
    return tile;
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
    renderStatusLine();
    renderCard();
    renderError();
    renderActions();
  }

  function _initialsFor(name: string): string {
    return name
      .split(/\s+/)
      .map((p) => p[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase();
  }

  // ── Schedule ────────────────────────────────────────────────────────
  // The card stays as it renders, a date picker appears under it, and one
  // call commits.
  function startSchedule(prefill?: string) {
    if (!canEdit() || isSaving || isPublishing || isUnscheduling) return;
    isScheduling = true;
    saveError = null;
    scheduleDraft = prefill || (post.scheduledFor ? toLocalDatetime(post.scheduledFor) : "");
    revealScheduleRow = true;
    render();
  }

  function cancelSchedule() {
    if (isSaving) return;
    isScheduling = false;
    scheduleDraft = "";
    saveError = null;
    render();
  }

  /** update_post, not schedule_post: the server has to (re)mint the Cloud Task
   *  behind the datetime, and update_post is the path that already does that
   *  for every other write. One code path, one set of side effects. */
  async function commitSchedule() {
    const id = postId();
    if (!id || !scheduleDraft || isSaving) return;
    const iso = fromLocalDatetime(scheduleDraft);
    if (!iso) {
      saveError = "That date and time didn't parse. Pick them again.";
      render();
      return;
    }
    isSaving = true;
    saveError = null;
    render();
    try {
      const result = await callServerTool<unknown>("update_post", {
        post_id: id,
        scheduled_for: iso,
      });
      const errMsg = readToolError(result);
      if (errMsg) throw new ToolResultError(errMsg);

      const fresh = extractPost(result);
      const next: PostPayload = fresh ?? {
        ...post,
        scheduledFor: iso,
        status: "scheduled",
      };
      isScheduling = false;
      scheduleDraft = "";
      applyData(next);
      opts.onSaved?.(next);
    } catch (e) {
      // error-reporting: log-only — same reasoning as publishNow: the MCP tool
      // already filed this server-side with real frames, and saveError is what
      // the user needs.
      saveError = e instanceof Error ? e.message : String(e);
    } finally {
      isSaving = false;
      render();
    }
  }

  // ── Unschedule ──────────────────────────────────────────────────────
  // Back to draft. Goes through update_post rather than a status write of
  // its own, because the server has to cancel the Cloud Task minted when the
  // post was scheduled — without that the post publishes at its old time
  // regardless of what the card says.
  async function unschedule() {
    const id = postId();
    if (!id || isUnscheduling || isSaving || isPublishing) return;
    isUnscheduling = true;
    saveError = null;
    render();
    try {
      const result = await callServerTool<unknown>("update_post", {
        post_id: id,
        status: "draft",
      });
      const err = readToolError(result);
      if (err) throw new Error(err);
      // update_post echoes the persisted post, so the usual case needs no
      // second round-trip; the refetch is the fallback for a thin response.
      let fresh = extractPost(result);
      if (!fresh) {
        const refetch = await callServerTool<unknown>("get_post", { post_id: id });
        fresh = extractPost(refetch);
      }
      const next: PostPayload = fresh ?? { ...post, status: "draft", scheduledFor: "" };
      applyData(next);
      opts.onSaved?.(next);
    } catch (e) {
      // error-reporting: log-only — same reasoning as publishNow: the MCP tool
      // already filed this server-side with real frames, and saveError is what
      // the user needs.
      saveError = e instanceof Error ? e.message : String(e);
    } finally {
      isUnscheduling = false;
      render();
    }
  }

  // ── Publish now ─────────────────────────────────────────────────────
  // publish_post on the post as saved: the card changes nothing but media,
  // and a media write still in flight is awaited first. A scheduled post goes
  // back to draft first, so its Cloud Task cannot send it again at the old
  // time.
  async function publishNow() {
    const id = postId();
    if (!id || isSaving || isPublishing || isUnscheduling) return;
    isPublishing = true;
    saveError = null;
    render();
    try {
      if (mediaCommitPromise) {
        try {
          await mediaCommitPromise;
        } catch {
          // error-reporting: log-only — commitMediaUrls already reported and
          // surfaced this; awaiting here only orders the two operations.
        }
      }
      if ((post.status || "draft").toLowerCase() === "scheduled") {
        const back = await callServerTool<unknown>("update_post", { post_id: id, status: "draft" });
        const backErr = readToolError(back);
        if (backErr) throw new ToolResultError(backErr);
      }
      const publishResult = await callServerTool<unknown>("publish_post", { post_id: id });
      const publishErr = readToolError(publishResult);
      if (publishErr) throw new ToolResultError(publishErr);

      // publish_post returns a per-platform status report, not a post, so
      // the card re-reads the post for its normalized platformStatus.
      const failures = readPublishFailures(publishResult);
      let fresh: PostPayload | null = null;
      try {
        fresh = extractPost(await callServerTool<unknown>("get_post", { post_id: id }));
      } catch {
        // error-reporting: log-only — the optimistic render below is the
        // designed fallback, and the publish itself already succeeded.
      }
      const next: PostPayload = fresh ?? {
        ...post,
        status: failures.allFailed ? "failed" : "published",
        publishedAt: new Date().toISOString(),
      };
      applyData(next);
      opts.onSaved?.(next);
      if (failures.summary) saveError = failures.summary;
    } catch (e) {
      // error-reporting: log-only — deliberately. The failure is already
      // reported server-side with real frames: an MCP tool logs it through the
      // bridge in analytics/errors.py, and the publish route files
      // `publish:<platform>:unclassified`. Filing again from here would double
      // the issue count for one defect. What the user needs is `saveError`.
      saveError = e instanceof Error ? e.message : String(e);
    } finally {
      isPublishing = false;
      render();
    }
  }

  function applyData(p: PostPayload) {
    // A different post (the variant switcher flips one card between drafts)
    // drops whatever was open on the old one, so nothing pending on the old
    // post commits under the new post's id.
    const prevId = postId();
    const nextId = p.id || p.postId || null;
    if (nextId && prevId && nextId !== prevId) {
      isScheduling = false;
      scheduleDraft = "";
      saveError = null;
      awaitingPublishConfirm = false;
      settingsOpen = false;
      settingsLookup = null;
      settingsLookupFor = null;
      settingsError = null;
      tiktokDraft = null;
      settingsTextDrafts.clear();
      pickedSlot = null;
      closeMediaPicker();
    }
    post = p;
    mergePostAccount(p);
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
  /**
   * The foot: how many are on the post, and the way back.
   *
   * Driven off `attachedMedia()` like the tile ticks are, so the count and the
   * ticks cannot disagree — and it disappears at zero, where "Attach media"
   * would be a button that attaches nothing.
   */
  function renderPickerFoot() {
    if (!pickerFootEl) return;
    pickerFootEl.innerHTML = "";
    const count = attachedMedia().length;
    if (count === 0) {
      pickerFootEl.style.display = "none";
      return;
    }
    pickerFootEl.style.display = "";
    pickerFootEl.appendChild(
      el(
        "span",
        { class: "media-picker-foot-count" },
        `${count} attached`,
      ),
    );
    pickerFootEl.appendChild(el("span", { class: "foot-spacer" }));
    const done = el(
      "button",
      { class: "btn btn-primary", type: "button" },
      "Attach media",
    ) as HTMLButtonElement;
    done.addEventListener("click", () => {
      void (async () => {
        // Tile taps commit through a serialized drain; leaving before it
        // lands would close on a write still in flight.
        if (mediaCommitPromise) {
          try {
            await mediaCommitPromise;
          } catch {
            // error-reporting: log-only — commitMediaUrls already reported
            // and surfaced this; awaiting here only orders the two.
          }
        }
        closeMediaPicker();
      })();
    });
    pickerFootEl.appendChild(done);
  }

  function refreshPickerChecks() {
    renderPickerFoot();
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
    const drain = (async () => {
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
            if (errMsg) throw new ToolResultError(errMsg);
          } catch (err) {
            allWritesSucceeded = false;
            reportUiError(err, "post_card.attach_media");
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
        mediaCommitPromise = null;
      }
    })();
    mediaCommitPromise = drain;
    await drain;
  }

  applyData(initial);

  // Card-level paste: let the user Ctrl/Cmd-V an image straight onto the card
  // without opening the picker first. While the picker IS open its own handler
  // owns paste, so bail here to avoid a double upload. Only acts on file/image
  // clipboard content — pasting text into the editor is left untouched.
  cardPasteHandler = (e: ClipboardEvent) => {
    if (pickerEl) return; // picker's own paste handler owns it while open
    if (!canEdit() || !postId()) return;
    const dt = e.clipboardData;
    if (!dt) return;
    const fromFiles = dt.files && dt.files.length ? Array.from(dt.files) : [];
    const fromItems = fromFiles.length
      ? []
      : Array.from(dt.items || [])
          .filter((it) => it.kind === "file")
          .map((it) => it.getAsFile())
          .filter((f): f is File => f != null);
    const files = uploadableFiles([...fromFiles, ...fromItems]);
    if (files.length === 0) return;
    e.preventDefault();
    void uploadDirect(files);
  };
  document.addEventListener("paste", cardPasteHandler);

  // Re-read the post when the card comes back into view. "Edit in Antwork"
  // opens the composer in another tab; when the user returns, the card shows
  // what they saved there rather than the text it was painted with. Only
  // after a real absence (a click inside the chat blurs the iframe for a
  // moment too), debounced, never over a write in flight, silent on failure.
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  let refreshing = false;
  let awaySince: number | null = null;
  const AWAY_MIN_MS = 1500;
  function writesInFlight(): boolean {
    return isSaving || isPublishing || isUnscheduling || pickerBusy || mediaCommitPromise !== null;
  }
  async function refreshFromServer() {
    const id = postId();
    const status = (post.status || "draft").toLowerCase();
    if (!editable || !id || refreshing || status === "published" || writesInFlight()) return;
    refreshing = true;
    try {
      const fresh = extractPost(await callServerTool<unknown>("get_post", { post_id: id }));
      // The same post, and nothing started while the read was out.
      if (fresh && (fresh.id || fresh.postId || id) === postId() && !writesInFlight()) {
        applyData({ ...post, ...fresh });
      }
    } catch {
      // error-reporting: log-only — a best-effort refresh; the card keeps
      // showing what it had.
    } finally {
      refreshing = false;
    }
  }
  const onAway = () => {
    if (awaySince === null) awaySince = Date.now();
  };
  const onBack = () => {
    if (document.visibilityState === "hidden") {
      onAway();
      return;
    }
    const away = awaySince;
    awaySince = null;
    if (away === null || Date.now() - away < AWAY_MIN_MS) return;
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      void refreshFromServer();
    }, 300);
  };
  window.addEventListener("blur", onAway);
  window.addEventListener("focus", onBack);
  document.addEventListener("visibilitychange", onBack);

  return {
    update(p) { applyData(p); },
    isBusy() {
      return isSaving || isPublishing || isUnscheduling || pickerBusy || mediaCommitPromise !== null;
    },
    destroy() {
      window.removeEventListener("blur", onAway);
      window.removeEventListener("focus", onBack);
      document.removeEventListener("visibilitychange", onBack);
      if (refreshTimer) clearTimeout(refreshTimer);
      if (cardPasteHandler) {
        document.removeEventListener("paste", cardPasteHandler);
        cardPasteHandler = null;
      }
      container.innerHTML = "";
    },
  };
}
