// Single-instance fullscreen modal that renders the focused media at full
// bleed. Images load directly inside the iframe (CSP allows img-src https: +
// data:). Videos and PDFs fall back to a larger thumbnail plus an "Open ↗"
// affordance that asks the host to open the raw URL in the user's browser —
// the iframe sandbox blocks video/PDF playback on most surfaces, so the host
// viewer is the right place.
//
// Shared between post-card.ts and media-gallery — both render galleries
// where the user wants to "see this bigger".

import "./lightbox.css";
import { getHostCapabilities, openLink } from "./ui-bridge";

export interface LightboxItem {
  url: string;
  preview: string | null;
}

function isVideo(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
}

function isPdf(url: string): boolean {
  return /\.pdf(\?|$)/i.test(url);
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

let lightboxState: {
  items: LightboxItem[];
  index: number;
  root: HTMLElement;
  keyHandler: (e: KeyboardEvent) => void;
} | null = null;

function ensureLightboxRoot(): HTMLElement {
  let root = document.getElementById("antwork-lightbox-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "antwork-lightbox-root";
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
    // Images: full-size. Prefer the raw HTTPS URL (sharp), fall back to the
    // inlined preview if the iframe can't reach the original.
    const img = el("img", { class: "lightbox-img", alt: "" }) as HTMLImageElement;
    img.src = item.url;
    img.onerror = () => {
      if (item.preview && img.src !== item.preview) img.src = item.preview;
    };
    stage.appendChild(img);
  } else {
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
          // error-reporting: log-only — the host declined to open a link, and
          // the clipboard below is the documented fallback for exactly that.
          try {
            await navigator.clipboard.writeText(item.url);
          } catch {
            // error-reporting: log-only — clipboard is gated by permissions we
            // do not control inside a sandboxed iframe.
          }
        }
      } else {
        try {
          await navigator.clipboard.writeText(item.url);
        } catch {
          // error-reporting: log-only — clipboard is gated by permissions we
          // do not control inside a sandboxed iframe.
        }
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

export function openLightbox(items: LightboxItem[], startIndex: number) {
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
