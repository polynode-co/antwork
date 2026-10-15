// The platform-native frame of the post card: the post drawn the way LinkedIn,
// X and Instagram draw it in a feed, so reviewing it in chat is reviewing the
// real thing. Pure DOM builders; the card owns state, editing and media
// actions, and hands in what to draw.
//
// Only what the payload carries is drawn. The engagement row is greyed and
// has no numbers, because a draft has none; LinkedIn's subline is "Now ·
// globe" rather than a headline, because no headline reaches the iframe.

/** Platforms with a native frame. Everything else keeps the generic card. */
export const NATIVE_PLATFORMS = new Set(["linkedin", "x", "instagram"]);

/** Lines the feed shows before its "more" link, or null for no cut. */
export function feedLineClamp(platform: string): number | null {
  if (platform === "linkedin") return 3;
  if (platform === "instagram") return 2;
  return null;
}

export function feedMoreLabel(platform: string): string {
  return platform === "linkedin" ? "…more" : "more";
}

const ICONS: Record<string, string> = {
  like: "M7 10v12 M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z",
  comment: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  bubble:
    "M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.9-.9L3 21l1.9-5a8.4 8.4 0 0 1-.9-3.9 8.4 8.4 0 0 1 8.4-9 8.4 8.4 0 0 1 8.6 8.4z",
  repost: "M17 1l4 4-4 4 M3 11V9a4 4 0 0 1 4-4h14 M7 23l-4-4 4-4 M21 13v2a4 4 0 0 1-4 4H3",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z",
  heart:
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1L12 21l7.7-7.7 1.1-1a5.5 5.5 0 0 0 0-7.8z",
  views: "M18 20V10 M12 20V4 M6 20v-6",
  save: "M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
  globe:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z",
  dots: "M5 12h.01 M12 12h.01 M19 12h.01",
};

export function nativeIcon(name: keyof typeof ICONS | string, strokeWidth = 2): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name] || "");
  svg.appendChild(path);
  return svg;
}

function div(cls: string, text?: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export interface NativeAuthor {
  name: string;
  /** Without the "@". */
  handle?: string;
}

/**
 * The author row. `avatar` is the card's own round picture (image or
 * initials), so the same fallback rules apply here as in the generic head.
 */
export function nativeAuthorRow(platform: string, author: NativeAuthor, avatar: HTMLElement): HTMLElement {
  const row = div(`nv-author nv-author-${platform}`);
  row.appendChild(avatar);
  const names = div("nv-names");
  if (platform === "x") {
    const line = div("nv-line");
    line.appendChild(div("nv-name", author.name));
    line.appendChild(div("nv-sub", `${author.handle ? "@" + author.handle + " · " : ""}now`));
    names.appendChild(line);
  } else if (platform === "instagram") {
    names.appendChild(div("nv-name", author.handle || author.name));
  } else {
    names.appendChild(div("nv-name", author.name));
    const sub = div("nv-sub", "Now · ");
    sub.appendChild(nativeIcon("globe"));
    names.appendChild(sub);
  }
  row.appendChild(names);
  if (platform === "instagram") {
    const more = div("nv-dots");
    more.appendChild(nativeIcon("dots", 3));
    row.appendChild(more);
  }
  return row;
}

const ENGAGEMENT: Record<string, Array<[string, string]>> = {
  linkedin: [["like", "Like"], ["comment", "Comment"], ["repost", "Repost"], ["send", "Send"]],
  x: [["bubble", ""], ["repost", ""], ["heart", ""], ["views", ""]],
  instagram: [["heart", ""], ["bubble", ""], ["send", ""], ["save", ""]],
};

/** The greyed action row. Decorative: a draft has nothing to count. */
export function nativeEngagement(platform: string): HTMLElement {
  const row = div(`nv-engage nv-engage-${platform}`);
  row.setAttribute("aria-hidden", "true");
  for (const [icon, label] of ENGAGEMENT[platform] || []) {
    const item = div("nv-engage-item" + (platform === "instagram" && icon === "save" ? " nv-push" : ""));
    item.appendChild(nativeIcon(icon));
    if (label) item.appendChild(document.createTextNode(label));
    row.appendChild(item);
  }
  return row;
}

export interface NativeMediaItem {
  url: string;
  preview: string | null;
  kind: "image" | "video" | "pdf" | "file";
}

/**
 * Media in the platform's frame: LinkedIn 1.91:1 for one image and a 2-up
 * grid for more, X 16:9 split into up to four tiles, Instagram square with a
 * carousel counter. Clicks go to `onOpen(index)`.
 */
export function nativeMedia(
  platform: string,
  items: NativeMediaItem[],
  onOpen: (index: number) => void,
): HTMLElement | null {
  if (items.length === 0) return null;
  const shown = platform === "instagram" ? items.slice(0, 1) : items.slice(0, 4);
  const box = div(`nv-media nv-media-${platform} nv-n${shown.length}`);
  shown.forEach((item, i) => {
    const cell = div("nv-cell" + (item.kind === "video" ? " video" : ""));
    if (item.preview) {
      const img = document.createElement("img");
      img.src = item.preview;
      img.alt = "";
      cell.appendChild(img);
    } else {
      cell.appendChild(div("nv-cell-ph", item.kind === "video" ? "VIDEO" : item.kind === "pdf" ? "PDF" : "FILE"));
    }
    if (i === shown.length - 1 && items.length > shown.length && platform !== "instagram") {
      cell.appendChild(div("nv-more-count", `+${items.length - shown.length}`));
    }
    cell.addEventListener("click", () => onOpen(i));
    box.appendChild(cell);
  });
  if (platform === "instagram" && items.length > 1) {
    box.appendChild(div("nv-carousel-count", `1/${items.length}`));
  }
  return box;
}
