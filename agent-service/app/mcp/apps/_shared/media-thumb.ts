/**
 * A thumbnail for one media item, with the fallback that makes it show up in
 * ChatGPT.
 *
 * Three surfaces render media tiles — the post-card's picker, its detail
 * preview, and the media-gallery grid — and all three used to draw a labeled
 * `IMG` box whenever `previewDataUrl` was missing. In ChatGPT that is every
 * item, so the picker was a wall of grey placeholders.
 *
 * `previewDataUrl` is missing there on purpose. The server gates inlining on
 * `_inline_previews_for_host()`, which returns `host_supports_ui_actions()` —
 * false for ChatGPT, whose Apps SDK does not speak our postMessage bridge.
 * Sending them anyway is not the fix: a preview is capped at 80KB and ships
 * twice (text block + structuredContent), so a 28-item library would be ~4MB
 * of tool result. That is the same weight that pushed `list_social_accounts`
 * past ChatGPT's result cap on 2026-08-30, when the tool succeeded and the
 * model received nothing.
 *
 * So use the URL. `list_media` already runs every item through
 * `ensure_firebase_token`, whose whole reason for existing is that media URLs
 * have to load inside a sandbox iframe — and the lightbox has always pointed
 * `<img src>` straight at one, which is why the widget CSP lists both Storage
 * hosts in `resource_domains`.
 *
 * The old "never fall back to the URL, it'll just CSP-error" rule was right
 * about Claude and load-bearing nowhere: in Claude `previewDataUrl` is always
 * present, so the fallback is unreachable there. It only runs where it works.
 * And if some host does block it, `error` fires and we render exactly the
 * placeholder we would have rendered anyway.
 */

export interface MediaThumbSource {
  /** Inlined base64 preview, when the host earned one. */
  previewDataUrl?: string;
  /** Signed, fetch-ready URL from `ensure_firebase_token`. */
  url?: string;
  /** "image" | "video" | "document" | … */
  type?: string;
  name?: string;
}

/** IMG / VIDEO / PDF / FILE — what the tile says when there is no picture. */
export function placeholderLabel(type: string | undefined): string {
  switch ((type || "").toLowerCase()) {
    case "video":
      return "VIDEO";
    case "document":
      return "PDF";
    case "image":
      return "IMG";
    default:
      return "FILE";
  }
}

/**
 * Append a thumbnail to `host`: an `<img>` when we have anything to show, the
 * labeled placeholder otherwise.
 *
 * Returns true if an image was appended. Callers that overlay a play glyph or
 * a badge use that to decide whether there is a picture underneath.
 *
 * Omit `placeholderClass` to suppress the placeholder entirely — for callers
 * that want to render their own emptier state (the gallery's detail pane says
 * a full sentence, not `IMG`). They get `false` and draw it themselves.
 */
export function appendMediaThumb(
  host: HTMLElement,
  item: MediaThumbSource,
  opts: { placeholderClass?: string; cachedPreview?: string } = {},
): boolean {
  const src = item.previewDataUrl || opts.cachedPreview || item.url;

  // A video URL is the video, not a poster frame — pointing <img> at it paints
  // nothing. Videos only ever get a thumbnail from a real preview (server-side
  // ffmpeg, or captured client-side at upload).
  const isVideo = (item.type || "").toLowerCase() === "video";
  const usable = isVideo ? item.previewDataUrl || opts.cachedPreview : src;

  const placeholder = () => {
    if (!opts.placeholderClass) return;
    const box = document.createElement("div");
    box.className = opts.placeholderClass;
    box.textContent = placeholderLabel(item.type);
    host.appendChild(box);
  };

  if (!usable) {
    placeholder();
    return false;
  }

  const img = document.createElement("img");
  img.src = usable;
  img.alt = item.name || "";
  // A blocked or dead URL lands here. Swap in the placeholder so the tile is
  // never an empty box with a broken-image glyph.
  img.addEventListener("error", () => {
    img.remove();
    placeholder();
  });
  host.appendChild(img);
  return true;
}
